import { Types } from "mongoose";
import { PointsLedger, User, POINT_REASONS } from "../models";
import { redis } from "../lib/db";
import { config } from "../config";

type Reason = (typeof POINT_REASONS)[number];

/** Points paid to the CREATOR when others engage. Tune with the client. */
export const POINT_RULES = {
  like_received: 2,
  comment_received: 1,
  share_received: 3,
  video_published: 5,
} as const;

const RISK_HOLD_THRESHOLD = 0.7;

function dayKey(userId: string) {
  return `points:earned:${userId}:${new Date().toISOString().slice(0, 10)}`;
}

/**
 * Credit points exactly once per idempotencyKey.
 * - earnings are capped per user per day (anti-farming)
 * - users with a high fraud riskScore get "held" entries an admin must review
 * Returns the ledger entry, or null when skipped (duplicate / cap reached).
 */
export async function awardPoints(opts: {
  userId: Types.ObjectId | string;
  reason: Reason;
  delta: number;
  idempotencyKey: string;
  refType?: string;
  refId?: Types.ObjectId;
}) {
  const userId = String(opts.userId);
  const isEarning = opts.delta > 0 && opts.reason !== "adjustment" && opts.reason !== "migration";

  if (isEarning) {
    const key = dayKey(userId);
    const earned = await redis.incrby(key, opts.delta);
    await redis.expire(key, 60 * 60 * 26);
    if (earned > config.POINTS_DAILY_EARN_CAP) {
      await redis.decrby(key, opts.delta);
      return null;
    }
  }

  const user = await User.findById(userId, { riskScore: 1 }).lean();
  if (!user) return null;
  const status = isEarning && (user.riskScore ?? 0) >= RISK_HOLD_THRESHOLD ? "held" : "credited";

  try {
    const entry = await PointsLedger.create({
      user: userId,
      delta: opts.delta,
      reason: opts.reason,
      refType: opts.refType,
      refId: opts.refId,
      idempotencyKey: opts.idempotencyKey,
      status,
    });
    if (status === "credited") {
      await User.updateOne({ _id: userId }, { $inc: { pointsBalance: opts.delta } });
    }
    return entry;
  } catch (e: any) {
    if (e?.code === 11000) {
      // Already paid for this event; undo the cap counter increment
      if (isEarning) await redis.decrby(dayKey(userId), opts.delta);
      return null;
    }
    throw e;
  }
}

/** Atomically spend points (redemption). Fails if balance is insufficient. */
export async function spendPoints(userId: string, points: number, reason: Reason, key: string, refId?: Types.ObjectId) {
  const res = await User.updateOne(
    { _id: userId, pointsBalance: { $gte: points } },
    { $inc: { pointsBalance: -points } }
  );
  if (res.modifiedCount !== 1) return false;
  await PointsLedger.create({
    user: userId,
    delta: -points,
    reason,
    refType: "Redemption",
    refId,
    idempotencyKey: key,
  });
  return true;
}
