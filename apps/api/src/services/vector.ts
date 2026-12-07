import { Video } from "../models";
import { embed } from "./ai";

const INDEX = "video_embedding";
let ensured = false;

/** Create the Atlas Vector Search index the first time we know the embedding size */
export async function ensureVectorIndex(dimensions: number) {
  if (ensured) return;
  try {
    const existing = await Video.collection.listSearchIndexes(INDEX).toArray();
    if (existing.length === 0) {
      await Video.collection.createSearchIndex({
        name: INDEX,
        type: "vectorSearch",
        definition: {
          fields: [
            { type: "vector", path: "ai.embedding", numDimensions: dimensions, similarity: "cosine" },
            { type: "filter", path: "status" },
          ],
        },
      } as any);
      console.log(`[vector] created index ${INDEX} (${dimensions} dims)`);
    }
    ensured = true;
  } catch (e: any) {
    console.warn("[vector] index setup failed (search falls back to text):", e.message);
  }
}

const POPULATE = { path: "author", select: "handle displayName avatarUrl" };

/**
 * "Ask AI" search: the query text is embedded with Nemotron embed (same space as the video descriptions),
 * so "golden retriever swimming" finds matching clips even without those words in the caption.
 * Falls back to caption/hashtag/breed text search when AI is off or the index isn't ready.
 */
export async function searchVideos(q: string, limit = 20) {
  const vector = await embed(q, "query");
  if (vector) {
    try {
      const docs = await Video.aggregate([
        {
          $vectorSearch: {
            index: INDEX,
            path: "ai.embedding",
            queryVector: vector,
            numCandidates: Math.max(100, limit * 10),
            limit,
            filter: { status: "ready" },
          },
        },
        { $project: { "ai.embedding": 0 } },
      ]);
      if (docs.length) return { mode: "ai" as const, items: await Video.populate(docs, POPULATE) };
    } catch (e: any) {
      console.warn("[vector] search failed, using text:", e.message);
    }
  }
  const rx = new RegExp(q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  const items = await Video.find({
    status: "ready",
    $or: [{ caption: rx }, { hashtags: rx }, { "ai.breeds": rx }, { "ai.labels": rx }],
  })
    .sort({ score: -1 })
    .limit(limit)
    .populate(POPULATE)
    .lean();
  return { mode: "text" as const, items };
}

/** "More like this": nearest neighbours of a video's own embedding */
export async function similarVideos(videoId: string, limit = 12) {
  const v = await Video.findById(videoId, { "ai.embedding": 1 }).select("+ai.embedding").lean();
  const vector = (v as any)?.ai?.embedding as number[] | undefined;
  if (!vector?.length) return [];
  try {
    const docs = await Video.aggregate([
      { $vectorSearch: { index: INDEX, path: "ai.embedding", queryVector: vector, numCandidates: 200, limit: limit + 1, filter: { status: "ready" } } },
      { $match: { _id: { $ne: v!._id } } },
      { $project: { "ai.embedding": 0 } },
    ]);
    return Video.populate(docs.slice(0, limit), POPULATE);
  } catch {
    return [];
  }
}
