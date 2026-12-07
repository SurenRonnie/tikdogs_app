import { Router } from "express";
import { z } from "zod";
import { Video, Follow, User } from "../models";
import { optionalAuth, requireAuth, type AuthedRequest } from "../middleware/auth";
import { serializeVideos } from "./videos";

export const feedRouter = Router();
const PAGE = 8;

/** Authors the viewer blocked never show up in their feeds */
async function blockedBy(viewerId?: string) {
  if (!viewerId) return [];
  const u = await User.findById(viewerId, { blocked: 1 }).lean();
  return u?.blocked ?? [];
}

/**
 * For You: ranked by time-decayed score (AI personalization via Vector Search comes next).
 * Cursor = offset for now; switch to score+id keyset when volume grows.
 */
feedRouter.get("/for-you", optionalAuth, async (req: AuthedRequest, res) => {
  const { cursor } = z.object({ cursor: z.coerce.number().min(0).default(0) }).parse(req.query);
  const blocked = await blockedBy(req.userId);
  const videos = await Video.find({ status: "ready", ...(blocked.length ? { author: { $nin: blocked } } : {}) })
    .sort({ score: -1, createdAt: -1 })
    .skip(cursor)
    .limit(PAGE)
    .populate("author", "handle displayName avatarUrl")
    .lean();
  res.json({
    items: await serializeVideos(videos, req.userId),
    nextCursor: videos.length === PAGE ? cursor + PAGE : null,
  });
});

feedRouter.get("/following", requireAuth, async (req: AuthedRequest, res) => {
  const { cursor } = z.object({ cursor: z.string().datetime().optional() }).parse(req.query);
  const follows = await Follow.find({ follower: req.userId }, { following: 1 }).lean();
  const filter: any = { status: "ready", author: { $in: follows.map((f) => f.following) } };
  if (cursor) filter.createdAt = { $lt: new Date(cursor) };
  const videos = await Video.find(filter)
    .sort({ createdAt: -1 })
    .limit(PAGE)
    .populate("author", "handle displayName avatarUrl")
    .lean();
  res.json({
    items: await serializeVideos(videos, req.userId),
    nextCursor: videos.length === PAGE ? videos[videos.length - 1].createdAt.toISOString() : null,
  });
});
