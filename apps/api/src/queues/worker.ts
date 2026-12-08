import { Worker } from "bullmq";
import { bullPrefix, connectMongo, createRedis } from "../lib/db";
import { Video } from "../models";
import { runVideoPipeline } from "../services/pipeline";
import { aiEnabled } from "../services/ai";
import { checkReceipts, deliver, notify } from "../services/push";
import { POINT_RULES } from "../services/points";
import { pushQueue, type ProcessVideoJob, type PushJob } from "./index";

const REJECT_TEXT: Record<string, string> = {
  no_dog_detected: "We couldn't spot a dog in it. TikDogs is dogs-only 🐶",
  unsafe_content: "It goes against our community guidelines.",
};

/**
 * Video pipeline + push notification workers. Started by this file as its own process (`npm run worker`),
 * or inside the API process when RUN_WORKER=true (single-service hosts like Render). Mongo must be connected.
 */
export function startWorkers() {
  const videoWorker = new Worker<ProcessVideoJob>(
    "video",
    async (job) => {
      const video = await runVideoPipeline(job.data.videoId, job.data.rawFile);
      if (!video) return;
      if (video.status === "ready") {
        notify(video.author, {
          title: "Your video is live! 🎉",
          body: `Dog lovers can watch it now. +${POINT_RULES.video_published} Paw Points`,
          data: { url: "/profile", videoId: String(video._id) },
        });
      } else if (video.status === "rejected") {
        notify(video.author, {
          title: "Your video wasn't posted",
          body: REJECT_TEXT[video.rejectReason ?? ""] ?? "It couldn't be published.",
          data: { url: "/create" },
        });
      }
    },
    { connection: createRedis(), prefix: bullPrefix, concurrency: 2 }
  );

  videoWorker.on("failed", async (job, err) => {
    console.error(`[worker] job ${job?.id} failed:`, err.message);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await Video.updateOne({ _id: job.data.videoId }, { status: "failed" });
    }
  });
  videoWorker.on("completed", (job) => console.log(`[worker] video ${job.data.videoId} done`));

  const pushWorker = new Worker<PushJob>(
    "push",
    async (job) => {
      if ("receipts" in job.data) return checkReceipts(job.data.receipts);
      const tickets = await deliver(job.data.userIds, job.data.msg);
      // Expo asks to read receipts after ~15 minutes to catch uninstalled apps / credential errors
      if (tickets.length) await pushQueue.add("receipts", { receipts: tickets }, { delay: 15 * 60_000 });
    },
    { connection: createRedis(), prefix: bullPrefix, concurrency: 4 }
  );
  pushWorker.on("failed", (job, err) => console.warn(`[push] job ${job?.id} failed:`, err.message));

  console.log(`[worker] listening on queues 'video' + 'push' (AI ${aiEnabled() ? "ON" : "OFF — set NVIDIA_API_KEY"})`);
  return [videoWorker, pushWorker];
}

// Run directly: `npm run worker` / `node dist/queues/worker.js`
if (require.main === module) {
  connectMongo()
    .then(startWorkers)
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
