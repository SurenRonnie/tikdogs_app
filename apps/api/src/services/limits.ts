import { redis } from "../lib/db";

/** Fixed-window rate limit per key. Returns true if the call is allowed. */
export async function allow(key: string, max: number, windowSec: number) {
  const k = `rl:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.expire(k, windowSec);
  return n <= max;
}
