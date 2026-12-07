import type { Types } from "mongoose";
import { config } from "../config";
import { redis } from "../lib/db";
import { User } from "../models";
import { pushQueue } from "../queues";

/**
 * Push notifications through the Expo Push Service, which relays to FCM V1 (Android) and APNs (iOS).
 * FCM/APNs credentials live in EAS (`eas credentials`), not here. The app registers its Expo push token
 * with POST /me/push-tokens. Sending happens in the worker (BullMQ "push" queue) so API requests never wait.
 */
const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";

export interface PushMessage {
  title: string;
  body: string;
  /** Delivered to the app; `url` is the in-app route opened when the notification is tapped */
  data?: { url?: string; [k: string]: unknown };
}

export const isExpoPushToken = (t: string) => /^Expo(nent)?PushToken\[[^\]]+\]$/.test(t);

/** Fire-and-forget: queue a notification for one user. Never throws into the caller's request. */
export function notify(userId: Types.ObjectId | string, msg: PushMessage) {
  pushQueue.add("send", { userIds: [String(userId)], msg }).catch((e) => console.warn("[push] enqueue failed:", e.message));
}

/** Same as notify, but at most once per `windowSec` for the given key (e.g. likes on one video) */
export async function notifyThrottled(key: string, windowSec: number, userId: Types.ObjectId | string, msg: PushMessage) {
  const first = await redis.set(`push:throttle:${key}`, "1", "EX", windowSec, "NX");
  if (first) notify(userId, msg);
}

/** "Bruno" / "@bruno_bully" for notification text */
export async function actorName(userId: Types.ObjectId | string | undefined) {
  const u = await User.findById(userId, { displayName: 1, handle: 1 }).lean();
  return u?.displayName || (u?.handle ? `@${u.handle}` : "Someone");
}

function headers() {
  const h: Record<string, string> = {
    Accept: "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
  };
  // Only needed when "Enhanced push security" is switched on in the Expo dashboard
  if (config.EXPO_ACCESS_TOKEN) h.Authorization = `Bearer ${config.EXPO_ACCESS_TOKEN}`;
  return h;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  // 429 / 5xx are retryable: throw so BullMQ retries with backoff. 4xx are bad requests: don't retry forever.
  if (res.status === 429 || res.status >= 500) throw new Error(`Expo push ${res.status}`);
  const json = (await res.json()) as T & { errors?: unknown };
  if (!res.ok) {
    console.warn("[push] request rejected:", res.status, JSON.stringify(json).slice(0, 300));
    return { data: [] } as T;
  }
  return json;
}

const chunk = <T>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export async function removeToken(token: string) {
  await User.updateMany({ "pushTokens.token": token }, { $pull: { pushTokens: { token } } });
}

type Ticket = { status: "ok"; id: string } | { status: "error"; message: string; details?: { error?: string } };

/** Worker side: send to every device of the given users. Returns ticket ids to check receipts later. */
export async function deliver(userIds: string[], msg: PushMessage): Promise<{ id: string; token: string }[]> {
  const users = await User.find({ _id: { $in: userIds }, banned: { $ne: true } }, { pushTokens: 1 }).lean();
  const tokens = users.flatMap((u) => (u.pushTokens ?? []).map((t) => t.token)).filter(isExpoPushToken);
  if (!tokens.length) return [];

  const receipts: { id: string; token: string }[] = [];
  for (const group of chunk(tokens, 100)) {
    const messages = group.map((to) => ({
      to,
      title: msg.title,
      body: msg.body,
      data: msg.data ?? {},
      sound: "default",
      channelId: "default",
      priority: "high",
    }));
    const { data: tickets = [] } = await post<{ data: Ticket[] }>(SEND_URL, messages);
    tickets.forEach((t, i) => {
      if (t.status === "ok") receipts.push({ id: t.id, token: group[i] });
      else if (t.details?.error === "DeviceNotRegistered") removeToken(group[i]).catch(() => {});
      else console.warn("[push] ticket error:", t.details?.error ?? t.message);
    });
  }
  return receipts;
}

/** Worker side, ~15 min after sending: drop tokens of uninstalled apps, log credential problems */
export async function checkReceipts(items: { id: string; token: string }[]) {
  const tokenById = new Map(items.map((r) => [r.id, r.token]));
  for (const ids of chunk([...tokenById.keys()], 1000)) {
    const { data = {} } = await post<{ data: Record<string, Ticket> }>(RECEIPTS_URL, { ids });
    for (const [id, r] of Object.entries(data)) {
      if (r.status !== "error") continue;
      const err = r.details?.error;
      if (err === "DeviceNotRegistered") await removeToken(tokenById.get(id)!);
      else console.warn(`[push] receipt ${err ?? r.message}${err === "InvalidCredentials" || err === "MismatchSenderId" ? " — check FCM V1 / APNs credentials in EAS" : ""}`);
    }
  }
}
