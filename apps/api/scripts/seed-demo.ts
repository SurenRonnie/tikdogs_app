/**
 * Demo data for client presentations.
 *   npx tsx scripts/seed-demo.ts <clipsDir> <list.json> [--reset]
 *
 * - Creates demo dog accounts (log in with phone 9000000001..7, or 9000000000 for the "viewer" demo account)
 * - Converts each clip to vertical 9:16 (blurred background fill, max 18s) and runs the REAL upload pipeline
 * - Adds likes / comments / follows / views through the same points rules the app uses
 * - Credits every clip's source + license (Mixkit free stock clips)
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { connectMongo, keyPrefix, redis } from "../src/lib/db";
import { User, Video, Like, Comment, Follow, PointsLedger, Dog } from "../src/models";
import { storageDirs, runFfmpeg } from "../src/storage";
import { runVideoPipeline } from "../src/services/pipeline";
import { awardPoints, POINT_RULES } from "../src/services/points";
import { computeScore } from "../src/services/ranking";

const [clipsDir, listFile] = process.argv.slice(2);
const RESET = process.argv.includes("--reset");
if (!clipsDir || !listFile) {
  console.error("usage: tsx scripts/seed-demo.ts <clipsDir> <list.json> [--reset]");
  process.exit(1);
}

interface Clip { title: string; descUrl: string; license: string; artist: string }
const clips: Clip[] = JSON.parse(fs.readFileSync(listFile, "utf8"));

const USERS = [
  { phone: "9000000001", handle: "corgi_kingdom", name: "Corgi Kingdom", dog: "Biscuit", breed: "Pembroke Welsh Corgi" },
  { phone: "9000000002", handle: "pablo_the_pug", name: "Pablo", dog: "Pablo", breed: "Pug" },
  { phone: "9000000003", handle: "frisbee_flash", name: "Flash", dog: "Flash", breed: "Border Collie" },
  { phone: "9000000004", handle: "dash_dachshund", name: "Dash", dog: "Dash", breed: "Dachshund" },
  { phone: "9000000005", handle: "puppy_squad", name: "Puppy Squad", dog: "The Squad", breed: "Mixed breed" },
  { phone: "9000000006", handle: "bruno_bully", name: "Bruno", dog: "Bruno", breed: "American Pit Bull Terrier" },
  { phone: "9000000007", handle: "river_rocky", name: "Rocky", dog: "Rocky", breed: "Labrador Retriever" },
];
const VIEWER = { phone: "9000000000", handle: "tikdogs_demo", name: "TikDogs Demo" };

/** Clip index → owner, caption, fallback breed/labels/dog-thought (used when AI is off) */
const PLAN: Record<number, { user: number; caption: string; breed?: string; labels: string[]; thought: string }> = {
  0: { user: 2, caption: "Frisbee? More like FLY-sbee ✈️ #frisbee #dogtricks", labels: ["frisbee", "jump", "park"], thought: "I was born for this moment" },
  1: { user: 2, caption: "Ball is life 🎾 #bordercollie #ballislife", labels: ["ball", "playing"], thought: "Throw it again. And again. And again." },
  2: { user: 2, caption: "Parkour pup 🪵 #parkour #jump", labels: ["jump", "log", "outdoors"], thought: "Gravity is just a suggestion" },
  3: { user: 0, caption: "Tiny legs, MAXIMUM speed 🎾 #corgi #zoomies", labels: ["tennis ball", "running", "park"], thought: "These legs are built for speed" },
  4: { user: 0, caption: "Blep. That is all. 👅 #corgi #blep", labels: ["sitting", "grass", "tongue"], thought: "Blep is my love language" },
  5: { user: 0, caption: "Puppy vs toy: round 1 🥊 #corgipuppy #playtime", labels: ["puppy", "toy", "playing"], thought: "I WILL defeat this toy" },
  6: { user: 1, caption: "Pug zoomies activated 🚀 #pug #zoomies", labels: ["running", "park", "happy"], thought: "Can't stop, won't stop!" },
  7: { user: 1, caption: "Professional belly-rub receiver 😌 #pug #chonk", labels: ["petting", "relaxing"], thought: "Yes, right there. Perfect." },
  8: { user: 3, caption: "When my human says my name 🏃💨 #dachshund #sausagedog", labels: ["running", "park", "owner"], thought: "COMING! I'm COMING!" },
  9: { user: 3, caption: "First snow ❄️ in slow-mo #snowdog #slowmo", labels: ["snow", "running", "slow motion"], thought: "The ground is COLD fluff!" },
  10: { user: 4, caption: "Double trouble 🐶🐶 #puppies #siblings", labels: ["puppies", "siblings", "cute"], thought: "He started it" },
  11: { user: 4, caption: "Dinner time is the best time 🍽️ #puppies #hungry", labels: ["eating", "puppies", "food"], thought: "Is there more? There's always more." },
  12: { user: 4, caption: "Salad day 🥗 #puppy #grass", labels: ["puppy", "grass", "park"], thought: "Vegan for the day" },
  13: { user: 5, caption: "Teddy never stood a chance 🧸 #pitbull #softie", labels: ["teddy", "playing", "toy"], thought: "We are best friends. I promise." },
  14: { user: 5, caption: "Smile for the camera 😁 #happydog #smile", labels: ["smiling", "portrait"], thought: "Say cheese… or bacon" },
  15: { user: 6, caption: "Catch of the day 🎾🌊 #fetch #riverdog", labels: ["fetch", "river", "ball"], thought: "Water? Ball? Best. Day. Ever." },
  16: { user: 6, caption: "Meadow sprint 🌼 #running #freedom", labels: ["running", "meadow", "outdoors"], thought: "FREEDOM!!!" },
  17: { user: 6, caption: "Gimme paw 🐾 trained in 2 days! #dogtraining #goodboy", labels: ["paw", "training", "trick"], thought: "Now give me the treat" },
};

const COMMENTS = [
  "So cute 😍", "Good boy!!", "This made my day 🐶", "The ears!!! 💛", "I need this dog in my life",
  "Hahaha 😂", "Best video today", "What breed is this?", "Protect at all costs 🥹", "Zoomies king 👑",
  "My dog does the same thing!", "10/10 would pet", "Pawsome 🐾", "Who's a good dog? YOU are",
];

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

/** Landscape clip → 720x1280 vertical with blurred, zoomed copy as background (TikTok style), max 18s */
async function toVertical(input: string, output: string) {
  await runFfmpeg([
    "-y", "-i", input, "-t", "18",
    "-filter_complex",
    "[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=24:4,eq=brightness=-0.08[bg];" +
      "[0:v]scale=720:1280:force_original_aspect_ratio=decrease[fg];" +
      "[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]",
    "-map", "[v]", "-map", "0:a?",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
    "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    output,
  ]);
}

async function main() {
  await connectMongo();
  const phones = [VIEWER.phone, ...USERS.map((u) => u.phone)];

  if (RESET) {
    const old = await User.find({ phone: { $in: phones } }, { _id: 1 }).lean();
    const ids = old.map((u) => u._id);
    const vids = await Video.find({ author: { $in: ids } }, { _id: 1 }).lean();
    for (const v of vids) fs.rmSync(path.join(storageDirs.hls, String(v._id)), { recursive: true, force: true });
    await Promise.all([
      Video.deleteMany({ author: { $in: ids } }),
      Like.deleteMany({ $or: [{ user: { $in: ids } }, { video: { $in: vids.map((v) => v._id) } }] }),
      Comment.deleteMany({ $or: [{ user: { $in: ids } }, { video: { $in: vids.map((v) => v._id) } }] }),
      Follow.deleteMany({ $or: [{ follower: { $in: ids } }, { following: { $in: ids } }] }),
      PointsLedger.deleteMany({ user: { $in: ids } }),
      Dog.deleteMany({ owner: { $in: ids } }),
      User.deleteMany({ _id: { $in: ids } }),
    ]);
    // KEYS returns full names; strip the prefix because the client adds it again on DEL
    const keys = (await redis.keys("points:earned:*")).map((k) => k.slice(keyPrefix.length));
    if (keys.length) await redis.del(...keys);
    console.log(`reset: removed ${ids.length} demo users, ${vids.length} videos`);
  }

  // ---- users + dogs ----
  const users = [];
  for (const u of USERS) {
    const user =
      (await User.findOne({ phone: u.phone })) ??
      (await User.create({ phone: u.phone, handle: u.handle, displayName: u.name, bio: `${u.dog} 🐾 ${u.breed}` }));
    if (!(await Dog.exists({ owner: user._id })))
      await Dog.create({ owner: user._id, name: u.dog, breed: u.breed, traits: ["playful", "loyal"] });
    users.push(user);
  }
  const viewer =
    (await User.findOne({ phone: VIEWER.phone })) ??
    (await User.create({ phone: VIEWER.phone, handle: VIEWER.handle, displayName: VIEWER.name, bio: "Demo account 🐶" }));

  // ---- videos through the real pipeline ----
  const tmp = path.join(storageDirs.raw, "seed_tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const videos = [];
  for (const [idxStr, p] of Object.entries(PLAN)) {
    const idx = Number(idxStr);
    const prefix = `${String(idx).padStart(2, "0")}.`;
    const found = fs.readdirSync(clipsDir).find((f) => f.startsWith(prefix));
    const src = found ? path.join(clipsDir, found) : "";
    if (!fs.existsSync(src) || fs.statSync(src).size < 50_000) {
      console.warn(`skip clip ${idx}: not downloaded`);
      continue;
    }
    const meta = clips[idx];
    const author = users[p.user];
    if (await Video.exists({ author: author._id, caption: p.caption })) {
      console.log(`exists: ${p.caption}`);
      continue;
    }
    const vertical = path.join(storageDirs.raw, `seed_${idx}_${Date.now()}.mp4`);
    process.stdout.write(`[${idx}] ${meta.title.replace(/^File:/, "")} → vertical… `);
    await toVertical(src, vertical);

    const video = await Video.create({
      author: author._id,
      caption: p.caption,
      hashtags: [],
      credit: `🎥 ${meta.artist} · ${meta.license}`,
      "storage.provider": "local",
      "storage.rawKey": path.basename(vertical),
      ai: { breeds: [p.breed ?? USERS[p.user].breed], labels: p.labels, dogThought: p.thought },
    });
    process.stdout.write("pipeline… ");
    const done = await runVideoPipeline(String(video._id), vertical);
    console.log(done?.status, done?.ai?.isDog === null ? "(AI off)" : `AI: ${done?.ai?.breeds?.join(", ")}`);
    if (done?.status === "ready") videos.push(done);
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  // Avatars: each demo user's first video thumbnail
  for (const u of users) {
    const first = await Video.findOne({ author: u._id, status: "ready" }).sort({ createdAt: 1 }).lean();
    if (first?.storage?.thumbnailUrl) {
      const avatar = path.join(storageDirs.images, `avatar_${u.handle}.jpg`);
      await runFfmpeg(["-y", "-i", path.join(storageDirs.thumbs, `${first._id}.jpg`), "-vf", "crop='min(iw,ih)':'min(iw,ih)',scale=256:256", avatar]);
      await User.updateOne({ _id: u._id }, { avatarUrl: `/media/images/avatar_${u.handle}.jpg` });
    }
  }

  // ---- social graph + engagement (same points rules as the app) ----
  const everyone = [...users, viewer];
  for (const a of everyone) {
    for (const b of shuffle(users).slice(0, 4)) {
      if (String(a._id) === String(b._id)) continue;
      try {
        await Follow.create({ follower: a._id, following: b._id });
      } catch {}
    }
  }
  for (const u of everyone) {
    await User.updateOne(
      { _id: u._id },
      { "counts.followers": await Follow.countDocuments({ following: u._id }), "counts.following": await Follow.countDocuments({ follower: u._id }) }
    );
  }

  const all = await Video.find({ author: { $in: users.map((u) => u._id) }, status: "ready" });
  for (const v of all) {
    for (const liker of shuffle(everyone).slice(0, 3 + Math.floor(Math.random() * 5))) {
      if (String(liker._id) === String(v.author)) continue;
      try {
        await Like.create({ user: liker._id, video: v._id });
        await awardPoints({ userId: v.author, reason: "like_received", delta: POINT_RULES.like_received, idempotencyKey: `like:${liker._id}:${v._id}`, refType: "Video", refId: v._id });
      } catch {}
    }
    for (const c of shuffle(users).slice(0, 1 + Math.floor(Math.random() * 3))) {
      if (String(c._id) === String(v.author)) continue;
      await Comment.create({ video: v._id, user: c._id, text: pick(COMMENTS) });
      await awardPoints({ userId: v.author, reason: "comment_received", delta: POINT_RULES.comment_received, idempotencyKey: `comment:${c._id}:${v._id}`, refType: "Video", refId: v._id });
    }
    // Real likes/comments are small; add display-only "organic" reach so the demo feels alive
    const likes = (await Like.countDocuments({ video: v._id })) + Math.floor(Math.random() * 900) + 40;
    const comments = await Comment.countDocuments({ video: v._id });
    const stats = { views: likes * (6 + Math.floor(Math.random() * 10)), likes, comments, shares: Math.floor(likes / 12), watchTimeSec: 0 };
    const createdAt = new Date(Date.now() - Math.random() * 72 * 36e5); // spread over the last 3 days
    // Raw collection update: Mongoose treats createdAt as immutable
    await Video.collection.updateOne({ _id: v._id }, { $set: { stats, createdAt, score: computeScore({ stats, createdAt }) } });
  }
  for (const u of users) {
    const agg = await Video.aggregate([{ $match: { author: u._id } }, { $group: { _id: null, likes: { $sum: "$stats.likes" } } }]);
    await User.updateOne({ _id: u._id }, { "counts.likes": agg[0]?.likes ?? 0 });
  }

  console.log(`\nDone: ${all.length} demo videos, ${users.length} creators.`);
  console.log(`Log in as viewer: phone ${VIEWER.phone} · creators: ${USERS.map((u) => `${u.phone} (@${u.handle})`).join(", ")}`);
  await mongoose.disconnect();
  redis.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
