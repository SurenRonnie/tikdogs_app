import "dotenv/config";
import { z } from "zod";

const bool = (def: "true" | "false") => z.enum(["true", "false"]).default(def).transform((v) => v === "true");
const optional = z.string().optional().transform((v) => v?.trim() || undefined);

const Env = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),
  MONGO_URI: z.string().default("mongodb://localhost:27017/tikdogs?directConnection=true"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRET: z.string().min(8),
  /** Phone login without OTP, for local demos only. Must be false in production. */
  ALLOW_DEV_LOGIN: bool("false"),
  STORAGE_DIR: z.string().default("./storage"),
  STORAGE_PROVIDER: z.enum(["local", "mux"]).default("local"),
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
  if (!config.PUBLIC_BASE_URL.startsWith("https://")) problems.push("PUBLIC_BASE_URL must be https://");
  if (config.JWT_SECRET.length < 32) problems.push("JWT_SECRET must be at least 32 characters");
  if (config.OTP_PROVIDER !== "off" && config.REVIEW_PHONE && !(config.REVIEW_OTP && /^\d{6}$/.test(config.REVIEW_OTP)))
    problems.push("REVIEW_OTP must be a 6-digit code when REVIEW_PHONE is set");
  if (problems.length) throw new Error(`Unsafe production config:\n - ${problems.join("\n - ")}`);
}
