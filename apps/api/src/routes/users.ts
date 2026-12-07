import { Router } from "express";
import { User, Follow, Video, Dog } from "../models";
import { optionalAuth, requireAuth, type AuthedRequest } from "../middleware/auth";
import { serializeVideos } from "./videos";
import { mediaUrl } from "../storage";
import { actorName, notifyThrottled } from "../services/push";

export const usersRouter = Router();

usersRouter.get("/:handle", optionalAuth, async (req: AuthedRequest, res) => {
  const user = await User.findOne({ handle: String(req.params.handle).toLowerCase() }, { phone: 0, email: 0, riskScore: 0, blocked: 0, pushTokens: 0 }).lean();
  if (!user) return res.status(404).json({ error: "not_found" });
  const [dogs, videos, following] = await Promise.all([
    Dog.find({ owner: user._id }).lean(),
    Video.find({ author: user._id, status: "ready" }).sort({ createdAt: -1 }).limit(60).populate("author", "handle displayName avatarUrl").lean(),
    req.userId ? Follow.exists({ follower: req.userId, following: user._id }) : null,
  ]);
  res.json({ user: { ...user, avatarUrl: mediaUrl(user.avatarUrl) }, dogs, videos: await serializeVideos(videos, req.userId), followedByMe: !!following });
});

usersRouter.post("/:id/follow", requireAuth, async (req: AuthedRequest, res) => {
  if (req.params.id === req.userId) return res.status(400).json({ error: "cannot_follow_self" });
  try {
    await Follow.create({ follower: req.userId, following: req.params.id });
    await User.updateOne({ _id: req.params.id }, { $inc: { "counts.followers": 1 } });
    await User.updateOne({ _id: req.userId }, { $inc: { "counts.following": 1 } });
    // Once per follower→user pair per day (follow/unfollow loops don't spam)
    await notifyThrottled(`follow:${req.userId}:${req.params.id}`, 86400, String(req.params.id), {
      title: "🐾 New follower",
      body: `${await actorName(req.userId)} started following you`,
      data: { url: "/profile" },
    });
  } catch (e: any) {
    if (e?.code !== 11000) throw e;
  }
  res.json({ following: true });
});

usersRouter.delete("/:id/follow", requireAuth, async (req: AuthedRequest, res) => {
  const del = await Follow.deleteOne({ follower: req.userId, following: req.params.id });
  if (del.deletedCount) {
    await User.updateOne({ _id: req.params.id }, { $inc: { "counts.followers": -1 } });
    await User.updateOne({ _id: req.userId }, { $inc: { "counts.following": -1 } });
  }
  res.json({ following: false });
});

// ---- Block (Google Play UGC requirement) ----
usersRouter.post("/:id/block", requireAuth, async (req: AuthedRequest, res) => {
  if (req.params.id === req.userId) return res.status(400).json({ error: "cannot_block_self" });
  await User.updateOne({ _id: req.userId }, { $addToSet: { blocked: req.params.id } });
  // Blocking also removes the follow relationship both ways
  const removed = await Follow.deleteMany({
    $or: [
      { follower: req.userId, following: req.params.id },
      { follower: req.params.id, following: req.userId },
    ],
  });
  if (removed.deletedCount) {
    await Promise.all([
      User.updateOne({ _id: req.userId }, { $set: { "counts.following": await Follow.countDocuments({ follower: req.userId }), "counts.followers": await Follow.countDocuments({ following: req.userId }) } }),
      User.updateOne({ _id: req.params.id }, { $set: { "counts.following": await Follow.countDocuments({ follower: req.params.id }), "counts.followers": await Follow.countDocuments({ following: req.params.id }) } }),
    ]);
  }
  res.json({ blocked: true });
});

usersRouter.delete("/:id/block", requireAuth, async (req: AuthedRequest, res) => {
  await User.updateOne({ _id: req.userId }, { $pull: { blocked: req.params.id } });
  res.json({ blocked: false });
});
