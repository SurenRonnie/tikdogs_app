import path from "node:path";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { Types } from "mongoose";
import { z } from "zod";
import { Video, Like, Comment, User, Follow, Report } from "../models";
import { storage, mediaUrl } from "../storage";
import { config } from "../config";
import { videoQueue } from "../queues";
import { requireAuth, optionalAuth, type AuthedRequest } from "../middleware/auth";
import { awardPoints, POINT_RULES } from "../services/points";
import { extractHashtags, moderateText } from "../services/ai";
import { computeScore } from "../services/ranking";
import { allow } from "../services/limits";
import { actorName, notify, notifyThrottled } from "../services/push";

const REPORT_REASONS = ["spam", "abuse", "animal_cruelty", "nudity", "violence", "not_a_dog", "other"] as const;
/** Distinct reports that auto-hide a video until a moderator reviews it */
const AUTO_HIDE_REPORTS = 3;

export const videosRouter = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: storage.rawDir(),
    filename: (_req, file, cb) =>
      cb(null, `${Date.now()}_${crypto.randomBytes(6).toString("hex")}${path.extname(file.originalname) || ".mp4"}`),
  }),
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith("video/")),
});

/** Shape sent to the app for one feed item */
export async function serializeVideos(videos: any[], viewerId?: string) {
  const ids = videos.map((v) => v._id);
  const authorIds = [...new Set(videos.map((v) => String(v.author?._id ?? v.author)))];
  const [liked, following] = viewerId
    ? await Promise.all([
        Like.find({ user: viewerId, video: { $in: ids } }, { video: 1 }).lean(),
        Follow.find({ follower: viewerId, following: { $in: authorIds } }, { following: 1 }).lean(),
      ])
    : [[], []];
  const likedSet = new Set(liked.map((l) => String(l.video)));
  const followSet = new Set(following.map((f) => String(f.following)));

  return videos.map((v) => ({
    id: String(v._id),
    caption: v.caption,
    hashtags: v.hashtags,
    hlsUrl: mediaUrl(v.storage?.hlsUrl),
    thumbnailUrl: mediaUrl(v.storage?.thumbnailUrl),
    durationSec: v.durationSec,
    width: v.width,
    height: v.height,
    stats: v.stats,
    breeds: v.ai?.breeds ?? [],
    labels: v.ai?.labels ?? [],
    dogThought: v.ai?.dogThought,
    credit: v.credit,
    createdAt: v.createdAt,
    author: v.author && {
      id: String(v.author._id),
      handle: v.author.handle,
      displayName: v.author.displayName,
      avatarUrl: mediaUrl(v.author.avatarUrl),
    },
    likedByMe: likedSet.has(String(v._id)),
    followingAuthor: followSet.has(String(v.author?._id)),
  }));
}

async function rescore(videoId: Types.ObjectId | string) {
  const v = await Video.findById(videoId, { stats: 1, createdAt: 1 }).lean();
  if (v) await Video.updateOne({ _id: videoId }, { score: computeScore(v as any) });
}

// ---- Upload ----
videosRouter.post("/", requireAuth, upload.single("video"), async (req: AuthedRequest, res) => {
  if (!req.file) return res.status(400).json({ error: "video file required (field 'video')" });
  if (!(await allow(`upload:${req.userId}`, 30, 86400))) return res.status(429).json({ error: "daily_upload_limit" });
  const caption = String(req.body.caption ?? "").slice(0, 2200);
  const video = await Video.create({
    author: req.userId,
    caption,
    hashtags: extractHashtags(caption),
    "storage.provider": config.STORAGE_PROVIDER,
    "storage.rawKey": req.file.filename,
  });
  await videoQueue.add("process", { videoId: String(video._id), rawFile: req.file.path });
  res.status(201).json({ id: String(video._id), status: video.status });
});

videosRouter.get("/:id", optionalAuth, async (req: AuthedRequest, res) => {
  const v = await Video.findById(req.params.id).populate("author", "handle displayName avatarUrl").lean();
  if (!v) return res.status(404).json({ error: "not_found" });
  if (v.status !== "ready") return res.json({ id: String(v._id), status: v.status, rejectReason: v.rejectReason });
  const [item] = await serializeVideos([v], req.userId);
  res.json({ ...item, status: v.status });
});

// ---- Likes ----
videosRouter.post("/:id/like", requireAuth, async (req: AuthedRequest, res) => {
  const video = await Video.findOne({ _id: req.params.id, status: "ready" }, { author: 1 });
  if (!video) return res.status(404).json({ error: "not_found" });
  try {
    await Like.create({ user: req.userId, video: video._id });
  } catch (e: any) {
    if (e?.code === 11000) return res.json({ liked: true });
    throw e;
  }
  await Video.updateOne({ _id: video._id }, { $inc: { "stats.likes": 1 } });
  await User.updateOne({ _id: video.author }, { $inc: { "counts.likes": 1 } });
  // Creator earns once per (liker, video) — unlike/re-like never pays twice. No self-likes.
  if (String(video.author) !== req.userId) {
    await awardPoints({
      userId: video.author,
      reason: "like_received",
      delta: POINT_RULES.like_received,
      idempotencyKey: `like:${req.userId}:${video._id}`,
      refType: "Video",
      refId: video._id,
    });
    // At most one "liked your video" push per video every 10 minutes, so a viral video doesn't spam
    notifyThrottled(`like:${video._id}`, 600, video.author, {
      title: "❤️ New like",
      body: `${await actorName(req.userId)} liked your video`,
      data: { url: "/profile", videoId: String(video._id) },
    }).catch(() => {});
  }
  rescore(video._id).catch(() => {});
  res.json({ liked: true });
});

videosRouter.delete("/:id/like", requireAuth, async (req: AuthedRequest, res) => {
  const del = await Like.deleteOne({ user: req.userId, video: req.params.id });
  if (del.deletedCount) {
    const v = await Video.findByIdAndUpdate(req.params.id, { $inc: { "stats.likes": -1 } }, { projection: { author: 1 } });
    if (v) await User.updateOne({ _id: v.author }, { $inc: { "counts.likes": -1 } });
  }
  res.json({ liked: false });
});

// ---- Views / shares ----
videosRouter.post("/:id/view", optionalAuth, async (req, res) => {
  const { watchedSec } = z.object({ watchedSec: z.number().min(0).max(600).default(0) }).parse(req.body ?? {});
  await Video.updateOne({ _id: req.params.id }, { $inc: { "stats.views": 1, "stats.watchTimeSec": watchedSec } });
  res.json({ ok: true });
});

videosRouter.post("/:id/share", requireAuth, async (req: AuthedRequest, res) => {
  const video = await Video.findByIdAndUpdate(req.params.id, { $inc: { "stats.shares": 1 } }, { projection: { author: 1 } });
  if (!video) return res.status(404).json({ error: "not_found" });
  if (String(video.author) !== req.userId) {
    await awardPoints({
      userId: video.author,
      reason: "share_received",
      delta: POINT_RULES.share_received,
      idempotencyKey: `share:${req.userId}:${video._id}`,
      refType: "Video",
      refId: video._id,
    });
  }
  rescore(video._id).catch(() => {});
  res.json({ ok: true });
});

// ---- Comments ----
videosRouter.get("/:id/comments", async (req, res) => {
  const comments = await Comment.find({ video: req.params.id, status: "visible", parent: null })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate("user", "handle displayName avatarUrl")
    .lean();
  res.json(comments);
});

videosRouter.post("/:id/comments", requireAuth, async (req: AuthedRequest, res) => {
  const { text, parent } = z.object({ text: z.string().trim().min(1).max(500), parent: z.string().optional() }).parse(req.body);
  const video = await Video.findOne({ _id: req.params.id, status: "ready" }, { author: 1 });
  if (!video) return res.status(404).json({ error: "not_found" });
  if (!(await allow(`comment:${req.userId}`, 200, 86400))) return res.status(429).json({ error: "daily_comment_limit" });
  const verdict = await moderateText(text);
  if (!verdict.allowed) return res.status(422).json({ error: "comment_blocked", reason: verdict.reason });
  const comment = await Comment.create({ video: video._id, user: req.userId, text, parent });
  await Video.updateOne({ _id: video._id }, { $inc: { "stats.comments": 1 } });
  if (String(video.author) !== req.userId) {
    // One paid comment per commenter per video
    await awardPoints({
      userId: video.author,
      reason: "comment_received",
      delta: POINT_RULES.comment_received,
      idempotencyKey: `comment:${req.userId}:${video._id}`,
      refType: "Video",
      refId: video._id,
    });
    notify(video.author, {
      title: `💬 ${await actorName(req.userId)} commented`,
      body: text.length > 120 ? `${text.slice(0, 117)}…` : text,
      data: { url: "/profile", videoId: String(video._id) },
    });
  }
  rescore(video._id).catch(() => {});
  res.status(201).json(await comment.populate("user", "handle displayName avatarUrl"));
});

// ---- Safety: report (Google Play UGC requirement) ----
videosRouter.post("/:id/report", requireAuth, async (req: AuthedRequest, res) => {
  const { reason, note } = z.object({ reason: z.enum(REPORT_REASONS), note: z.string().max(500).optional() }).parse(req.body);
  const video = await Video.findById(req.params.id, { _id: 1 });
  if (!video) return res.status(404).json({ error: "not_found" });
  try {
    await Report.create({ reporter: req.userId, targetType: "video", targetId: video._id, reason, note });
  } catch (e: any) {
    if (e?.code !== 11000) throw e; // already reported by this user
  }
  const count = await Report.countDocuments({ targetType: "video", targetId: video._id, status: "open" });
  if (count >= AUTO_HIDE_REPORTS || reason === "animal_cruelty") {
    // Pulled from feeds until a moderator reviews it in the admin panel
    await Video.updateOne({ _id: video._id, status: "ready" }, { status: "rejected", rejectReason: "under_review" });
  }
  res.json({ ok: true });
});
