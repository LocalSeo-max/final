# How to Add a Blog Post — DL Genie

Adding a post takes one file. No HTML, no local tools — everything below happens in the GitHub web editor, and the site rebuilds itself.

## The 4 steps

1. **Open your DL Genie repo** (for example `dlgenie/reel3`) on GitHub and go into the `content/blog` folder.
2. **Add a file:** click **Add file → Create new file**. Name it with lowercase words separated by hyphens, ending in `.md` — for example `save-instagram-stories.md`. The filename becomes the post's URL: `/blog/save-instagram-stories/`.
3. **Write the post:** copy the contents of `_template.md` (same folder) into your new file, fill in the fields at the top, and write the article below the second `---` line. Markdown cheat-sheet below.
4. **Commit:** click **Commit changes**. Cloudflare rebuilds automatically (build command `node build.mjs`) and the post is live in about a minute — on the blog index, in the sitemap, in the RSS feed, and in the homepage "Latest from the blog" strip if it is among the three newest.

> First time only: make sure the Cloudflare build command is set to `node build.mjs` (see README.md, Step 2). Without it, new posts will not appear.

## The fields at the top (frontmatter)

| Field | Required | What it does |
| --- | --- | --- |
| `title` | Yes | The headline (H1) shown on the post and its cards. |
| `seo_title` | No | The full browser/search title tag. Keep it **60 characters or fewer**. Skipped = `title` + " \| DL Genie". |
| `description` | Yes | Meta description + card excerpt. Keep it **155 characters or fewer**, main keyword near the start. |
| `date` | Yes | Publish date, `YYYY-MM-DD`. Newest posts sort first. |
| `updated` | No | Add when you revise a post; updates the "Updated" line and sitemap. |
| `category` | No | One category, e.g. `Reels`, `Quality`, `Carousels`, `Stories`, `Tips`. Drives the filter chips on the blog index. Defaults to `Guides`. |
| `tags` | No | Comma list, e.g. `reels, quality, iphone`. Shown as chips; matching tags link posts together under "Keep reading". |
| `tools` | No | Comma list of tool slugs shown as Related Tools cards (list in `_template.md`). Pick the 2–4 tools the article actually uses. |
| `image` | **Yes** | Hero + social-share image, e.g. `/assets/img/blog/blog-my-post.webp` (1200×630 WebP). **Every post needs its own image** — upload it to `assets/img/` first, then reference it here. (A fallback card image exists only as an emergency safety net; do not rely on it.) |
| `imageAlt` | **Yes** | Alt text describing your `image` in plain words (what a visitor who cannot see it should know). Write it for every post. |
| `faqs` | No | Q&A block with search-engine FAQ markup. Format below. |
| `slug` | No | Custom URL slug. Defaults to the filename without `.md`. |

FAQ format — keep the `Q:` / `A:` prefixes exactly:

```
faqs:
Q: How do I download an Instagram Reel?
A: Copy the link in Instagram, paste it into the [Reels Downloader](/instagram-reels-downloader/), and press Download.
```

Answers may continue on the next line; the build joins them. Links inside answers work.

## Markdown cheat-sheet

| You type | You get |
| --- | --- |
| `## Heading` | Main section heading (builds the Contents list) |
| `### Sub-heading` | Sub-section heading |
| `**bold**` / `*italic*` | Bold / italic text |
| `[link text](/instagram-reels-downloader/)` | Link (use root-relative paths for site pages) |
| `![describe the image](/assets/blog/photo.jpg)` | Image with alt text |
| `- item` | Bullet list |
| `1. step` | Numbered list |
| `> quoted tip` | Highlighted quote box |
| `` `code` `` | Inline code |
| `---` on its own line | Divider line |

Tables:

```
| Option | Size | Best for |
| --- | --- | --- |
| 1080 HD | 1080 × 1920 | Archiving |
```

Images: upload the image file into the repo under `assets/img/` (Add file → Upload files), then reference it as `/assets/img/guide/your-image.webp` and set it as the `image` field so it becomes the post hero. Keep images under ~300 KB each; WebP preferred, 1200×630 for heroes. For the step diagram used in guides, write `![steps](steps-diagram)` on its own line — the build renders the localized 3-step graphic automatically.

## Writing posts that rank (SEBT rules)

- **One post, one intent.** Each article answers one search need ("download reels on iphone", "why instagram videos lose quality"). Two posts chasing the same intent split each other's strength.
- **Check volume first.** Only write posts for topics with real demand — the SEBT rule is roughly **200+ searches/month** for a dedicated article. Check candidates in KWScanner before writing.
- **Title ≤ 60, description ≤ 155.** The build warns when you exceed these; fix warnings before committing when you can.
- **Link inside the site.** Every post should link to 2–4 relevant tools and 1–2 related guides or posts, using natural anchor text (the tool's name, not "click here"). The `tools` field adds the Related Tools cards automatically; body links still matter.
- **Structure for skimming.** Short paragraphs, a `##` heading every 150–250 words, steps as numbered lists, comparisons as tables. Aim for **900–1,300 words** on main topics.
- **Answer real questions.** End with 4–6 FAQs drawn from what users actually ask. Direct answers, two or three sentences each.
- **Stay honest.** True quality labels, real limits stated plainly, no invented statistics or reviews. Trust is this site's ranking asset.
- **Cadence.** In the first weeks (honeymoon period), publish steadily — two or three posts a week beats one burst. Quality and intent coverage over raw count.

## Edit or remove a post

- **Edit:** open the post's `.md` file in GitHub, click the pencil icon, change the text, commit. Add or refresh the `updated:` date so readers and search engines see the revision.
- **Remove:** delete the `.md` file (trash icon in the file view) and commit. The post page, its sitemap entry, and its RSS item disappear on the next build.
- **Rename a URL:** change the filename (or the `slug` field) and commit. The old URL stops working — only do this for posts with no traffic yet.

## If the build fails

Cloudflare shows the build log; the blog builder prints plain-English errors, for example:

- `missing "title" in frontmatter` — a required field is absent or misspelled. Compare against `_template.md`.
- `duplicate slug "..."` — two files produce the same URL. Rename one file or set a different `slug`.
- `"date" must be a real date in YYYY-MM-DD format` — fix the date format.

Fix the named file, commit again, and the build goes green. Warnings (long description, long title tag, unknown tool slug) do not fail the build, but fixing them keeps search snippets clean.

## One language: English

The site is English-only (v11). Write every post in English; there are no translation folders, no language switcher, and no per-language sitemaps to maintain. The build regenerates the single `/sitemap.xml` and `/rss.xml` automatically.
