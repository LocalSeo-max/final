# Google Analytics 4 + Search Console — DL Genie setup

The site is already wired for GA4. You only add your Measurement ID in ONE
place, whenever you are ready. Nothing else changes: the build adds the GA4
tag to every page, turns on the `tool_use` and `download_complete` events
(tool name + page path only — pasted links are never sent), and adds the
Analytics disclosure to the privacy page automatically.

## Step 1 — Create the GA4 property (about 3 minutes)

1. Open https://analytics.google.com and sign in with your Google account.
2. **Admin** (gear icon) → **Create** → **Property**. Name it `DL Genie`,
   pick your timezone and currency, then **Next** through the questions.
3. Choose platform **Web**. Website URL: `https://dlgenie.com`,
   stream name: `DL Genie Web`. Click **Create stream**.
4. Copy the **Measurement ID** — it looks like `G-ABC123XYZ0`.

You can create the property any time, even before dlgenie.com is live. Data
starts flowing only after the ID is in the site and the domain serves traffic.

## Step 2 — Add the ID to the site (one line)

In the GitHub web editor open `build.mjs` and find this exact line:

```js
const GA_ID = "G-XXXXXXXXXX";
```

Replace `G-XXXXXXXXXX` with your Measurement ID, keeping the quotes:

```js
const GA_ID = "G-ABC123XYZ0";
```

Commit. Cloudflare rebuilds automatically and GA4 is live on all 50 pages.
To turn Analytics off again, put the placeholder back.

## Step 3 — Verify (1 minute)

Open the live site, then in Google Analytics go to **Reports → Realtime**.
Your visit should appear within a minute. Use any tool once and check that
`tool_use` and `download_complete` events arrive under **Events**.

## Search Console (same sitting, optional)

In `build.mjs`, the next switch works the same way:

```js
const GSC_VERIFICATION = "";
```

Paste the verification code from Search Console's HTML-tag method between
the quotes (the `content="..."` value only), commit, then click **Verify**
in Search Console. A Domain property verified by DNS TXT also works and
needs no code change.
