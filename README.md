# TikDogs

Dog-only short-video app (TikTok/Reels-style) with AI features and Paw Points rewards
that convert to TIKS on tikdogs.com.

```
apps/
  mobile/   React Native + Expo SDK 58 (TypeScript, Expo Router, expo-video, Reanimated 4)
  api/      Node.js + Express + MongoDB + Redis + BullMQ (video pipeline, feed, rewards)
storage/    Uploaded videos, HLS output, thumbnails (local storage provider)
docker-compose.yml   MongoDB Atlas Local + Redis for development
```

## Run locally

### 1. Databases
Start Docker Desktop, then:
```bash
docker compose up -d
```
Low on C: disk? Use a free MongoDB Atlas M0 cluster instead, put its URI in `apps/api/.env`
as `MONGO_URI`, and run only Redis: `docker compose up -d redis`.

### 2. API + worker
```bash
cd apps/api
cp .env.example .env      # set PUBLIC_BASE_URL to http://<your-PC-LAN-IP>:4000
npm install
npm run dev               # terminal 1: API on :4000
npm run worker            # terminal 2: video pipeline (ffmpeg → HLS, AI checks, points)
```

### 3. Mobile app
```bash
cd apps/mobile
cp .env.example .env      # EXPO_PUBLIC_API_URL=http://<your-PC-LAN-IP>:4000
npx expo start
```
Scan the QR code with **Expo Go** on an Android phone on the same Wi-Fi.
Login: **Sign up** with any email + password (password-reset codes are printed in the API log when SMTP isn't set),
or tap "Quick demo login" (seeded viewer account, dev server only).
Push notifications need a development build (not Expo Go): `npx eas-cli@latest build --profile development -p android`.
When native-only libraries arrive (vision-camera, AR filters) switch to a dev build:
`npx eas-cli@latest build --profile development --platform android`.

Find your LAN IP with `ipconfig` (IPv4 Address of the Wi-Fi adapter).

## Demo data

```bash
cd apps/api
npx tsx scripts/seed-demo.ts <clipsDir> <list.json>   # add --reset to rebuild
```
18 free-license dog clips (Mixkit) become vertical 9:16 videos through the real pipeline, with 7 creator
accounts, likes, comments, follows and points. In the app, "Quick demo login" opens the viewer account
(**9000000000**). Creator accounts **9000000001–9000000007** (e.g. @corgi_kingdom) work through
`POST /auth/dev-login {"phone":"9000000001"}` (dev server only).

## AI (NVIDIA NIM)

Put your key in `apps/api/.env` as `NVIDIA_API_KEY=...` (from build.nvidia.com) and restart API + worker.
Without a key everything still works; AI features answer "setting up".

| Feature | Model (env var) |
|---|---|
| Dog-only check, breed, moderation, caption, hashtags, dog thought, scene description, breed scanner | `nvidia/nemotron-3.5-super-vl-120b-a12b` (`NVIDIA_VISION_MODEL`) |
| Ask-AI semantic search, similar videos | `nvidia/nemotron-3.5-embed-1b` (`NVIDIA_EMBED_MODEL`, 2048-d) + Atlas Vector Search, or in-app cosine similarity on plain MongoDB |
| PawPal chat, comment moderation, translate | `nvidia/nemotron-3.5-lightning-30b-a3b` (`NVIDIA_TEXT_MODEL`) |

## Builds & store release

Everything for Play Store / App Store (EAS setup, Firebase push, APNs, server, console checklists) is in
**[DEPLOYMENT.md](DEPLOYMENT.md)**.

| Item | Status |
|---|---|
| Package / bundle id `com.tikdogs.app`, versions auto-increment on EAS | ✅ |
| Email + password login, forgot-password email (SMTP, free with Gmail), dev login blocked in production | ✅ |
| Optional phone + SMS login (Twilio Verify), off by default | ✅ code · ⏸ when the client buys Twilio |
| Push notifications (Expo → FCM V1 / APNs): likes, comments, followers, upload status, rewards | ✅ code · ❌ Firebase + EAS credentials |
| Report video, block user, AI moderation, Terms with zero tolerance (Apple 1.2 / Play UGC) | ✅ |
| In-app account deletion + web deletion page `/legal/delete-account` | ✅ |
| Privacy policy, Terms of Use (EULA) pages | ⚠️ draft, needs the client legal review |
| iOS privacy manifest, encryption declaration, permission texts, iPhone-only | ✅ |
| HTTPS production API: Render Blueprint (`render.yaml`: API + MongoDB, shared Redis with a `tikdogs:` prefix, videos on a Render disk) or Docker + Caddy (`deploy/`); cleartext off in production | ✅ code · ❌ server + domain |
| Brand: icon, splash, feature graphic, screenshots | ❌ waiting for client brand kit |
| Rewards/crypto wording reviewed against store policies | ❌ client legal |

Local Android build without EAS: `cd apps/mobile && npx expo prebuild -p android`, then `cd android && gradlew assembleRelease`
(Windows needs long paths enabled).

## How the pieces fit

- **Upload**: app → `POST /videos` (multipart) → raw file in `storage/raw` → BullMQ job →
  worker extracts keyframes → AI (dog check, moderation, breed, captions) → ffmpeg HLS 720p →
  `status: ready` → creator gets `video_published` points.
- **Feed**: `GET /feed/for-you` ranked by time-decayed engagement score; `GET /feed/following`.
- **Rewards**: `PointsLedger` is the source of truth. Every event has an idempotency key
  (like/comment/share pay once per user per video, no self-engagement), a daily earn cap,
  and high-risk users' points are held for review.
- **Website (tikdogs.com)**: server-to-server API under `/website/*` with header
  `x-website-secret`: link accounts, pull pending redemptions, mark complete/reject (refunds).
- **Storage**: `STORAGE_PROVIDER=local` (server disk, also on Render with a Render disk) or `s3` (Cloudflare R2 / B2 / S3); Mux plugs into the same interface later.
- **Worker**: separate process (`npm run worker`), or inside the API with `RUN_WORKER=true` (Render).

## Status

Done: backend core, video pipeline, feed, likes/comments/follows/shares, points ledger, redemption API,
AI (NVIDIA: dog check, moderation, breeds, captions, PawPal, semantic search), email/password login (+ optional SMS OTP), push notifications,
animated mobile app (feed, create/upload, rewards, profile, discover, breed scanner, PawPal), store compliance.

Next: client brand kit, admin/moderation panel (Next.js), dog profiles, account linking with tikdogs.com,
mlm.tikdogs.com user migration, Mux storage provider, personalized feed.
