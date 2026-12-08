import { Schema, model, Types, InferSchemaType } from "mongoose";

const { ObjectId } = Schema.Types;

// ---------- User ----------
const UserSchema = new Schema(
  {
    // Login: email + password (primary). Phone (SMS OTP) is optional, used when Twilio is configured.
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false }, // scrypt, see services/password.ts
    phone: { type: String, unique: true, sparse: true },
    firebaseUid: { type: String, unique: true, sparse: true },
    handle: { type: String, unique: true, required: true, lowercase: true, trim: true },
    displayName: { type: String, required: true },
    avatarUrl: String,
    bio: { type: String, maxlength: 160 },
    role: { type: String, enum: ["user", "admin", "moderator"], default: "user" },
    // Link to the tikdogs.com website account / wallet where points become TIKS
    websiteAccountId: String,
    walletAddress: String,
    // Set for accounts imported from mlm.tikdogs.com
    legacyMlmId: { type: String, index: true, sparse: true },
    counts: {
      followers: { type: Number, default: 0 },
      following: { type: Number, default: 0 },
      likes: { type: Number, default: 0 },
    },
    // Cached balance; PointsLedger is the source of truth
    pointsBalance: { type: Number, default: 0 },
    // 0..1, raised by the fraud model; high-risk users have earnings held
    riskScore: { type: Number, default: 0 },
    interests: [String], // breed/hashtag affinities for the feed
    blocked: [{ type: ObjectId, ref: "User" }], // users this user blocked (hidden from feeds)
    // Expo push tokens (one per installed device). Expo relays to FCM (Android) / APNs (iOS).
    pushTokens: {
      type: [{ token: { type: String, required: true }, platform: String, updatedAt: { type: Date, default: Date.now } }],
      default: [],
    },
    banned: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true }
);
UserSchema.index({ "pushTokens.token": 1 });
export const User = model("User", UserSchema);
export type UserDoc = InferSchemaType<typeof UserSchema> & { _id: Types.ObjectId };

// ---------- Dog ----------
const DogSchema = new Schema(
  {
    owner: { type: ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true },
    breed: String,
    birthDate: Date,
    gender: { type: String, enum: ["male", "female", "unknown"], default: "unknown" },
    avatarUrl: String,
    traits: [String],
    ai: {
      breedGuess: String,
      breedConfidence: Number,
      faceEmbedding: { type: [Number], select: false }, // dog face re-identification
    },
  },
  { timestamps: true }
);
export const Dog = model("Dog", DogSchema);

// ---------- Video ----------
const VideoSchema = new Schema(
  {
    author: { type: ObjectId, ref: "User", required: true, index: true },
    dogs: [{ type: ObjectId, ref: "Dog" }],
    caption: { type: String, maxlength: 2200, default: "" },
    hashtags: { type: [String], index: true },
    status: {
      type: String,
      enum: ["processing", "ready", "rejected", "failed"],
      default: "processing",
      index: true,
    },
    rejectReason: String,
    // Attribution for licensed content (e.g. CC BY demo clips), shown small under the caption
    credit: String,
    storage: {
      provider: { type: String, enum: ["local", "s3", "mux"], default: "local" },
      rawKey: String, // original upload
      hlsUrl: String, // playback URL (.m3u8)
      thumbnailUrl: String,
      muxAssetId: String,
    },
    durationSec: Number,
    width: Number,
    height: Number,
    stats: {
      views: { type: Number, default: 0 },
      likes: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
      shares: { type: Number, default: 0 },
      watchTimeSec: { type: Number, default: 0 },
    },
    ai: {
      isDog: Boolean,
      dogConfidence: Number,
      breeds: [String],
      labels: [String],
      moderation: {
        safe: Boolean,
        categories: [String],
      },
      suggestedCaption: String,
      suggestedHashtags: [String],
      dogThought: String,
      description: String, // one-line scene description, used for semantic search
      embedding: { type: [Number], select: false }, // for Atlas Vector Search recommendations
    },
    // Ranking score maintained by the feed job
    score: { type: Number, default: 0, index: true },
  },
  { timestamps: true }
);
VideoSchema.index({ status: 1, createdAt: -1 });
VideoSchema.index({ status: 1, score: -1 });
export const Video = model("Video", VideoSchema);
export type VideoDoc = InferSchemaType<typeof VideoSchema> & { _id: Types.ObjectId };

// ---------- Social ----------
const LikeSchema = new Schema(
  {
    user: { type: ObjectId, ref: "User", required: true },
    video: { type: ObjectId, ref: "Video", required: true },
  },
  { timestamps: true }
);
LikeSchema.index({ user: 1, video: 1 }, { unique: true });
export const Like = model("Like", LikeSchema);

const CommentSchema = new Schema(
  {
    video: { type: ObjectId, ref: "Video", required: true, index: true },
    user: { type: ObjectId, ref: "User", required: true },
    parent: { type: ObjectId, ref: "Comment" },
    text: { type: String, required: true, maxlength: 500 },
    status: { type: String, enum: ["visible", "hidden"], default: "visible" },
    likes: { type: Number, default: 0 },
  },
  { timestamps: true }
);
export const Comment = model("Comment", CommentSchema);

const FollowSchema = new Schema(
  {
    follower: { type: ObjectId, ref: "User", required: true },
    following: { type: ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);
FollowSchema.index({ follower: 1, following: 1 }, { unique: true });
export const Follow = model("Follow", FollowSchema);

// ---------- Rewards ----------
export const POINT_REASONS = [
  "like_received",
  "comment_received",
  "share_received",
  "video_published",
  "daily_streak",
  "redemption", // negative: points moved to the website as TIKS
  "adjustment", // admin
  "reversal", // fraud clawback
  "migration", // imported from mlm.tikdogs.com
] as const;

const PointsLedgerSchema = new Schema(
  {
    user: { type: ObjectId, ref: "User", required: true, index: true },
    delta: { type: Number, required: true },
    reason: { type: String, enum: POINT_REASONS, required: true },
    refType: String,
    refId: ObjectId,
    // Same event can never be paid twice (e.g. "like:<userId>:<videoId>")
    idempotencyKey: { type: String, required: true, unique: true },
    status: { type: String, enum: ["credited", "held", "reversed"], default: "credited" },
    note: String,
  },
  { timestamps: true }
);
PointsLedgerSchema.index({ user: 1, createdAt: -1 });
export const PointsLedger = model("PointsLedger", PointsLedgerSchema);

const RedemptionSchema = new Schema(
  {
    user: { type: ObjectId, ref: "User", required: true, index: true },
    points: { type: Number, required: true, min: 1 },
    websiteAccountId: String,
    walletAddress: String,
    status: { type: String, enum: ["pending", "completed", "rejected"], default: "pending" },
    websiteRef: String, // reference returned by tikdogs.com after crediting TIKS
  },
  { timestamps: true }
);
export const Redemption = model("Redemption", RedemptionSchema);

// ---------- Safety (Google Play UGC policy: report + block + moderation) ----------
const ReportSchema = new Schema(
  {
    reporter: { type: ObjectId, ref: "User", required: true },
    targetType: { type: String, enum: ["video", "comment", "user"], required: true },
    targetId: { type: ObjectId, required: true, index: true },
    reason: { type: String, enum: ["spam", "abuse", "animal_cruelty", "nudity", "violence", "not_a_dog", "other"], required: true },
    note: { type: String, maxlength: 500 },
    status: { type: String, enum: ["open", "actioned", "dismissed"], default: "open", index: true },
  },
  { timestamps: true }
);
ReportSchema.index({ reporter: 1, targetType: 1, targetId: 1 }, { unique: true });
export const Report = model("Report", ReportSchema);
