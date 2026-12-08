import "dotenv/config";
import { z } from "zod";

// Render: fall back to the service's own public URL until a custom domain sets PUBLIC_BASE_URL
if (!process.env.PUBLIC_BASE_URL?.trim() && process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_BASE_URL = process.env.RENDER_EXTERNAL_URL;
// Render private MongoDB service: build the URI from its host:port and generated password
if (!process.env.MONGO_URI?.trim() && process.env.MONGO_HOSTPORT && process.env.MONGO_PASSWORD) {
  const user = encodeURIComponent(process.env.MONGO_USER || "tikdogs");
  const pass = encodeURIComponent(process.env.MONGO_PASSWORD);
  process.env.MONGO_URI = `mongodb://${user}:${pass}@${process.env.MONGO_HOSTPORT}/${process.env.MONGO_DB || "tikdogs"}?authSource=admin`;
}

const bool = (def: "true" | "false") => z.enum(["true", "false"]).default(def).transform((v) => v === "true");
const optional = z.string().optional().transform((v) => v?.trim() || undefined);

const Env = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),
  MONGO_URI: z.string().default("mongodb://localhost:27017/tikdogs?directConnection=true"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  /** Namespace for every key when the Redis is shared with another app (e.g. "tikdogs"). Empty = no prefix. */
  REDIS_PREFIX: z.string().trim().regex(/^[a-z0-9_-]*$/i).default(""),
  JWT_SECRET: z.string().min(8),
  /** Phone login without OTP, for local demos only. Must be false in production. */
  ALLOW_DEV_LOGIN: bool("false"),
  STORAGE_DIR: z.string().default("./storage"),
  /** local = files on this server's disk. s3 = any S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2). */
  STORAGE_PROVIDER: z.enum(["local", "s3", "mux"]).default("local"),
  S3_ENDPOINT: optional,
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  /** Public base URL of the bucket, e.g. https://pub-xxxx.r2.dev or https://media.tikdogs.com */
  S3_PUBLIC_URL: optional,
  /** Run the video + push workers inside the API process (one-service hosts like Render). */
  RUN_WORKER: bool("false"),
  POINTS_DAILY_EARN_CAP: z.coerce.number().default(500),
  WEBSITE_REDEEM_SECRET: z.string().min(8),

  // ---- Email for password reset (any SMTP, e.g. Gmail App Password). Optional: without it "Forgot password" is hidden. ----
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  MAIL_FROM: optional,

  // ---- Optional phone OTP login (paid SMS) ----
  /** off = phone login hidden (email + password only). twilio = real SMS via Twilio Verify. console = code in the API log (dev). */
  OTP_PROVIDER: z.enum(["off", "twilio", "console"]).default("off"),
  TWILIO_ACCOUNT_SID: optional,
  TWILIO_AUTH_TOKEN: optional,
  TWILIO_VERIFY_SERVICE_SID: optional,
  /** App Store / Play reviewers: this number always accepts REVIEW_OTP and no SMS is sent. Leave empty to disable. */
  REVIEW_PHONE: optional,
  REVIEW_OTP: optional,

  // ---- Push notifications (Expo Push Service → FCM V1 / APNs) ----
  /** Only needed if "Enhanced push security" is enabled for the project on expo.dev */
  EXPO_ACCESS_TOKEN: optional,

  // ---- AI: NVIDIA NIM (OpenAI-compatible). AI features switch off gracefully when the key is missing. ----
  NVIDIA_API_KEY: optional,
  NVIDIA_BASE_URL: z.string().url().default("https://integrate.api.nvidia.com/v1"),
  NVIDIA_VISION_MODEL: z.string().default("nvidia/nemotron-3.5-super-vl-120b-a12b"),
  NVIDIA_TEXT_MODEL: z.string().default("nvidia/nemotron-3.5-lightning-30b-a3b"),
  NVIDIA_EMBED_MODEL: z.string().default("nvidia/nemotron-3.5-embed-1b"),
});

export const config = Env.parse(process.env);

// Refuse to start a production server with unsafe settings
if (config.NODE_ENV === "production") {
  const problems: string[] = [];
  if (config.ALLOW_DEV_LOGIN) problems.push("ALLOW_DEV_LOGIN must be false (anyone could log in as any phone number)");
  if (config.OTP_PROVIDER === "console") problems.push("OTP_PROVIDER must be 'off' or 'twilio' (console only logs the code)");
  if (config.OTP_PROVIDER === "twilio" && !(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_VERIFY_SERVICE_SID))
    problems.push("TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID are required");
  if (!process.env.MONGO_URI?.trim()) problems.push("MONGO_URI (or MONGO_HOSTPORT + MONGO_PASSWORD) is required");
  if (!config.PUBLIC_BASE_URL.startsWith("https://")) problems.push("PUBLIC_BASE_URL must be https://");
  if (config.JWT_SECRET.length < 32) problems.push("JWT_SECRET must be at least 32 characters");
  if (config.OTP_PROVIDER !== "off" && config.REVIEW_PHONE && !(config.REVIEW_OTP && /^\d{6}$/.test(config.REVIEW_OTP)))
    problems.push("REVIEW_OTP must be a 6-digit code when REVIEW_PHONE is set");
  if (config.STORAGE_PROVIDER === "s3" && !(config.S3_BUCKET && config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY && config.S3_PUBLIC_URL))
    problems.push("S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and S3_PUBLIC_URL are required when STORAGE_PROVIDER=s3");
  if (config.S3_PUBLIC_URL && !config.S3_PUBLIC_URL.startsWith("https://")) problems.push("S3_PUBLIC_URL must be https://");
  if (problems.length) throw new Error(`Unsafe production config:\n - ${problems.join("\n - ")}`);
}
