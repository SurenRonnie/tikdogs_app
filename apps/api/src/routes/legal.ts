import { Router } from "express";

/**
 * Public pages Google Play asks for: privacy policy URL and an account-deletion URL.
 * DRAFT TEXT — the client's legal team must review and replace before publishing.
 */
export const legalRouter = Router();

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · TikDogs</title>
<style>
 body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:720px;margin:0 auto;padding:32px 20px;color:#1b1b22;background:#fff}
 h1{font-size:28px;margin:0 0 4px} h2{font-size:19px;margin-top:28px} .muted{color:#666;font-size:14px}
 .draft{background:#fff4d6;border:1px solid #f0c040;padding:10px 14px;border-radius:10px;font-size:14px}
</style></head><body>${body}</body></html>`;

legalRouter.get("/privacy", (_req, res) => {
  res.type("html").send(
    page(
      "Privacy Policy",
      `<h1>TikDogs Privacy Policy</h1><p class="muted">Last updated: December 2026</p>
<p class="draft">Draft for review by TikDogs' legal team before public release.</p>
<h2>What we collect</h2>
<ul>
<li><b>Account</b>: email address, password (stored only as a one-way hash), display name, username, profile photo, and your phone number if you choose to log in with it.</li>
<li><b>Content you post</b>: videos, captions, comments, dog profiles.</li>
<li><b>Activity</b>: likes, follows, shares, views and watch time, used to rank the feed and calculate Paw Points.</li>
<li><b>Device &amp; safety signals</b>: used to detect fake engagement and protect rewards.</li>
<li><b>Push notification token</b>: if you allow notifications, a device token so we can tell you about likes, comments, followers, your uploads and rewards. You can turn notifications off in your phone's settings.</li>
</ul>
<h2>Login</h2>
<p>You log in with your email and password. If you reset your password, we email you a one-time code. If you choose phone login, your number is sent to our SMS verification provider (Twilio) only to deliver and check a one-time code.</p>
<h2>How AI is used</h2>
<p>Uploaded videos and photos are analysed by AI models (provided by NVIDIA) to check that they show dogs, detect unsafe content, suggest captions and hashtags, identify breeds and power search. Messages to PawPal are processed by an AI model to generate replies. We do not use your content to train third-party models.</p>
<h2>Rewards</h2>
<p>Paw Points are recorded in a ledger linked to your account. If you link a tikdogs.com account, redemption requests and the linked account identifier are shared with tikdogs.com to credit TIKS.</p>
<h2>Sharing</h2>
<p>Your public profile and videos are visible to other users. We do not sell personal data. Service providers (hosting, AI processing, notifications) process data on our behalf.</p>
<h2>Retention &amp; deletion</h2>
<p>You can delete your account at any time in the app (Profile → Settings → Delete account) or via <a href="/legal/delete-account">this page</a>. Deletion removes your profile, dogs, videos, likes, comments and follows. Reward ledger records are kept, de-identified, where required for financial and fraud-prevention records.</p>
<h2>Children</h2><p>TikDogs is not intended for children under 13.</p>
<h2>Contact</h2><p>Questions: contact the TikDogs team via tikdogs.com.</p>`
    )
  );
});

/**
 * Terms of Use / EULA. Apple (guideline 1.2) requires apps with user-generated content to have users
 * agree to terms that say objectionable content and abusive users are not tolerated.
 */
legalRouter.get("/terms", (_req, res) => {
  res.type("html").send(
    page(
      "Terms of Use",
      `<h1>TikDogs Terms of Use</h1><p class="muted">Last updated: December 2026</p>
<p class="draft">Draft for review by TikDogs' legal team before public release.</p>
<p>By creating an account or using TikDogs you agree to these terms and to our <a href="/legal/privacy">Privacy Policy</a>.</p>
<h2>1. Zero tolerance for objectionable content</h2>
<p>TikDogs is a friendly community for dog videos. There is <b>no tolerance</b> for objectionable content or abusive users. You must not post or send:</p>
<ul>
<li>animal cruelty, neglect, dog fighting or anything that encourages harming animals;</li>
<li>harassment, bullying, hate speech, threats or violence;</li>
<li>sexual or sexually suggestive content, or anything involving minors in an unsafe way;</li>
<li>spam, scams, misleading links or attempts to manipulate likes, views or Paw Points;</li>
<li>content you don't have the rights to share.</li>
</ul>
<h2>2. Moderation, reporting and blocking</h2>
<p>Uploads and comments are checked automatically, including by AI. You can report any video and block any user from the ⋯ menu. We review reports within 24 hours, remove content that breaks these terms, and suspend or remove the accounts that posted it.</p>
<h2>3. Your content</h2>
<p>You keep ownership of what you post. You give TikDogs a worldwide, non-exclusive, royalty-free licence to host, show, distribute and promote it inside TikDogs and on tikdogs.com while it is on the service.</p>
<h2>4. Paw Points</h2>
<p>Paw Points are a reward for genuine engagement. They have no cash value inside the app, cannot be bought, and can only be redeemed through a linked tikdogs.com account under that website's terms. Points earned through fake accounts, bots or manipulation may be held or removed.</p>
<h2>5. Age</h2><p>You must be at least 13 years old to use TikDogs.</p>
<h2>6. Ending your account</h2>
<p>You can delete your account at any time (Profile → Settings → Delete account). We may suspend accounts that break these terms.</p>
<h2>7. Disclaimer</h2>
<p>PawPal and other AI features give general information only and are not veterinary advice. The service is provided "as is" to the extent allowed by law.</p>
<h2>Contact</h2><p>Questions: contact the TikDogs team via tikdogs.com.</p>`
    )
  );
});

legalRouter.get("/delete-account", (_req, res) => {
  res.type("html").send(
    page(
      "Delete your account",
      `<h1>Delete your TikDogs account</h1>
<p class="draft">Draft for review by TikDogs' legal team before public release.</p>
<h2>In the app (fastest)</h2>
<ol><li>Open TikDogs and go to the <b>Me</b> tab.</li><li>Tap the <b>⚙ Settings</b> button.</li><li>Tap <b>Delete account</b> and confirm.</li></ol>
<p>Your account is deleted immediately.</p>
<h2>What is deleted</h2>
<p>Profile, email, password, phone number, dog profiles, videos, likes, comments and follows.</p>
<h2>What is kept</h2>
<p>De-identified reward ledger entries, for up to the period required by law, for financial and anti-fraud records.</p>
<h2>Can't access the app?</h2>
<p>Contact the TikDogs team via tikdogs.com from the email address on your account and we will delete it within 30 days.</p>`
    )
  );
});
