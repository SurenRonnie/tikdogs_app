import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import type { Request, Response, NextFunction } from "express";
import type { Readable } from "node:stream";
import { config } from "../config";

/**
 * Storage abstraction. Transcoding always runs here with ffmpeg; the provider decides where the result lives:
 *  - local: this server's disk, served under /media (VPS with a persistent disk)
 *  - s3:    an S3-compatible bucket (Cloudflare R2, AWS S3, B2), for hosts whose disk is wiped on deploy (Render)
 *  - mux:   later, without touching routes or the app.
 */
export interface ProcessedVideo {
  hlsUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  width: number;
  height: number;
}

export interface StorageProvider {
  /** Absolute path where multer should write raw uploads */
  rawDir(): string;
  /** Turn a raw upload into a streamable rendition + thumbnail */
  processVideo(videoId: string, rawFile: string): Promise<ProcessedVideo>;
  /** Extract N evenly-spaced JPEG keyframes for AI analysis */
  extractKeyframes(rawFile: string, count: number): Promise<string[]>;
  /** Remove every stored file of a video (account deletion) */
  deleteVideo(videoId: string, rawKey?: string): Promise<void>;
}

const root = path.resolve(config.STORAGE_DIR);
const dirs = {
  raw: path.join(root, "raw"),
  hls: path.join(root, "hls"),
  thumbs: path.join(root, "thumbs"),
  frames: path.join(root, "frames"),
  images: path.join(root, "images"),
};
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
export const storageDirs = { root, ...dirs };

function run(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error("ffmpeg binary not found"));
    const p = spawn(ffmpegPath as unknown as string, args, { windowsHide: true });
    let err = "";
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("close", (code) =>
      code === 0 ? resolve(err) : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-800)}`))
    );
  });
}

/** ffmpeg prints "Duration: 00:00:12.34" and "1080x1920" to stderr */
async function probe(file: string) {
  const out = await run(["-hide_banner", "-i", file, "-f", "null", "-t", "0.1", "-"]).catch(
    (e: Error) => e.message
  );
  const dm = /Duration: (\d+):(\d+):([\d.]+)/.exec(out);
  const durationSec = dm ? +dm[1] * 3600 + +dm[2] * 60 + parseFloat(dm[3]) : 0;
  const sm = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(out);
  return { durationSec, width: sm ? +sm[1] : 0, height: sm ? +sm[2] : 0 };
}

class LocalStorage implements StorageProvider {
  rawDir() {
    return dirs.raw;
  }

  async processVideo(videoId: string, rawFile: string): Promise<ProcessedVideo> {
    const meta = await probe(rawFile);
    const outDir = path.join(dirs.hls, videoId);
    fs.mkdirSync(outDir, { recursive: true });

    // Single 720p-wide rendition, 2s segments: fast start + smooth swipe preloading.
    await run([
      "-y", "-i", rawFile,
      "-vf", "scale='min(720,iw)':-2",
      "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-crf", "23",
      "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
      "-c:a", "aac", "-b:a", "128k", "-ac", "2",
      "-hls_time", "2", "-hls_playlist_type", "vod",
      "-hls_segment_filename", path.join(outDir, "seg_%03d.ts"),
      path.join(outDir, "index.m3u8"),
    ]);

    const thumbFile = path.join(dirs.thumbs, `${videoId}.jpg`);
    await run(["-y", "-ss", "0.5", "-i", rawFile, "-frames:v", "1", "-vf", "scale=480:-2", thumbFile]);

    const base = config.PUBLIC_BASE_URL.replace(/\/$/, "");
    return {
      hlsUrl: `${base}/media/hls/${videoId}/index.m3u8`,
      thumbnailUrl: `${base}/media/thumbs/${videoId}.jpg`,
      ...meta,
    };
  }

  async extractKeyframes(rawFile: string, count: number): Promise<string[]> {
    const { durationSec } = await probe(rawFile);
    const id = path.basename(rawFile, path.extname(rawFile));
    const files: string[] = [];
    for (let i = 0; i < count; i++) {
      const t = ((i + 0.5) / count) * Math.max(durationSec, 1);
      const f = path.join(dirs.frames, `${id}_${i}.jpg`);
      await run(["-y", "-ss", t.toFixed(2), "-i", rawFile, "-frames:v", "1", "-vf", "scale=512:-2", f]);
      files.push(f);
    }
    return files;
  }

  async deleteVideo(videoId: string, rawKey?: string) {
    await Promise.all([
      fs.promises.rm(path.join(dirs.hls, videoId), { recursive: true, force: true }),
      fs.promises.rm(path.join(dirs.thumbs, `${videoId}.jpg`), { force: true }),
      rawKey ? fs.promises.rm(path.join(dirs.raw, rawKey), { force: true }) : undefined,
    ]);
  }
}

const CONTENT_TYPES: Record<string, string> = {
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".jpg": "image/jpeg",
};

/**
 * Transcodes on local disk like LocalStorage, uploads the HLS files + thumbnail to the bucket,
 * then deletes the local copies (and the raw upload).
 *  - S3_PUBLIC_URL set: the app loads media straight from the (public) bucket or its CDN.
 *  - S3_PUBLIC_URL empty: the bucket stays private and this API streams media from it under /media
 *    (bucketMediaProxy below). No public bucket needed, e.g. Backblaze B2 without a payment history.
 */
class S3Storage extends LocalStorage {
  private client: S3Client;
  private bucket: string;
  private publicUrl: string;

  constructor() {
    super();
    const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_URL, S3_ENDPOINT, S3_REGION } = config;
    if (!(S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY))
      throw new Error("STORAGE_PROVIDER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY");
    this.bucket = S3_BUCKET;
    // No public bucket URL → media links point at this API, which streams from the private bucket
    this.publicUrl = (S3_PUBLIC_URL ?? `${config.PUBLIC_BASE_URL}/media`).replace(/\/$/, "");
    this.client = new S3Client({
      region: S3_REGION,
      endpoint: S3_ENDPOINT,
      // Custom endpoints (R2, B2, MinIO) all accept bucket-in-path URLs
      forcePathStyle: !!S3_ENDPOINT,
      // Only send/verify checksums when the API requires them: newer SDK defaults break some S3-compatible stores (B2, R2)
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
    });
  }

  private put(key: string, file: string, cacheControl: string) {
    return this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: fs.readFileSync(file),
        ContentType: CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
        CacheControl: cacheControl,
      })
    );
  }

  async processVideo(videoId: string, rawFile: string): Promise<ProcessedVideo> {
    const local = await super.processVideo(videoId, rawFile);
    const hlsDir = path.join(dirs.hls, videoId);
    const thumbFile = path.join(dirs.thumbs, `${videoId}.jpg`);
    const files = fs.readdirSync(hlsDir);
    // Segments first, playlist last: a player never sees a playlist whose segments are missing
    const ordered = [...files.filter((f) => !f.endsWith(".m3u8")), ...files.filter((f) => f.endsWith(".m3u8"))];
    for (let i = 0; i < ordered.length; i += 8) {
      await Promise.all(
        ordered.slice(i, i + 8).map((f) =>
          this.put(`hls/${videoId}/${f}`, path.join(hlsDir, f), f.endsWith(".ts") ? "public, max-age=31536000, immutable" : "public, max-age=300")
        )
      );
    }
    await this.put(`thumbs/${videoId}.jpg`, thumbFile, "public, max-age=604800");
    await super.deleteVideo(videoId, path.basename(rawFile));
    return {
      ...local,
      hlsUrl: `${this.publicUrl}/hls/${videoId}/index.m3u8`,
      thumbnailUrl: `${this.publicUrl}/thumbs/${videoId}.jpg`,
    };
  }

  /** Read one object (optionally a byte range) for the media proxy */
  get(key: string, range?: string) {
    return this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: range }));
  }

  async deleteVideo(videoId: string, rawKey?: string) {
    await super.deleteVideo(videoId, rawKey);
    const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: `hls/${videoId}/` }));
    const keys = [...(listed.Contents ?? []).map((o) => o.Key!), `thumbs/${videoId}.jpg`];
    await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }));
  }
}

export const storage: StorageProvider = (() => {
  if (config.STORAGE_PROVIDER === "local") return new LocalStorage();
  if (config.STORAGE_PROVIDER === "s3") return new S3Storage();
  throw new Error("Mux provider not implemented yet: set STORAGE_PROVIDER=local or s3");
})();

/** Only these keys can be read through the proxy: one video's HLS files or thumbnail, nothing else in the bucket */
const PROXY_KEY = /^(hls\/[a-f0-9]{24}\/[A-Za-z0-9_.-]+\.(m3u8|ts)|thumbs\/[a-f0-9]{24}\.jpg)$/;

/**
 * Express handler for /media when the bucket is private (STORAGE_PROVIDER=s3 without S3_PUBLIC_URL).
 * Streams the object from the bucket, with HTTP Range support. Returns null when not needed.
 */
export function bucketMediaProxy() {
  if (!(storage instanceof S3Storage) || config.S3_PUBLIC_URL) return null;
  const s3 = storage;
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const key = req.path.replace(/^\//, "");
    if (!PROXY_KEY.test(key)) return next();
    try {
      const range = typeof req.headers.range === "string" ? req.headers.range : undefined;
      const obj = await s3.get(key, range);
      res.status(obj.ContentRange ? 206 : 200);
      res.setHeader("Content-Type", CONTENT_TYPES[path.extname(key)] ?? obj.ContentType ?? "application/octet-stream");
      res.setHeader("Cache-Control", obj.CacheControl ?? "public, max-age=300");
      res.setHeader("Accept-Ranges", "bytes");
      if (obj.ContentLength != null) res.setHeader("Content-Length", String(obj.ContentLength));
      if (obj.ContentRange) res.setHeader("Content-Range", obj.ContentRange);
      if (obj.ETag) res.setHeader("ETag", obj.ETag);
      const body = obj.Body as Readable;
      if (req.method === "HEAD") {
        body?.destroy();
        return res.end();
      }
      body.on("error", () => res.destroy());
      body.pipe(res);
    } catch (e: any) {
      const status = e?.$metadata?.httpStatusCode;
      if (status === 404 || e?.name === "NoSuchKey") return res.status(404).end();
      if (status === 416) return res.status(416).end();
      console.warn("[media] bucket read failed:", e?.name ?? e);
      res.status(502).end();
    }
  };
}

/** Turn a stored relative media path into an absolute URL for clients (absolute URLs pass through) */
export function mediaUrl(p?: string | null) {
  if (!p) return undefined;
  if (/^https?:\/\//.test(p)) return p;
  return config.PUBLIC_BASE_URL.replace(/\/$/, "") + p;
}

/**
 * Tile 4 keyframes into one 2x2 JPEG so a vision model sees the whole clip in a single image
 * (one API call, works with models that accept only one image).
 */
export async function contactSheet(frames: string[], outFile: string) {
  const f = frames.slice(0, 4);
  while (f.length < 4) f.push(f[f.length - 1]);
  await runFfmpeg([
    "-y",
    ...f.flatMap((x) => ["-i", x]),
    "-filter_complex",
    "[0:v][1:v][2:v][3:v]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0,scale=1024:-2",
    "-frames:v", "1",
    outFile,
  ]);
  return outFile;
}

export const runFfmpeg = run;
