import { Router, type Request } from "express";
import { z } from "zod";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { allow } from "../services/limits";
import { checkOtp, normalizePhone, OtpError, startOtp } from "../services/otp";
import { isExpoPushToken, removeToken } from "../services/push";
import { User, Video, Like, Comment, Follow, Dog } from "../models";
import { storageDirs, mediaUrl } from "../storage";
import { config } from "../config";
import { requireAuth, signToken, type AuthedRequest } from "../middleware/auth";

export const authRouter = Router();

/** Find the account for a phone number, or create it on first login. */
async function loginByPhone(phone: string, displayName?: string) {
  let user = await User.findOne({ phone });
  if (!user) {
    const base = (displayName ?? "doglover").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16) || "doglover";
    user = await User.create({
      phone,
      displayName: displayName ?? "Dog Lover",
      handle: `${base}${crypto.randomInt(1000, 10000)}`,
    });
  }
  if (user.banned) return null;
  return {
    token: signToken(String(user._id), user.role),
    user: { _id: user._id, handle: user.handle, displayName: user.displayName },
  };
}

const ip = (req: Request) => req.ip ?? "unknown";

/** Step 1: send an SMS code. Rate-limited per phone and per IP (SMS costs money and attracts abuse). */
authRouter.post("/otp/start", async (req, res) => {
  const phone = normalizePhone(z.object({ phone: z.string().max(24) }).parse(req.body).phone);
  if (!phone) return res.status(400).json({ error: "invalid_phone" });
  if (!(await allow(`otp:start:${phone}`, 5, 3600)) || !(await allow(`otp:start-ip:${ip(req)}`, 30, 3600)))
    return res.status(429).json({ error: "too_many_attempts" });
  try {
    await startOtp(phone);
  } catch (e) {
    if (e instanceof OtpError) return res.status(e.message === "invalid_phone" ? 400 : 429).json({ error: e.message });
    throw e;
  }
  res.json({ sent: true, phone });
});

/** Step 2: check the code and log in (creates the account on first login). */
authRouter.post("/otp/verify", async (req, res) => {
  const body = z
    .object({ phone: z.string().max(24), code: z.string().trim().min(4).max(8), displayName: z.string().trim().min(1).max(40).optional() })
    .parse(req.body);
  const phone = normalizePhone(body.phone);
  if (!phone) return res.status(400).json({ error: "invalid_phone" });
  if (!(await allow(`otp:verify:${phone}`, 8, 600))) return res.status(429).json({ error: "too_many_attempts" });
  if (!(await checkOtp(phone, body.code))) return res.status(401).json({ error: "wrong_code" });
  const session = await loginByPhone(phone, body.displayName);
  if (!session) return res.status(403).json({ error: "account_suspended" });
  res.json(session);
});

/**
 * DEV ONLY: log in with just a phone number (no OTP) for local demos and seeded accounts.
 * Returns 404 unless ALLOW_DEV_LOGIN=true; the server refuses to start in production with it on.
 */
authRouter.post("/dev-login", async (req, res) => {
  if (!config.ALLOW_DEV_LOGIN) return res.status(404).end();
  const body = z
    .object({ phone: z.string().min(6), displayName: z.string().min(1).optional() })
    .parse(req.body);
  const session = await loginByPhone(body.phone, body.displayName);
  if (!session) return res.status(403).json({ error: "account_suspended" });
  res.json(session);
});

/** Lets the app show the dev shortcut only when the server allows it */
authRouter.get("/options", (_req, res) => {
  res.json({ devLogin: config.ALLOW_DEV_LOGIN, otp: true });
});

authRouter.get("/me", requireAuth, async (req: AuthedRequest, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(404).json({ error: "not_found" });
  const { phone: _p, riskScore: _r, blocked: _b, pushTokens: _t, ...safe } = user.toObject();
  res.json({ ...safe, avatarUrl: mediaUrl(user.avatarUrl) });
});

/**
 * Delete account (Google Play requires in-app account deletion).
 * Removes the profile, dogs, videos (incl. media files), likes, comments and follows.
 * Points ledger & redemption rows are kept, de-linked, for financial audit as the privacy policy states.
 */
authRouter.delete("/me", requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const videos = await Video.find({ author: uid }, { _id: 1, "storage.rawKey": 1 }).lean();
  const videoIds = videos.map((v) => v._id);

  // Undo this user's likes/follows on other people's counters
  const likes = await Like.find({ user: uid }, { video: 1 }).lean();
  for (const l of likes) await Video.updateOne({ _id: l.video }, { $inc: { "stats.likes": -1 } });
  const follows = await Follow.find({ $or: [{ follower: uid }, { following: uid }] }).lean();
  for (const f of follows) {
    if (String(f.follower) === uid) await User.updateOne({ _id: f.following }, { $inc: { "counts.followers": -1 } });
    else await User.updateOne({ _id: f.follower }, { $inc: { "counts.following": -1 } });
  }

  await Promise.all([
    Like.deleteMany({ $or: [{ user: uid }, { video: { $in: videoIds } }] }),
    Comment.deleteMany({ $or: [{ user: uid }, { video: { $in: videoIds } }] }),
    Follow.deleteMany({ $or: [{ follower: uid }, { following: uid }] }),
    Dog.deleteMany({ owner: uid }),
    Video.deleteMany({ author: uid }),
    User.deleteOne({ _id: uid }),
  ]);

  for (const v of videos) {
    const id = String(v._id);
    fs.rm(path.join(storageDirs.hls, id), { recursive: true, force: true }, () => {});
    fs.rm(path.join(storageDirs.thumbs, `${id}.jpg`), { force: true }, () => {});
    if (v.storage?.rawKey) fs.rm(path.join(storageDirs.raw, v.storage.rawKey), { force: true }, () => {});
  }
  res.json({ deleted: true });
});

// ---- Push notification tokens ----
const PushToken = z.object({ token: z.string().refine(isExpoPushToken, "not an Expo push token"), platform: z.enum(["ios", "android"]).optional() });

/** The app registers its Expo push token after login (and whenever the token rotates). */
authRouter.post("/push-tokens", requireAuth, async (req: AuthedRequest, res) => {
  const { token, platform } = PushToken.parse(req.body);
  // A device belongs to whoever is logged in on it now
  await User.updateMany({ _id: { $ne: req.userId }, "pushTokens.token": token }, { $pull: { pushTokens: { token } } });
  await User.updateOne({ _id: req.userId }, { $pull: { pushTokens: { token } } });
  await User.updateOne(
    { _id: req.userId },
    { $push: { pushTokens: { $each: [{ token, platform, updatedAt: new Date() }], $slice: -10 } } }
  );
  res.json({ ok: true });
});

/** Called on logout. No auth needed: the token itself proves the device (it's only ever unregistered). */
authRouter.post("/push-tokens/remove", async (req, res) => {
  const { token } = PushToken.pick({ token: true }).parse(req.body);
  await removeToken(token);
  res.json({ ok: true });
});
