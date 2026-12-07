# Deploying TikDogs: Play Store, App Store, push notifications

This guide is for the team members who own the store consoles, Firebase, Expo and the server.
Everything in the code is ready. The steps below are account setup and secrets, which must never be committed.

## 0. What each person needs to have

| Who | Account / item | Used for |
|---|---|---|
| Mobile lead | **Expo account** (expo.dev, free) with an organization for TikDogs | EAS Build, EAS Submit, push credentials |
| Android owner | **Google Play Console** developer account | Play Store listing, releases |
| Android owner | **Firebase project** (console.firebase.google.com) | FCM V1 push for Android |
| iOS owner | **Apple Developer Program** membership (paid) + **App Store Connect** access | App Store, APNs push key |
| Backend owner | Linux server with Docker, the domain **api.tikdogs.com** | HTTPS API (the stores require it) |
| Backend owner | An email account for sending mail, e.g. a Gmail with an **App Password** (free) | Password-reset codes |
| (optional, later) | **Twilio** Verify | Phone + SMS login. Off by default (`OTP_PROVIDER=off`) |
| Client | Logo, colours, fonts, store screenshots, legal-reviewed Terms & Privacy | Store listing (current icons are placeholders) |

---

## 1. Backend server (do this first: the production app only talks to `https://api.tikdogs.com`)

1. Point a DNS **A record** for `api.tikdogs.com` to the server. Open ports 80 and 443.
2. On the server:
   ```bash
   git clone https://github.com/SurenRonnie/tikdogs_app.git && cd tikdogs_app
   cp deploy/.env.prod.example deploy/.env.prod   # fill in every value (see comments in the file)
   docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build
   curl https://api.tikdogs.com/health            # → {"ok":true}
   ```
   Caddy issues the HTTPS certificate automatically.
3. The server **refuses to start** with unsafe production settings (dev login on, console OTP, Twilio switched on without keys, non-HTTPS URL, short JWT secret). It names the problem in the log: `docker compose ... logs api`.
4. MongoDB: MongoDB Atlas is recommended (backups, Vector Search for AI search). Put its URI in `MONGO_URI` and delete the `mongo` service from the compose file.

### Login: email + password
Users sign up with name, email and password. Passwords are stored as scrypt hashes, and login is rate-limited.

**Password-reset email** (free with Gmail):
1. Use a Google account for TikDogs, e.g. `tikdogs.app@gmail.com`. Turn on 2-Step Verification, then open **myaccount.google.com/apppasswords** and create an App Password for "TikDogs".
2. In `deploy/.env.prod`: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=<that gmail>`, `SMTP_PASS=<16-char app password>`, `MAIL_FROM="TikDogs <that gmail>"`. Gmail only sends from its own address. To send from `@tikdogs.com`, use Brevo, Resend or Zoho SMTP instead.
3. Without SMTP settings, production hides "Forgot password". Everything else still works.

**Reviewer account**: once the server is live, open the app → **Sign up** and create `review@tikdogs.com` with a strong password. Upload one dog video so the account isn't empty. Give that email and password to Apple and Google (sections 5 and 6).

**Phone + SMS login (optional, paid)**: set `OTP_PROVIDER=twilio` and the `TWILIO_*` keys (Twilio Console → Verify → Services → Create). The app then shows "Use phone number". `REVIEW_PHONE`/`REVIEW_OTP` give reviewers a fixed number and code that sends no SMS.

---

## 2. Expo / EAS project (one time)

```bash
cd apps/mobile
npm ci
npx eas-cli@latest login
npx eas-cli@latest init        # creates the EAS project
```
`eas init` prints a project id. The app uses a dynamic config (`app.config.ts`), so EAS may ask you to add it yourself.
Add it to `apps/mobile/app.json`, inside `"expo"`:
```json
"owner": "<your-expo-org>",
"extra": { "eas": { "projectId": "<project-id-from-eas-init>" } }
```
Commit that change. The project id is not a secret.

Push tokens need this id. A production build **fails on purpose** if it is missing.

---

## 3. Push notifications

The flow: the app gets an **Expo push token** → it is saved on the user (`POST /auth/push-tokens`) → the API worker sends through the **Expo Push Service**, which delivers via **FCM V1** (Android) and **APNs** (iOS).
The app sends notifications for: new like (max 1 per video per 10 min), comment, new follower, video live / rejected, and points converted to TIKS.
Tapping one opens the right screen.

> Remote push does **not** work in Expo Go. Test it with a development, preview or production build.

### Android: Firebase / FCM V1
1. Firebase Console → create project **TikDogs** → **Add app → Android**, package name **`com.tikdogs.app`** → download **`google-services.json`**.
2. Upload it to EAS as a **file** environment variable (do not commit it):
   expo.dev → project → **Environment variables** → Add → Name **`GOOGLE_SERVICES_JSON`**, type **File**, upload the file, visibility **Secret**, environments **production, preview, development**.
   For local builds, put the file at `apps/mobile/google-services.json` (it is git-ignored).
3. FCM V1 server key: Firebase Console → ⚙ Project settings → **Service accounts** → **Generate new private key**. Then:
   ```bash
   npx eas-cli@latest credentials
   # Android → production → Google Service Account
   #   → Manage your Google Service Account Key for Push Notifications (FCM V1)
   #   → Set up a Google Service Account Key for Push Notifications (FCM V1) → upload the JSON
   ```
   Delete the downloaded key file afterwards (never commit it).
4. If the Firebase API key is restricted, allow **Firebase Cloud Messaging API** and **Firebase Installations API**.

### iOS: APNs
No Firebase is needed for iOS push. On the first iOS build EAS asks **"Set up Push Notifications for your project?"**. Answer **Yes** and let it **generate a new APNs key**. To manage it later: `npx eas-cli@latest credentials` → iOS → Push Notifications.

### Optional hardening
Turn on **Enhanced push security** for the project on expo.dev, create an access token, and set `EXPO_ACCESS_TOKEN` in `deploy/.env.prod`.

### Test push
1. Build: `npx eas-cli@latest build -p android --profile preview` (installable APK). Install it and log in.
2. Allow notifications when asked.
3. From another account, like one of that user's videos. A "❤️ New like" notification arrives within seconds.
4. If nothing arrives, check `docker compose ... logs worker`. `InvalidCredentials` or `MismatchSenderId` means the FCM key or APNs key in EAS is wrong.

---

## 4. Build and submit

```bash
cd apps/mobile
# Internal test builds (APK for Android, ad-hoc for registered iPhones)
npx eas-cli@latest build -p android --profile preview
npx eas-cli@latest build -p ios --profile preview

# Store builds (AAB + App Store IPA). Version numbers auto-increment on EAS.
npx eas-cli@latest build -p all --profile production

# Upload to the stores
npx eas-cli@latest submit -p android --profile production   # → Play "internal" track, as a draft
npx eas-cli@latest submit -p ios --profile production       # → TestFlight / App Store Connect
```
- **Google Play's first upload must be manual**: download the `.aab` from the EAS build page and upload it in Play Console once. After that, `eas submit` needs a Google service account key with Play Console access. EAS asks for it, or set it under `submit.production.android.serviceAccountKeyPath` in `eas.json` (keep the file out of git).
- **iOS**: `eas submit` asks for your Apple ID and creates the App Store Connect app if needed (bundle id **`com.tikdogs.app`**).
- `eas.json` profiles: `development` (dev client), `preview` (internal testing; talks to the LAN API `http://192.168.0.32:4000`, so edit it for your network), `production` (store; `https://api.tikdogs.com`, HTTP blocked).

---

## 5. Google Play Console checklist

| Item | Where / value |
|---|---|
| App name, short and full description, icon 512×512, feature graphic 1024×500, phone screenshots | Store listing (needs the client brand kit) |
| Privacy policy URL | `https://api.tikdogs.com/legal/privacy` |
| Account deletion URL (Data safety → Data deletion) | `https://api.tikdogs.com/legal/delete-account` (in-app: Profile → ⚙ → Delete account) |
| **App access**: login instructions for reviewers | "Log in tab → email `review@tikdogs.com`, password `<the reviewer password>`" |
| **Data safety** | Collected: email address, name, (phone number only if SMS login is enabled), photos/videos (user content), app interactions, device IDs (push token). Shared with service providers: AI processing (NVIDIA), email delivery (SMTP provider), push (Expo/Google), SMS (Twilio, only if enabled). Encrypted in transit: yes. Users can request deletion: yes. |
| Content rating questionnaire | User-generated content: **yes**; users can interact: **yes** |
| Target audience | 13+ |
| **User-generated content** policy | In-app reporting (⋯ on a video → Report), blocking (⋯ → Block), AI moderation of uploads and comments, Terms with zero tolerance |
| Ads | No ads |
| Rewards / crypto | Paw Points have no cash value in the app; redemption happens on tikdogs.com. The client's legal team must confirm this against Play's *Blockchain-based content* and *Real-money gambling, games and contests* policies before release. |

## 6. App Store Connect checklist

| Item | Where / value |
|---|---|
| Privacy Policy URL | `https://api.tikdogs.com/legal/privacy` |
| **License Agreement (EULA)** | Use a custom EULA: `https://api.tikdogs.com/legal/terms` (guideline 1.2 requires terms with zero tolerance for objectionable content; users accept them on the login screen) |
| **App Review Information → Sign-in required** | Username: `review@tikdogs.com`, Password: the reviewer password. Notes: "Log in tab → email + password." |
| Review notes, UGC | "Users can report videos and block users from the ⋯ menu on any video. Uploads and comments are moderated by AI; reports are reviewed within 24 hours. Account deletion: Profile → ⚙ → Delete account." |
| **App Privacy** (nutrition labels) | Contact info: email address (and phone number only if SMS login is enabled). User content: photos/videos. Identifiers: user ID, device ID (push). Usage data: product interaction. Linked to the user, not used for tracking. |
| Age rating | Answer "User-generated content: yes" (results in 12+ or higher) |
| Encryption | Already declared in the app (`ITSAppUsesNonExemptEncryption = false`, standard HTTPS only) |
| Screenshots | 6.9" iPhone (required). iPad is not needed: the app is iPhone-only (`supportsTablet: false`). |
| Rewards | Same legal check as Play (section 5). Apple reviews crypto-related features under guideline 3.1.5. |

---

## 7. Before you press "Submit for review"

- [ ] Server live on `https://api.tikdogs.com`, `/health` OK, `ALLOW_DEV_LOGIN=false`, SMTP set (password reset works)
- [ ] Reviewer account (email + password) created in the live app **and** entered in both consoles
- [ ] EAS project id in `app.json`; `GOOGLE_SERVICES_JSON` file variable uploaded; FCM V1 key uploaded; APNs key created
- [ ] Push tested on a real Android phone and iPhone with a preview build
- [ ] **Brand assets replaced** (the current icons are Expo template placeholders):
      `apps/mobile/assets/images/icon.png` (1024×1024), `android-icon-*.png` (adaptive icon), `splash-icon.png`,
      `assets/expo.icon` (iOS icon), `notification-icon.png` (96×96 white on transparent)
- [ ] Brand colours updated in `apps/mobile/src/constants/theme.ts`
- [ ] Terms and Privacy pages reviewed by the client's lawyer (`apps/api/src/routes/legal.ts`)
- [ ] Someone checks reports daily (Apple expects action on reports within 24 hours). Until the admin panel exists, use the `reports` collection in MongoDB.
- [ ] NVIDIA key rotated (it was shared in chat during development) and the new key set only on the server
