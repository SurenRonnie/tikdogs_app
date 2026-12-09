import express from "express";
import cors from "cors";
import helmet from "helmet";
import { ZodError } from "zod";
import { config } from "./config";
import { connectMongo } from "./lib/db";
import { bucketMediaProxy, storageDirs } from "./storage";
import { authRouter } from "./routes/auth";
import { videosRouter } from "./routes/videos";
import { feedRouter } from "./routes/feed";
import { usersRouter } from "./routes/users";
import { rewardsRouter, websiteRouter } from "./routes/rewards";
import { aiRouter } from "./routes/ai";
import { legalRouter } from "./routes/legal";
import { aiEnabled } from "./services/ai";
import { startWorkers } from "./queues/worker";

async function main() {
  await connectMongo();
  const app = express();
  // Behind Caddy/Nginx/a load balancer in production: trust the first proxy so req.ip (rate limits) is the real client
  if (config.NODE_ENV === "production") app.set("trust proxy", 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  // Locally stored media (HLS segments, thumbnails). Put Nginx/CDN in front in production.
  app.use(
    "/media/hls",
    express.static(storageDirs.hls, {
      setHeaders: (res, p) => {
        if (p.endsWith(".m3u8")) res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        if (p.endsWith(".ts")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      },
    })
  );
  app.use("/media/thumbs", express.static(storageDirs.thumbs, { maxAge: "7d" }));
  app.use("/media/images", express.static(storageDirs.images, { maxAge: "7d" }));
  // Private bucket (STORAGE_PROVIDER=s3 without S3_PUBLIC_URL): stream media from it
  const proxy = bucketMediaProxy();
  if (proxy) app.use("/media", proxy);

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", authRouter);
  app.use("/videos", videosRouter);
  app.use("/feed", feedRouter);
  app.use("/users", usersRouter);
  app.use("/rewards", rewardsRouter);
  app.use("/website", websiteRouter);
  app.use("/ai", aiRouter);
  app.use("/legal", legalRouter);

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ZodError) return res.status(400).json({ error: "validation", issues: err.issues });
    if (err?.name === "CastError") return res.status(400).json({ error: "bad_id" });
    console.error(err);
    res.status(500).json({ error: "internal" });
  });

  app.listen(config.PORT, "0.0.0.0", () =>
    console.log(`[api] http://0.0.0.0:${config.PORT}  public=${config.PUBLIC_BASE_URL}  AI=${aiEnabled() ? "ON" : "OFF"}`)
  );
  if (config.RUN_WORKER) startWorkers();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
