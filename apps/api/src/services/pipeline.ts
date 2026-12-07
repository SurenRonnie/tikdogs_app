import fs from "node:fs";
import path from "node:path";
import { Video } from "../models";
import { storage, storageDirs, contactSheet } from "../storage";
import { analyzeVideoFrames, embed, extractHashtags } from "./ai";
import { awardPoints, POINT_RULES } from "./points";
import { ensureVectorIndex } from "./vector";
import { computeScore } from "./ranking";

/**
 * The upload pipeline, shared by the BullMQ worker and the demo seeder:
 * keyframes → AI (dog check, moderation, breed, caption, hashtags, dog thought, description)
 * → HLS transcode + thumbnail → text embedding for semantic search → ready → creator earns points.
 */
export async function runVideoPipeline(videoId: string, rawFile: string, opts: { awardPoints?: boolean } = {}) {
  const video = await Video.findById(videoId);
  if (!video) return;

  const frames = await storage.extractKeyframes(rawFile, 4);
  const sheet = await contactSheet(frames, path.join(storageDirs.frames, `${videoId}_sheet.jpg`)).catch(() => undefined);
  const ai = await analyzeVideoFrames(frames, video.caption, sheet);
  [...frames, sheet].forEach((f) => f && fs.rm(f, () => {}));

  if (ai.isDog === false || !ai.moderation.safe) {
    video.set({
      status: "rejected",
      rejectReason: ai.isDog === false ? "no_dog_detected" : "unsafe_content",
      ai,
    });
    await video.save();
    return video;
  }

  const out = await storage.processVideo(videoId, rawFile);

  // No caption from the user? Use the AI one. Hashtags = user's + AI suggestions.
  const caption = video.caption?.trim() ? video.caption : ai.suggestedCaption ?? "";
  const hashtags = [...new Set([...extractHashtags(caption), ...(video.hashtags ?? []), ...ai.suggestedHashtags])].slice(0, 10);
  const breeds = ai.breeds.length ? ai.breeds : video.ai?.breeds ?? [];
  const labels = ai.labels.length ? ai.labels : video.ai?.labels ?? [];

  // Semantic search vector: what the video shows (AI description) + what it's about (caption, tags, breeds)
  const embedding = await embed(
    [ai.description, caption, breeds.join(", "), labels.join(", "), hashtags.map((h) => `#${h}`).join(" ")]
      .filter(Boolean)
      .join("\n"),
    "passage"
  );

  video.set({
    status: "ready",
    caption,
    hashtags,
    "storage.hlsUrl": out.hlsUrl,
    "storage.thumbnailUrl": out.thumbnailUrl,
    durationSec: out.durationSec,
    width: out.width,
    height: out.height,
    // Keep pre-filled values (e.g. seeded demo data) when the AI is off or returns nothing
    ai: {
      ...ai,
      breeds,
      labels,
      dogThought: ai.dogThought ?? video.ai?.dogThought,
      embedding: embedding ?? undefined,
    },
  });
  video.score = computeScore(video as any);
  await video.save();
  if (embedding) await ensureVectorIndex(embedding.length);

  if (opts.awardPoints !== false) {
    await awardPoints({
      userId: video.author,
      reason: "video_published",
      delta: POINT_RULES.video_published,
      idempotencyKey: `publish:${videoId}`,
      refType: "Video",
      refId: video._id,
    });
  }
  return video;
}
