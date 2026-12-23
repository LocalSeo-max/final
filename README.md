# DL Genie — Instagram Downloader (v22, English only)

DL Genie is a free Instagram downloader: 21 tools (video, Reels, photo, carousel, post, Story, Highlight, Story Viewer, Highlights Viewer, profile, DP, audio/MP3, thumbnail, HD video, IGTV, live, batch, caption extractor, anonymous Story viewer, Instagram to MP4 converter, profile viewer), 8 guides, 10 blog posts, and honest quality labels measured from the real file. English only since v11. v17 added a unique deep-content section to every tool page; v18 added seven blog posts and fixed blog FAQ rendering; v19 applies the live-audit fix list (alt-text build gate, truthful dates, staging noindex, engine latency budgets, responsive images, security headers) and adds a deep-content section to the homepage. v20 adds three keyword-driven tool pages (Anonymous Story Viewer, Instagram to MP4, Profile Viewer) and five content strengthenings from the owner's Ahrefs data, makes Story Viewer entry username-first, and fixes the stories guide so its workflow no longer routes through the app. GA4 + Search Console switches ship in `build.mjs` — off until go-live. v21 folds in the v20 independent-audit drop-in fixes (How It Works opening line, README tool count) so the push is a single package with no side files. v22 removes the private-posts explainer page and all upfront private-limitation copy; the limitation now appears only as an in-tool reminder when a fetch hits a private account. v22 also adds JPG og:image twins (page images stay WebP), descriptive alt text on every illustration, and the exact keyword phrase on the video tool page.

## Deploy (GitHub → Cloudflare Workers)

1. Push the repo root contents: `worker.js`, `wrangler.toml`, `build.mjs`, `content/`, `assets/`, `functions/`, `_headers`, `_redirects`, plus the generated pages (or push source only — the build regenerates everything).
2. Delete old asset files from the repo: `assets/style-v15.css`, `assets/style-v16.css`, `assets/style-v17.css`, `assets/app-v16.js`, `assets/app-v17.js`, `assets/app-v18.js`, and `assets/og-image-v15.png` (v22 uses `style-v18.css` / `app-v19.js`).
3. Cloudflare dashboard → Workers & Pages → your project → Settings → Build: build command `node build.mjs`, deploy command `npx wrangler deploy`.
4. Push to GitHub; Cloudflare builds and deploys automatically.
5. Verify: `GET /api/fetch` returns `{"ok":true,"service":"dlgenie","version":22}`.

## Staging protection (built in)

On any host other than `dlgenie.com` / `www.dlgenie.com` (e.g. the workers.dev URL), the Worker adds `X-Robots-Tag: noindex` to HTML responses, so the staging copy can never be indexed. Canonicals already point at dlgenie.com. Never submit the workers.dev URL to Search Console. At cutover, disable the workers.dev route or let it keep serving noindexed (custom domains take over).

## Blog posting

One Markdown file per post in `content/blog/` — see `BLOG-HOWTO.md`. Commit, push, done; sitemap and RSS regenerate. Use real publication dates — the build and audit treat future machine dates as a defect.

## Google Analytics + Search Console (go-live)

`build.mjs` has two switches at the top. At go-live, edit only those two lines in GitHub and push once:

1. `GA_ID` — paste your GA4 Measurement ID (`G-...`). Pageviews on every page, `tool_use` + `download_complete` events (tool name + page path only — pasted links are never sent), and the privacy-policy Analytics disclosure all switch on together.
2. `GSC_VERIFICATION` — paste the Search Console HTML-tag verification code.

Placeholder/empty values keep both safely off.

## Go-live

1. Register dlgenie.com.
2. Send a test message to `dlgenie.com@gmail.com` from an outside account and confirm it arrives. The Contact and DMCA pages promise this address — it must work before launch.
3. Cloudflare dashboard → Workers & Pages → dlgenie → Settings → Domains & Routes → add custom domains `dlgenie.com` and `www.dlgenie.com`. The Worker already 301-redirects `www` → apex in one hop (path + query preserved), so no dashboard Redirect Rule is needed.
4. Verify live URLs: homepage and tool pages return direct HTTP 200 on the apex, `www` returns a single 301 to the apex, slashless and `.html` URLs 301 once to the clean URL, canonicals are self-referencing `https://dlgenie.com/...` with no `.html`, and HTML on the apex carries no `X-Robots-Tag`.
5. Set the GA/GSC switches above, push once, verify GA4 Realtime sees a visit, then Google Search Console: add the dlgenie.com **Domain property** (DNS TXT verification), submit `https://dlgenie.com/sitemap.xml`, request indexing for the homepage, Video, and Reels pages only.
6. IndexNow: the key file `dlg3614b18328b2356edf6347c69bb7798b.txt` already ships in the package; ping IndexNow after the first deploy so Bing picks up the 50 URLs.
7. Within 48 hours of DNS: run PageSpeed Insights (mobile + desktop) on the homepage, one tool page, one guide, and one blog post; log LCP/CLS/TBT as the CWV baseline.
8. Disable the workers.dev route (or confirm it still serves `X-Robots-Tag: noindex`) so only dlgenie.com is indexable.
