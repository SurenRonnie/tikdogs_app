import mongoose from "mongoose";
import { Redis } from "ioredis";
import { config } from "../config";

export async function connectMongo() {
  await mongoose.connect(config.MONGO_URI);
  console.log("[db] mongo connected");
}

// BullMQ requires maxRetriesPerRequest: null on its connections
export function createRedis() {
  return new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
}

/**
 * Key namespace for a Redis shared with other apps. BullMQ must not use ioredis' keyPrefix,
 * so queues get BullMQ's own `prefix` option and every other key goes through the prefixed client below.
 */
export const keyPrefix = config.REDIS_PREFIX ? `${config.REDIS_PREFIX}:` : "";
export const bullPrefix = `${keyPrefix}bull`;

/** Client for app keys (rate limits, reset codes, points caps, push throttles): all keys get keyPrefix */
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null, keyPrefix: keyPrefix || undefined });
