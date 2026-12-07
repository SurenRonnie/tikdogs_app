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

export const redis = createRedis();
