import { Queue } from "bullmq";
import { bullPrefix, createRedis } from "../lib/db";

export interface ProcessVideoJob {
  videoId: string;
  rawFile: string;
}

export const videoQueue = new Queue<ProcessVideoJob>("video", {
  connection: createRedis(),
  prefix: bullPrefix,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

/** "send": deliver a notification. "receipts": check Expo push receipts ~15 min later. */
export type PushJob =
  | { userIds: string[]; msg: { title: string; body: string; data?: Record<string, unknown> } }
  | { receipts: { id: string; token: string }[] };

export const pushQueue = new Queue<PushJob>("push", {
  connection: createRedis(),
  prefix: bullPrefix,
  defaultJobOptions: {
    attempts: 4,
    backoff: { type: "exponential", delay: 10_000 },
    removeOnComplete: 2000,
    removeOnFail: 2000,
  },
});
