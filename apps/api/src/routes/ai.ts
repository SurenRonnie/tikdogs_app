import fs from "node:fs";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { requireAuth, optionalAuth, type AuthedRequest } from "../middleware/auth";
import { aiEnabled, pawPal, scanBreed, translate, AiUnavailable } from "../services/ai";
import { searchVideos, similarVideos } from "../services/vector";
import { allow } from "../services/limits";
import { storageDirs } from "../storage";
import { serializeVideos } from "./videos";

export const aiRouter = Router();

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: storageDirs.frames,
    filename: (_r, _f, cb) => cb(null, `scan_${crypto.randomBytes(8).toString("hex")}.jpg`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => cb(null, f.mimetype.startsWith("image/")),
});

aiRouter.get("/status", (_req, res) => res.json({ enabled: aiEnabled() }));

/** Breed Scanner: photo → breed, traits, fun fact */
aiRouter.post("/breed", requireAuth, imageUpload.single("image"), async (req: AuthedRequest, res) => {
  const file = req.file?.path;
  try {
    if (!file) return res.status(400).json({ error: "image required (field 'image')" });
    if (!(await allow(`breed:${req.userId}`, 40, 86400))) return res.status(429).json({ error: "daily_limit" });
    res.json(await scanBreed(file));
  } finally {
    if (file) fs.rm(file, () => {});
  }
});

/** PawPal: dog-care assistant chat */
aiRouter.post("/pawpal", requireAuth, async (req: AuthedRequest, res) => {
  const { messages } = z
    .object({
      messages: z
        .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(2000) }))
        .min(1)
        .max(30),
    })
    .parse(req.body);
  if (!(await allow(`pawpal:${req.userId}`, 120, 86400))) return res.status(429).json({ error: "daily_limit" });
  res.json({ reply: await pawPal(messages) });
});

/** Ask-AI visual search (NV-CLIP) with text fallback */
aiRouter.get("/search", optionalAuth, async (req: AuthedRequest, res) => {
  const { q } = z.object({ q: z.string().trim().min(1).max(200) }).parse(req.query);
  const { mode, items } = await searchVideos(q, 24);
  res.json({ mode, items: await serializeVideos(items as any[], req.userId) });
});

aiRouter.get("/similar/:id", optionalAuth, async (req: AuthedRequest, res) => {
  const items = await similarVideos(String(req.params.id));
  res.json({ items: await serializeVideos(items as any[], req.userId) });
});

/** Auto-translate captions/comments */
aiRouter.post("/translate", requireAuth, async (req: AuthedRequest, res) => {
  const { text, target } = z.object({ text: z.string().min(1).max(2000), target: z.string().min(2).max(30) }).parse(req.body);
  if (!(await allow(`translate:${req.userId}`, 300, 86400))) return res.status(429).json({ error: "daily_limit" });
  res.json({ text: await translate(text, target) });
});

// Map "AI off" to 503 so the app can show a friendly message
aiRouter.use((err: any, _req: any, res: any, next: any) => {
  if (err instanceof AiUnavailable) return res.status(503).json({ error: "ai_not_configured" });
  if (err?.name === "TimeoutError" || /NVIDIA/.test(err?.message ?? "")) {
    console.warn("[ai]", err.message);
    return res.status(502).json({ error: "ai_unavailable" });
  }
  next(err);
});
