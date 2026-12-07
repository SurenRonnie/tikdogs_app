import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { PointsLedger, Redemption, User } from "../models";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { spendPoints, awardPoints, POINT_RULES } from "../services/points";
import { config } from "../config";
import { notify } from "../services/push";

export const rewardsRouter = Router();
const MIN_REDEEM = 100;

rewardsRouter.get("/summary", requireAuth, async (req: AuthedRequest, res) => {
  const user = await User.findById(req.userId, { pointsBalance: 1, websiteAccountId: 1, walletAddress: 1 }).lean();
  const [held, pending] = await Promise.all([
    PointsLedger.aggregate([{ $match: { user: user!._id, status: "held" } }, { $group: { _id: null, sum: { $sum: "$delta" } } }]),
    Redemption.find({ user: req.userId, status: "pending" }).lean(),
  ]);
  res.json({
    balance: user?.pointsBalance ?? 0,
    held: held[0]?.sum ?? 0,
    pendingRedemptions: pending,
    linkedToWebsite: !!user?.websiteAccountId,
    rules: POINT_RULES,
    dailyCap: config.POINTS_DAILY_EARN_CAP,
    minRedeem: MIN_REDEEM,
  });
});

rewardsRouter.get("/history", requireAuth, async (req: AuthedRequest, res) => {
  const items = await PointsLedger.find({ user: req.userId }).sort({ createdAt: -1 }).limit(100).lean();
  res.json(items);
});

/** App → request to move points to the tikdogs.com website, where they become TIKS. */
rewardsRouter.post("/redeem", requireAuth, async (req: AuthedRequest, res) => {
  const { points } = z.object({ points: z.number().int().min(MIN_REDEEM) }).parse(req.body);
  const user = await User.findById(req.userId, { websiteAccountId: 1, walletAddress: 1 }).lean();
  if (!user?.websiteAccountId) return res.status(400).json({ error: "link_website_account_first" });

  const redemption = new Redemption({
    user: req.userId,
    points,
    websiteAccountId: user.websiteAccountId,
    walletAddress: user.walletAddress,
  });
  const ok = await spendPoints(req.userId!, points, "redemption", `redeem:${redemption._id}`, redemption._id);
  if (!ok) return res.status(400).json({ error: "insufficient_points" });
  await redemption.save();
  res.status(201).json(redemption);
});

// ---------------- Website integration (server-to-server) ----------------
// tikdogs.com calls these with header  x-website-secret: <WEBSITE_REDEEM_SECRET>
export const websiteRouter = Router();

websiteRouter.use((req, res, next) => {
  const got = Buffer.from(String(req.headers["x-website-secret"] ?? ""));
  const want = Buffer.from(config.WEBSITE_REDEEM_SECRET);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).end();
  next();
});

/** Website pulls pending redemptions, credits TIKS, then marks them complete or rejected. */
websiteRouter.get("/redemptions", async (_req, res) => {
  res.json(await Redemption.find({ status: "pending" }).sort({ createdAt: 1 }).limit(200).lean());
});

websiteRouter.post("/redemptions/:id/complete", async (req, res) => {
  const { websiteRef } = z.object({ websiteRef: z.string().min(1) }).parse(req.body);
  const r = await Redemption.findOneAndUpdate(
    { _id: req.params.id, status: "pending" },
    { status: "completed", websiteRef },
    { new: true }
  );
  if (!r) return res.status(404).json({ error: "not_pending" });
  notify(r.user, {
    title: "🪙 Points converted",
    body: `${r.points} Paw Points are now in your tikdogs.com account as TIKS.`,
    data: { url: "/rewards" },
  });
  res.json(r);
});

websiteRouter.post("/redemptions/:id/reject", async (req, res) => {
  const r = await Redemption.findOneAndUpdate({ _id: req.params.id, status: "pending" }, { status: "rejected" }, { new: true });
  if (!r) return res.status(404).json({ error: "not_pending" });
  // Refund the points
  await awardPoints({
    userId: r.user,
    reason: "adjustment",
    delta: r.points,
    idempotencyKey: `refund:${r._id}`,
    refType: "Redemption",
    refId: r._id,
  });
  res.json(r);
});

/** Website links a website account to an app user (e.g. after the user enters a code shown in the app). */
websiteRouter.post("/link", async (req, res) => {
  const body = z
    .object({ userId: z.string(), websiteAccountId: z.string(), walletAddress: z.string().optional() })
    .parse(req.body);
  await User.updateOne({ _id: body.userId }, { websiteAccountId: body.websiteAccountId, walletAddress: body.walletAddress });
  res.json({ ok: true });
});
