import crypto from "node:crypto";
import { config } from "../config";
import { redis } from "../lib/db";

/**
 * Phone OTP for login.
 *  - twilio:  Twilio Verify generates, sends and checks the SMS code (production).
 *  - console: we generate the code and print it in the API log (local development only).
 * REVIEW_PHONE/REVIEW_OTP give App Store / Play reviewers a fixed demo login without an SMS.
 */
export class OtpError extends Error {}

/** Accepts "+91 90000 00001", "+1-650-555-1234" … returns E.164 or null */
export function normalizePhone(raw: string): string | null {
  const p = raw.replace(/[\s\-().]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}

const isReview = (phone: string) => !!config.REVIEW_PHONE && phone === normalizePhone(config.REVIEW_PHONE);

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function twilio(path: string, form: Record<string, string>) {
  const auth = Buffer.from(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`).toString("base64");
  const res = await fetch(`https://verify.twilio.com/v2/Services/${config.TWILIO_VERIFY_SERVICE_SID}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { status?: string; code?: number; message?: string };
  return { ok: res.ok, status: res.status, json };
}

export async function startOtp(phone: string) {
  if (isReview(phone)) return;
  if (config.OTP_PROVIDER === "twilio") {
    const r = await twilio("Verifications", { To: phone, Channel: "sms" });
    if (r.ok) return;
    // 60203 = max send attempts reached, 60200 = invalid number
    if (r.status === 429 || r.json.code === 60203) throw new OtpError("too_many_attempts");
    if (r.json.code === 60200 || r.json.code === 60205) throw new OtpError("invalid_phone");
    throw new Error(`Twilio Verify ${r.status}: ${r.json.message ?? ""}`);
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await redis.set(`otp:${phone}`, code, "EX", 600);
  console.log(`[otp] (console provider) code for ${phone}: ${code}`);
}

export async function checkOtp(phone: string, code: string): Promise<boolean> {
  if (!/^\d{4,8}$/.test(code)) return false;
  if (isReview(phone)) return safeEqual(code, config.REVIEW_OTP ?? "");
  if (config.OTP_PROVIDER === "twilio") {
    const r = await twilio("VerificationCheck", { To: phone, Code: code });
    if (r.status === 404) return false; // expired or already used
    if (!r.ok) throw new Error(`Twilio Verify check ${r.status}: ${r.json.message ?? ""}`);
    return r.json.status === "approved";
  }
  const expected = await redis.get(`otp:${phone}`);
  if (!expected || !safeEqual(code, expected)) return false;
  await redis.del(`otp:${phone}`);
  return true;
}
