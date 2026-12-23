// DL Genie — /api/fetch (v19)
// Resolves a public Instagram link to downloadable media URLs.
//
// Strategy chain (each step fails soft into the next; signals from every
// step decide the final error code). The top three HTML strategies race
// in parallel (first success wins); the rest run sequentially:
//   1. embed page (desktop UA)  — contextJSON structured parse  ┐
//   2. embed page (mobile UA)                                    ├ race
//   3. embed page, plain variant (desktop UA)                    ┘
//   4. post page (desktop UA)   — inline web_info JSON / og tags / regex
//   5. post page (mobile UA)
//   6. GraphQL web_info POST    — JSON API, no HTML shell
//   7. media info API           — i.instagram.com, media id from shortcode
//   8. ?__a=1 JSON endpoint     — last resort
// Latency discipline (v19): every upstream call is capped at ~2.5s and
// each resolver runs against an ~8s total budget; an Instagram 429
// fails fast (no in-request retries) and coded failures are
// negative-cached for 60s so repeat taps answer instantly. Successful
// extractions are cached at the edge (Cache API, 6h fresh + 6h
// stale-while-revalidate) on top of the per-isolate memory cache.
// Profiles race the embeds against a cookie-warmed web_profile_info
// call — the only anonymous source of timeline cursors and HD profile
// pictures — and fall back to the embed grid honestly when it refuses.
// Instagram serves login walls and 429s unevenly across IP ranges, so no
// single path is trusted alone. Resolution labels are probed from the
// real file (MP4 tkhd box, JPEG/PNG headers) — never from cover metadata.
// Public links only. Every response is JSON; errors carry a stable `code`.

const IG_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "ig.me",
]);

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IG_APP_UA =
  "Instagram 275.0.0.27.98 Android (33/13; 420dpi; 1080x2400; samsung; SM-G991B; o1s; exynos2100; en_US; 458229258)";

function htmlHeaders(ua) {
  return {
    "User-Agent": ua,
    "Accept":
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Upgrade-Insecure-Requests": "1",
  };
}

function apiHeaders(ua, referer) {
  return {
    "User-Agent": ua,
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "x-ig-app-id": "936619743392459",
    "X-Requested-With": "XMLHttpRequest",
    ...(referer ? { Referer: referer } : {}),
  };
}

// Short-lived in-memory cache (per isolate). Keeps repeat lookups fast
// and reduces pressure on Instagram.
const cache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000;

// Negative cache: coded failures that mean "asking again right now will
// get the same answer" are held for 60s (memory + edge) so repeat taps
// fail in milliseconds with the honest copy instead of re-burning the
// strategy chain. LOGIN_WALL / PARSE_FAILED / UPSTREAM_ERROR stay
// uncached: they are ambiguous or transient. The stored caption (when
// one was readable) keeps the caption tool's partial answer working.
const NEGATIVE_CODES = new Set([
  "RATE_LIMITED",
  "NOT_FOUND",
  "STORY_GONE",
  "HIGHLIGHT_GONE",
  "PROFILE_NOT_FOUND",
]);
const NEGATIVE_TTL_MS = 60 * 1000;
const negCache = new Map();

function negCacheGet(key) {
  const hit = negCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at >= NEGATIVE_TTL_MS) {
    negCache.delete(key);
    return null;
  }
  return hit;
}

function negCachePut(key, code, caption, username) {
  if (negCache.size > 500) {
    const now = Date.now();
    for (const [k, v] of negCache) {
      if (now - v.at >= NEGATIVE_TTL_MS) negCache.delete(k);
    }
    if (negCache.size > 500) negCache.clear();
  }
  negCache.set(key, { at: Date.now(), code, caption: caption || null, username: username || null });
}

// Edge cache (Cache API): successful extractions live 6h fresh at the
// Cloudflare edge, then 6h stale-while-revalidate (signed CDN URLs stay
// valid for days), shared across isolates in the same data center.
// Entries carry their stored-at time; freshness is judged explicitly
// rather than trusting Cache API expiry. Guarded so the module also
// runs where caches.default is absent (Node test harness without a
// shim, some dev runtimes).
const EDGE_FRESH_MS = 6 * 60 * 60 * 1000;
const EDGE_STALE_MS = 12 * 60 * 60 * 1000;
const EDGE_CACHE_TTL_S = 12 * 60 * 60;
function edgeCacheRequest(key) {
  return new Request(
    "https://cache.dlgenie.internal/fetch/" + encodeURIComponent(key)
  );
}
async function edgeCacheGet(key) {
  try {
    if (typeof caches === "undefined" || !caches.default) return null;
    const res = await caches.default.match(edgeCacheRequest(key));
    if (!res) return null;
    const body = await res.json();
    // v19 wrapper { storedAt, data }; v18 entries stored the data raw.
    if (body && body.data && body.data.items) {
      const ageMs = Date.now() - (body.storedAt || 0);
      if (ageMs >= EDGE_STALE_MS) return null;
      return { data: body.data, stale: ageMs >= EDGE_FRESH_MS };
    }
    return body && body.items ? { data: body, stale: false } : null;
  } catch {
    return null;
  }
}
async function edgeCachePut(key, data) {
  try {
    if (typeof caches === "undefined" || !caches.default) return;
    const res = new Response(JSON.stringify({ storedAt: Date.now(), data }), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=" + EDGE_CACHE_TTL_S,
      },
    });
    await caches.default.put(edgeCacheRequest(key), res);
  } catch { /* cache is an optimization, never a failure path */ }
}
async function edgeNegGet(key) {
  try {
    if (typeof caches === "undefined" || !caches.default) return null;
    const res = await caches.default.match(edgeCacheRequest("neg:" + key));
    if (!res) return null;
    const body = await res.json();
    if (!body || !NEGATIVE_CODES.has(body.code)) return null;
    if (Date.now() - (body.storedAt || 0) >= NEGATIVE_TTL_MS) return null;
    return body;
  } catch {
    return null;
  }
}
async function edgeNegPut(key, code, caption, username) {
  try {
    if (typeof caches === "undefined" || !caches.default) return;
    const res = new Response(
      JSON.stringify({ storedAt: Date.now(), code, caption: caption || null, username: username || null }),
      {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60",
        },
      }
    );
    await caches.default.put(edgeCacheRequest("neg:" + key), res);
  } catch { /* cache is an optimization, never a failure path */ }
}
async function edgeNegDelete(key) {
  try {
    if (typeof caches === "undefined" || !caches.default) return;
    await caches.default.delete(edgeCacheRequest("neg:" + key));
  } catch { /* best-effort */ }
}

const ERRORS = {
  INVALID_URL: {
    message:
      "That does not look like a supported Instagram link or username. Use a post, Reel, Story, Highlight, or profile link copied from Instagram.",
    retryable: false,
  },
  NOT_FOUND: {
    message:
      "That post was not found. It may have been deleted, or the link is incomplete — copy the full link from Instagram and try again.",
    retryable: false,
  },
  PROFILE_NOT_FOUND: {
    message: "That profile was not found. Check the username and try again.",
    retryable: false,
  },
  RATE_LIMITED: {
    message:
      "Instagram is limiting requests right now. Wait a minute and try again — the link itself is fine.",
    retryable: true,
  },
  LOGIN_WALL: {
    message:
      "This is a private account \u2014 private posts can't be downloaded. Try a link from a public account. If the account is public, wait a minute and try again.",
    retryable: true,
  },
  PARSE_FAILED: {
    message:
      "That link could not be fetched. Check the link is complete and the post is still online, then try again.",
    retryable: true,
  },
  UPSTREAM_ERROR: {
    message:
      "The connection to Instagram failed. Wait a few seconds and try again.",
    retryable: true,
  },
  STORY_GONE: {
    message:
      "That Story couldn't be loaded. It may have expired (Stories last 24 hours), or the account is private \u2014 private Stories can't be downloaded. Try a public account's Story or a fresh link.",
    retryable: true,
  },
  HIGHLIGHT_GONE: {
    message:
      "That Highlight couldn't be loaded. It may have been removed, or the account is private \u2014 private Highlights can't be downloaded. Try a public account's Highlight link.",
    retryable: true,
  },
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function fail(code, status = 200, extra = null) {
  const e = ERRORS[code] || ERRORS.PARSE_FAILED;
  const body = { ok: false, error: e.message, code, retryable: e.retryable };
  if (extra && extra.isPrivate === true) body.isPrivate = true;
  return json(body, status);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// fetch with a hard timeout so a hung upstream can never hang the Worker.
async function fetchT(url, options = {}, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Latency budgets: each upstream call gets at most ~2.5s, each resolver
// ~8s end to end. Signals carry the deadline; stratTimeout() clamps a
// call to whichever runs out first. A healthy strategy answers in
// ~1.6s or less, so the caps only bite on hung or throttled paths.
const STRATEGY_TIMEOUT_MS = 2500;
const TOTAL_BUDGET_MS = 8000;
function budgetLeft(sig) {
  return sig && sig.deadline ? sig.deadline - Date.now() : STRATEGY_TIMEOUT_MS;
}
function stratTimeout(sig) {
  return Math.max(0, Math.min(STRATEGY_TIMEOUT_MS, budgetLeft(sig)));
}

// Cookie warming: Instagram's JSON APIs answer anonymous requests far
// more often when they carry the session cookies the homepage sets
// (csrftoken, mid, ig_did, datr). One short homepage fetch harvests
// them; the profile APIs then send Cookie + x-csrftoken like a real
// browser session. Best-effort: any failure returns null and callers
// proceed unwarmed, exactly as before.
async function warmCookies(sig) {
  const timeout = Math.min(1000, stratTimeout(sig));
  if (timeout <= 0) return null;
  try {
    const res = await fetchT("https://www.instagram.com/", {
      headers: htmlHeaders(DESKTOP_UA),
      redirect: "follow",
    }, timeout);
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [res.headers.get("set-cookie")].filter(Boolean);
    try { if (res.body) await res.body.cancel(); } catch { /* headers are all we need */ }
    const pairs = [];
    let csrf = null;
    for (const sc of setCookies) {
      const first = String(sc).split(";")[0].trim();
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      pairs.push(first);
      if (first.slice(0, eq) === "csrftoken") csrf = first.slice(eq + 1);
    }
    if (!pairs.length) return null;
    return { cookie: pairs.join("; "), csrf };
  } catch {
    return null;
  }
}

function warmedApiHeaders(ua, referer, jar) {
  const headers = apiHeaders(ua, referer);
  if (jar) {
    headers.Cookie = jar.cookie;
    if (jar.csrf) headers["x-csrftoken"] = jar.csrf;
  }
  return headers;
}

function parseInstagramUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (!IG_HOSTS.has(u.hostname.toLowerCase())) return null;
  const parts = u.pathname.split("/").filter(Boolean);

  // Instagram media shortcodes use a fixed base64-style alphabet.
  // Anything outside it (or of implausible length) is a malformed link,
  // not a private post: reject at parse time so it answers INVALID_URL
  // before any fetch runs (v25: malformed codes used to fall through
  // the strategy chain and surface as a private/LOGIN_WALL message).
  const SHORTCODE_RE = /^[A-Za-z0-9_-]{5,30}$/;
  const NUMERIC_ID_RE = /^\d{5,30}$/;
  const USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;

  // /p/CODE, /reel/CODE, /reels/CODE, /tv/CODE  (optionally prefixed by username or /share/)
  const mediaKinds = { p: "post", reel: "reel", reels: "reel", tv: "tv" };
  for (let i = 0; i < parts.length - 1; i++) {
    if (mediaKinds[parts[i]]) {
      if (!SHORTCODE_RE.test(parts[i + 1])) return null;
      return {
        kind: mediaKinds[parts[i]],
        code: parts[i + 1],
        username: i > 0 && parts[i - 1] !== "share" ? parts[i - 1] : null,
      };
    }
  }
  // /stories/highlights/ID
  if (parts[0] === "stories" && parts[1] === "highlights" && parts[2]) {
    if (!NUMERIC_ID_RE.test(parts[2])) return null;
    return { kind: "highlight", code: parts[2], username: null };
  }
  // /stories/USER/ID
  if (parts[0] === "stories" && parts[1] && parts[2]) {
    if (!USERNAME_RE.test(parts[1]) || !NUMERIC_ID_RE.test(parts[2])) return null;
    return { kind: "story", code: parts[2], username: parts[1] };
  }
  // /stories/USER/ (username-only Story form — competitors accept it;
  // resolved by resolveStoryUser: current Story media when Instagram
  // serves it anonymously, else the profile with an honest note)
  if (parts[0] === "stories" && parts[1] && /^[A-Za-z0-9._]{1,30}$/.test(parts[1])) {
    return { kind: "story-user", code: null, username: parts[1] };
  }
  // /USER  (bare profile)
  if (parts.length === 1 && /^[A-Za-z0-9._]+$/.test(parts[0])) {
    const reserved = new Set([
      "p", "reel", "reels", "tv", "stories", "explore", "accounts",
      "direct", "about", "legal", "developer", "press",
    ]);
    if (!reserved.has(parts[0].toLowerCase())) {
      return { kind: "profile", code: null, username: parts[0] };
    }
  }
  return null;
}

// Instagram shortcode -> numeric media id (base64 alphabet, BigInt-safe).
function shortcodeToMediaId(code) {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let id = 0n;
  for (const ch of String(code || "")) {
    const v = alphabet.indexOf(ch);
    if (v < 0) return null;
    id = id * 64n + BigInt(v);
  }
  return id > 0n ? id.toString() : null;
}

function unescapeIg(s) {
  if (!s) return s;
  let out = s.replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
  // URLs inside double-encoded JSON carry \\\/ sequences; a single pass
  // leaves \/ behind (which becomes a /// path the CDN rejects).
  while (out.includes("\\/")) out = out.replace(/\\\//g, "/");
  return out;
}

// Extract the URL that follows a JSON key, scanning to the real closing
// quote. Regex captures overrun on double-encoded JSON because the
// closing \\\" looks like an escaped quote inside the value.
function extractKeyUrl(text, key, mustContain) {
  let from = 0;
  while (from < text.length) {
    const ki = text.indexOf(key, from);
    if (ki < 0) return null;
    const hi = text.indexOf("https", ki);
    if (hi < 0) return null;
    let i = hi;
    while (i < text.length) {
      const c = text[i];
      if (c === '"' || c === "<" || /\s/.test(c)) break;
      if (c === "\\") {
        let j = i;
        while (j < text.length && text[j] === "\\") j++;
        if (text[j] === '"') {
          const nxt = text[j + 1];
          if (nxt === "," || nxt === "}" || nxt === "]" || nxt === undefined) break;
        }
        i = j;
        continue;
      }
      i++;
    }
    const url = unescapeIg(text.slice(hi, i));
    if (!mustContain || url.includes(mustContain)) return url;
    from = ki + key.length;
  }
  return null;
}

function pickMeta(html, prop) {
  const re = new RegExp(
    '<meta[^>]+property=["\']' + prop + '["\'][^>]+content=["\']([^"\']+)["\']',
    "i"
  );
  const m = html.match(re);
  if (m) return unescapeIg(m[1]);
  const re2 = new RegExp(
    '<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']' + prop + '["\']',
    "i"
  );
  const m2 = html.match(re2);
  return m2 ? unescapeIg(m2[1]) : null;
}

// --- structured parsers -------------------------------------------------

// GraphQL shortcode_media node -> item. Shared by contextJSON + GraphQL.
function gqlNodeToItem(node) {
  const dims = node.dimensions || null;
  const base = {
    width: dims ? dims.width : null,
    height: dims ? dims.height : null,
    size: null,
  };
  if (node.is_video && node.video_url) {
    const renditions = [{ url: node.video_url, width: base.width, height: base.height }];
    if (Array.isArray(node.video_versions)) {
      for (const v of node.video_versions) {
        if (v && v.url) renditions.push({ url: v.url, width: v.width || null, height: v.height || null });
      }
    }
    return withRenditions({ kind: "video", url: node.video_url, thumb: node.display_url || null, ...base }, renditions);
  }
  // A video node without video_url (copyright-blocked embeds do this)
  // must not degrade into a photo: bail so another strategy can find
  // the MP4.
  if (node.is_video) return null;
  const res = node.display_resources || node.thumbnail_resources;
  const renditions = [];
  if (Array.isArray(res)) {
    for (const r of res) {
      if (r && r.src) renditions.push({ url: r.src, width: r.config_width || null, height: r.config_height || null });
    }
  }
  if (node.display_url) renditions.push({ url: node.display_url, width: base.width, height: base.height });
  if (renditions.length) {
    const item = withRenditions({ kind: "image", url: renditions[0].url, thumb: null, ...base }, renditions);
    item.thumb = item.url;
    return item;
  }
  return null;
}

function parseShortcodeMedia(sm) {
  if (!sm) return null;
  let items = [];
  const edges = sm.edge_sidecar_to_children && sm.edge_sidecar_to_children.edges;
  if (Array.isArray(edges) && edges.length) {
    if (edges.some((e) => e.node && e.node.is_video && !e.node.video_url)) return null;
    items = edges.map((e) => gqlNodeToItem(e.node)).filter(Boolean);
  } else {
    const single = gqlNodeToItem(sm);
    if (single) items = [single];
  }
  if (!items.length) return null;
  let caption = null;
  const capEdges = sm.edge_media_to_caption && sm.edge_media_to_caption.edges;
  if (Array.isArray(capEdges) && capEdges[0] && capEdges[0].node) {
    caption = capEdges[0].node.text || null;
  }
  return { items, caption, username: (sm.owner && sm.owner.username) || null };
}

// Instagram's embed page carries a double-encoded contextJSON blob whose
// gql_data.shortcode_media is the authoritative structured record.
function parseContextMedia(html) {
  const m = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  let ctx;
  try {
    ctx = JSON.parse(JSON.parse('"' + m[1] + '"'));
  } catch {
    return null;
  }
  const sm = ctx && ctx.gql_data && ctx.gql_data.shortcode_media;
  return parseShortcodeMedia(sm);
}

// API-style media record (media_type 1/2/8) -> items. Used by the
// web_info inline JSON, GraphQL web_info, media info API, and ?__a=1.
function bestCandidate(cands) {
  if (!Array.isArray(cands) || !cands.length) return null;
  let best = null;
  for (const c of cands) {
    if (!c || !c.url) continue;
    const area = (c.width || 0) * (c.height || 0);
    if (!best || area > best.area) best = { ...c, area };
  }
  return best;
}


// --- renditions ---------------------------------------------------------
// Every item carries renditions: all truly-available files for that media,
// deduped by width, sorted best-first, honestly labeled from TRUE dims.
// Video label tiers by short side: >=1080 "1080 HD", >=720 "720 HD",
// >=640 "640", >=480 "480", else "360". Image label = its width.
function labelFor(kind, w, h) {
  if (kind === "video") {
    const short = w && h ? Math.min(w, h) : w || h || 0;
    if (short >= 1080) return "1080 HD";
    if (short >= 720) return "720 HD";
    if (short >= 640) return "640";
    if (short >= 480) return "480";
    if (short > 0) return "360";
    return "Original";
  }
  return w ? String(w) : "Original";
}

function buildRenditions(kind, list) {
  const byWidth = new Map();
  for (const r of list || []) {
    if (!r || !r.url) continue;
    const url = unescapeIg(r.url);
    const w = r.width || null;
    const h = r.height || null;
    const key = w ? "w" + w : "u" + url.split("?")[0];
    const prev = byWidth.get(key);
    const area = (w || 0) * (h || 0);
    if (!prev || area > prev.area) {
      byWidth.set(key, { url, width: w, height: h, size: r.size || null, area });
    }
  }
  const out = [...byWidth.values()]
    .sort((a, b) => (b.width || 0) - (a.width || 0) || (b.height || 0) - (a.height || 0))
    .map((r) => ({ url: r.url, width: r.width, height: r.height, size: r.size, label: labelFor(kind, r.width, r.height) }));
  return out;
}

// Attach renditions to an item and sync top-level fields to the best one.
function withRenditions(item, renditions) {
  const rs = buildRenditions(item.kind, renditions && renditions.length ? renditions : [
    { url: item.url, width: item.width, height: item.height, size: item.size },
  ]);
  item.renditions = rs;
  const best = rs[0];
  if (best) {
    item.url = best.url;
    if (best.width) item.width = best.width;
    if (best.height) item.height = best.height;
    if (best.size) item.size = best.size;
  }
  return item;
}

// Parse a JSON array that follows a key, tolerating backslash-escaped
// quotes (post-page inline JSON) via a normalized retry.
function parseArrayAfterKey(text, key) {
  const ki = text.indexOf(key);
  if (ki < 0) return null;
  const start = text.indexOf("[", ki + key.length);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) {
        const slice = text.slice(start, i + 1);
        try { return JSON.parse(slice); } catch { /* try normalized */ }
        try { return JSON.parse(slice.replace(/\\"/g, '"').replace(/\\\//g, "/")); } catch { return null; }
      }
    }
  }
  return null;
}

function renditionsFromText(text, kind) {
  if (kind === "video") {
    const vv = parseArrayAfterKey(text, "video_versions");
    if (Array.isArray(vv)) {
      return vv.filter((c) => c && c.url).map((c) => ({ url: c.url, width: c.width || null, height: c.height || null }));
    }
    return [];
  }
  const cands = parseArrayAfterKey(text, "candidates");
  if (Array.isArray(cands)) {
    return cands.filter((c) => c && c.url).map((c) => ({ url: c.url, width: c.width || null, height: c.height || null }));
  }
  const res = parseArrayAfterKey(text, "display_resources") || parseArrayAfterKey(text, "thumbnail_resources");
  if (Array.isArray(res)) {
    return res.filter((c) => c && c.src).map((c) => ({ url: c.src, width: c.config_width || null, height: c.config_height || null }));
  }
  return [];
}

function apiMediaToItems(item) {
  if (!item) return null;
  const one = (m) => {
    const imgCands = (m.image_versions2 && m.image_versions2.candidates) || [];
    const imgC = bestCandidate(imgCands);
    const thumb = imgC ? imgC.url : null;
    if (m.media_type === 2 || (Array.isArray(m.video_versions) && m.video_versions.length)) {
      const vv = bestCandidate(m.video_versions);
      if (vv) {
        const renditions = (m.video_versions || [])
          .filter((c) => c && c.url)
          .map((c) => ({ url: c.url, width: c.width || m.original_width || null, height: c.height || m.original_height || null }));
        return withRenditions({
          kind: "video",
          url: vv.url,
          thumb,
          width: vv.width || m.original_width || null,
          height: vv.height || m.original_height || null,
          size: null,
        }, renditions);
      }
      return null; // video without a video file: let another strategy try
    }
    if (imgC) {
      const renditions = imgCands
        .filter((c) => c && c.url)
        .map((c) => ({ url: c.url, width: c.width || null, height: c.height || null }));
      const item = withRenditions({
        kind: "image",
        url: imgC.url,
        thumb: imgC.url,
        width: imgC.width || m.original_width || null,
        height: imgC.height || m.original_height || null,
        size: null,
      }, renditions);
      item.thumb = item.url;
      return item;
    }
    return null;
  };
  let items = [];
  if (item.media_type === 8 && Array.isArray(item.carousel_media)) {
    items = item.carousel_media.map(one).filter(Boolean);
    if (items.length !== item.carousel_media.length) return null;
  } else {
    const single = one(item);
    if (single) items = [single];
  }
  if (!items.length) return null;
  return {
    items,
    caption: (item.caption && item.caption.text) || null,
    username: (item.user && item.user.username) || null,
  };
}

// Find a JSON object after a key by brace matching (string-aware).
function extractJsonAfterKey(text, key) {
  const ki = text.indexOf(key);
  if (ki < 0) return null;
  const start = text.indexOf("{", ki + key.length);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

// Newer post pages embed xdt_api__v1__media__shortcode__web_info inline.
function parseWebInfoInline(html) {
  const wi = extractJsonAfterKey(html, "xdt_api__v1__media__shortcode__web_info");
  if (wi && Array.isArray(wi.items) && wi.items[0]) return apiMediaToItems(wi.items[0]);
  return null;
}

// Caption/username/is-video from contextJSON even when the media itself
// is withheld (copyright-blocked embeds omit video_url but keep metadata).
function contextMeta(html) {
  const out = { isVideo: false, caption: null, username: null };
  const m = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  if (!m) return out;
  try {
    const ctx = JSON.parse(JSON.parse('"' + m[1] + '"'));
    const sm = ctx && ctx.gql_data && ctx.gql_data.shortcode_media;
    if (!sm) return out;
    out.isVideo = !!sm.is_video;
    out.username = (sm.owner && sm.owner.username) || null;
    const capEdges = sm.edge_media_to_caption && sm.edge_media_to_caption.edges;
    if (Array.isArray(capEdges) && capEdges[0] && capEdges[0].node) {
      out.caption = capEdges[0].node.text || null;
    }
  } catch { /* metadata is best-effort */ }
  return out;
}

// Dimensions in the raw HTML are backslash-escaped (\"dimensions\":{...}),
// so every quote in these patterns tolerates an optional backslash.
function dimsFromText(text) {
  const esc = '\\\\?"';
  const hw = new RegExp(
    esc + "dimensions" + esc + ":\\{" + esc + "height" + esc + ":(\\d+)," + esc + "width" + esc + ":(\\d+)"
  );
  let m = text.match(hw);
  if (m) return { height: Number(m[1]), width: Number(m[2]) };
  const wh = new RegExp(
    esc + "dimensions" + esc + ":\\{" + esc + "width" + esc + ":(\\d+)," + esc + "height" + esc + ":(\\d+)"
  );
  m = text.match(wh);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  const cfg = new RegExp(
    esc + "config_width" + esc + ":(\\d+)," + esc + "config_height" + esc + ":(\\d+)"
  );
  m = text.match(cfg);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return null;
}

function extractFromHtml(html) {
  const items = [];
  const seen = new Set();
  const add = (kind, url, thumb, dims, renditions) => {
    url = unescapeIg(url);
    if (!url || seen.has(url)) return;
    seen.add(url);
    items.push(withRenditions({
      kind,
      url,
      thumb: thumb ? unescapeIg(thumb) : null,
      width: dims ? dims.width : null,
      height: dims ? dims.height : null,
      size: null,
    }, renditions));
  };

  // Carousel children first (edge_sidecar_to_children edges carry both kinds)
  const sidecar = html.match(/edge_sidecar_to_children/);
  if (sidecar) {
    const tail = html.slice(sidecar.index);
    const chunks = tail.split(/\\?"node\\?":\{/).slice(1);
    for (const chunk of chunks) {
      const v = extractKeyUrl(chunk, "video_url", ".mp4");
      const d = extractKeyUrl(chunk, "display_url", "cdninstagram");
      const dims = dimsFromText(chunk);
      if (v) {
        const rs = renditionsFromText(chunk, "video");
        if (!rs.length) rs.push({ url: v, width: dims ? dims.width : null, height: dims ? dims.height : null });
        add("video", v, d, dims, rs);
      } else if (d) {
        const rs = renditionsFromText(chunk, "image");
        if (!rs.length) rs.push({ url: d, width: dims ? dims.width : null, height: dims ? dims.height : null });
        add("image", d, d, dims, rs);
      }
    }
    if (items.length) return items;
  }

  // Single video: video_versions (best first) or video_url
  const dims = dimsFromText(html);
  const vv = extractKeyUrl(html, "video_versions", ".mp4");
  const vu = extractKeyUrl(html, "video_url", ".mp4");
  const du = extractKeyUrl(html, "display_url", "cdninstagram");
  const ogVideo = pickMeta(html, "og:video") || pickMeta(html, "og:video:secure_url");
  const ogImageRaw = pickMeta(html, "og:image");
  // Only accept og:image when it is a real media file (CDN media path),
  // never the generic shell/logo image a login wall carries.
  const ogImage =
    ogImageRaw && /(cdninstagram|fbcdn)/.test(ogImageRaw) && ogImageRaw.includes("/v/t")
      ? ogImageRaw
      : null;

  const vrs = renditionsFromText(html, "video");
  const irs = renditionsFromText(html, "image");
  if (vv) add("video", vv, du || ogImage, dims, vrs.length ? vrs : [{ url: vv, width: dims ? dims.width : null, height: dims ? dims.height : null }]);
  else if (vu) add("video", vu, du || ogImage, dims, vrs.length ? vrs : [{ url: vu, width: dims ? dims.width : null, height: dims ? dims.height : null }]);
  else if (ogVideo) add("video", ogVideo, ogImage, dims, [{ url: ogVideo, width: dims ? dims.width : null, height: dims ? dims.height : null }]);
  else if (du) add("image", du, du, dims, irs.length ? irs : [{ url: du, width: dims ? dims.width : null, height: dims ? dims.height : null }]);
  else if (ogImage) add("image", ogImage, ogImage, dims, [{ url: ogImage, width: null, height: null }]);

  return items;
}

// The simple embed variant (PolarisEmbedSimple, contextJSON:null) renders
// media as plain HTML: <img class="EmbeddedMediaImage" srcset="..."> and
// <video> tags. Parse that markup directly. srcset candidates carry width
// descriptors; the largest uncropped candidate is the full-size file
// (cropped variants carry a "c0." stp prefix).
function decodeEntities(s) {
  return String(s || "")
    .replace(/&#0*64;/g, "@")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function bestSrcsetUrl(srcset, fallbackSrc) {
  const rs = srcsetRenditions(srcset, fallbackSrc);
  return rs.length ? rs[0].url : fallbackSrc || null;
}

// Every srcset candidate becomes a rendition (width from the descriptor;
// the probe fills true height/size). Cropped variants (stp=c0.) rank below
// an uncropped file of the same width.
function srcsetRenditions(srcset, fallbackSrc) {
  const out = [];
  if (srcset) {
    for (const part of srcset.split(",")) {
      const m = part.trim().match(/^(\S+)\s+(\d+)w$/);
      if (!m) continue;
      const url = decodeEntities(m[1]);
      const w = Number(m[2]);
      const cropped = /[?&]stp=c0\./.test(url);
      out.push({ url, width: w, height: null, score: w * 2 - (cropped ? 1 : 0) });
    }
  }
  if (!out.length && fallbackSrc) out.push({ url: decodeEntities(fallbackSrc), width: null, height: null, score: 0 });
  out.sort((a, b) => b.score - a.score);
  return out.map((r) => ({ url: r.url, width: r.width, height: r.height }));
}

function parseEmbedHtml(html) {
  const items = [];
  const seen = new Set();
  const addItem = (kind, url, thumb, renditions) => {
    url = decodeEntities(unescapeIg(url || ""));
    if (!url) return;
    const key = url.split("?")[0];
    if (seen.has(key)) return;
    seen.add(key);
    items.push(withRenditions({
      kind,
      url,
      thumb: thumb ? decodeEntities(unescapeIg(thumb)) : kind === "image" ? url : null,
      width: null,
      height: null,
      size: null,
    }, renditions));
  };

  // Videos: <video src/poster> or nested <source>
  const videoTags = html.match(/<video[^>]*>/gi) || [];
  for (const tag of videoTags) {
    const srcM = tag.match(/\ssrc=["']([^"']+)["']/i);
    const posterM = tag.match(/\sposter=["']([^"']+)["']/i);
    if (srcM && /(cdninstagram|fbcdn)/.test(srcM[1])) {
      addItem("video", srcM[1], posterM ? posterM[1] : null);
    }
  }
  if (!items.length) {
    const sourceTags = html.match(/<source[^>]*>/gi) || [];
    for (const tag of sourceTags) {
      const srcM = tag.match(/\ssrc=["']([^"']+)["']/i);
      if (srcM && /(cdninstagram|fbcdn)/.test(srcM[1]) && /\.mp4/.test(srcM[1])) {
        addItem("video", srcM[1], null);
      }
    }
  }

  // Images: EmbeddedMediaImage imgs (post media only — profile pics and
  // related-post thumbs do not carry this class).
  const imgTags = html.match(/<img[^>]*class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*>/gi) || [];
  for (const tag of imgTags) {
    const srcM = tag.match(/\ssrc=["']([^"']+)["']/i);
    const setM = tag.match(/\ssrcset=["']([^"']+)["']/i);
    const rs = srcsetRenditions(setM ? setM[1] : null, srcM ? srcM[1] : null)
      .filter((r) => /(cdninstagram|fbcdn)/.test(r.url));
    if (rs.length) addItem("image", rs[0].url, rs[0].url, rs);
  }

  if (!items.length) return null;

  let username = null;
  const altM = html.match(/Instagram post shared by (?:&#0*64;|@)([A-Za-z0-9._]+)/);
  if (altM) username = altM[1];
  if (!username) {
    const unM = html.match(/class=["'][^"']*UsernameText[^"']*["'][^>]*>([^<]+)</);
    if (unM) username = decodeEntities(unM[1]).trim().replace(/^@/, "") || null;
  }

  let caption = null;
  const capM = html.match(/<div[^>]*class=["'][^"']*\bCaption\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  if (capM) {
    let text = decodeEntities(capM[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (username && text.startsWith(username)) text = text.slice(username.length).trim();
    if (text) caption = text;
  }

  return { items, caption, username };
}

function extractCaption(html) {
  const m = html.match(
    /"edge_media_to_caption":\{"edges":\[\{"node":\{"text":"((?:[^"\\]|\\.)*)"/
  );
  if (m) {
    try {
      return JSON.parse('"' + m[1] + '"');
    } catch {
      return m[1];
    }
  }
  const desc = pickMeta(html, "og:description");
  if (desc) {
    const colon = desc.indexOf(": ");
    if (colon > -1 && colon < 120) return desc.slice(colon + 2).replace(/^"|"$/g, "");
  }
  return null;
}

function extractUsername(html, fallback) {
  const m = html.match(/"owner":\{"id":"\d+","username":"([^"]+)"/);
  if (m) return m[1];
  const m2 = html.match(/"username":"([A-Za-z0-9._]+)"/);
  if (m2) return m2[1];
  return fallback || null;
}

// --- story / highlight extraction (strict) ------------------------------
// Story pages for a fake or expired id still return a 200 shell carrying
// the account's profile picture. A profile-pic URL is never Story media:
// t51.2885-19 is the profile-pic CDN path, and the efg encode tag says
// "profile_pic" outright. Story extraction therefore demands story-grade
// signals (reels_media JSON, video_versions, image_versions2) and drops
// profile-pic items — a shell page yields STORY_GONE, never a fake save.
function isProfilePicUrl(url) {
  if (!url) return false;
  if (/\/t51\.2885-19\//.test(url)) return true;
  const m = url.match(/[?&]efg=([^&]+)/);
  if (m) {
    try {
      const decoded = atob(decodeURIComponent(m[1]));
      if (/profile_pic/.test(decoded)) return true;
    } catch { /* undecodable tag: fall through */ }
  }
  return false;
}

function storyItemsFromReelsMedia(html) {
  const arrays = [];
  const rm = extractJsonAfterKey(html, "xdt_api__v1__feed__reels_media");
  if (rm) {
    if (Array.isArray(rm.reels_media)) arrays.push(...rm.reels_media.map((r) => r && r.items).filter(Array.isArray));
    if (Array.isArray(rm.items)) arrays.push(rm.items);
  }
  const generic = parseArrayAfterKey(html, "reels_media");
  if (Array.isArray(generic)) {
    for (const entry of generic) {
      if (entry && Array.isArray(entry.items)) arrays.push(entry.items);
      else if (entry && (entry.media_type || entry.video_versions || entry.image_versions2)) arrays.push([entry]);
    }
  }
  const items = [];
  for (const arr of arrays) {
    for (const raw of arr) {
      const parsed = apiMediaToItems(raw);
      if (parsed) items.push(...parsed.items);
    }
  }
  return items.filter((it) => !isProfilePicUrl(it.url));
}

function extractStoryItems(html) {
  const structured = storyItemsFromReelsMedia(html);
  if (structured.length) return structured;
  const strongSignal =
    /video_versions|image_versions2|reels_media|xdt_api__v1__feed/.test(html) ||
    !!pickMeta(html, "og:video");
  if (!strongSignal) return [];
  return extractFromHtml(html).filter((it) => !isProfilePicUrl(it.url));
}

// --- wall / signal detection -------------------------------------------

function htmlHasMedia(html) {
  return (
    html.includes("contextJSON") ||
    html.includes("EmbeddedMediaImage") ||
    html.includes("video_versions") ||
    html.includes("video_url") ||
    html.includes("xdt_api__v1__media") ||
    html.includes("edge_sidecar_to_children") ||
    html.includes('property="og:video"') ||
    html.includes("property='og:video'")
  );
}

function isLoginWall(html, finalUrl) {
  if (finalUrl && /\/accounts\/login/.test(finalUrl)) return true;
  if (!html) return false;
  if (htmlHasMedia(html)) return false;
  if (html.includes('class="_9dls') || html.includes("class='_9dls")) return true;
  if (html.includes("loginForm") || html.includes('"checkpoint"')) return true;
  if (html.includes("/accounts/login/") && html.length > 100000) return true;
  return false;
}

// --- fetch helpers ------------------------------------------------------

// Read a response body inside the same budget as its headers: fetchT's
// abort only covers the wait for headers, so a stalled body gets its
// own race against whatever time the call has left.
async function readTextWithin(res, timeoutMs, startedAt) {
  const left = timeoutMs - (Date.now() - startedAt);
  if (left <= 0) throw new Error("budget exhausted before body read");
  return Promise.race([
    res.text(),
    sleep(left).then(() => { throw new Error("body read timed out"); }),
  ]);
}

async function fetchHtml(url, ua, timeoutMs = STRATEGY_TIMEOUT_MS) {
  const startedAt = Date.now();
  const res = await fetchT(url, {
    headers: htmlHeaders(ua),
    redirect: "follow",
    cf: { cacheTtl: 0 },
  }, timeoutMs);
  const finalUrl = res.url || url;
  if (!res.ok) return { status: res.status, html: null, finalUrl };
  const html = await readTextWithin(res, timeoutMs, startedAt);
  return { status: res.status, html, finalUrl };
}

async function fetchJson(url, options, timeoutMs = STRATEGY_TIMEOUT_MS) {
  const startedAt = Date.now();
  const res = await fetchT(url, { redirect: "follow", ...options }, timeoutMs);
  const text = await readTextWithin(res, timeoutMs, startedAt);
  let data = null;
  try {
    data = JSON.parse(text);
  } catch { /* non-JSON body: data stays null */ }
  return { status: res.status, ok: res.ok, data, text, finalUrl: res.url || url };
}

// --- strategies ---------------------------------------------------------

function resultFromParsed(parsed, fallbackUser, meta) {
  const items = parsed.items;
  return {
    type: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "photo",
    items,
    caption: parsed.caption || (meta && meta.caption) || null,
    username: parsed.username || (meta && meta.username) || fallbackUser || null,
  };
}

async function strategyHtmlPage(url, ua, sig, parsed) {
  const timeout = stratTimeout(sig);
  if (timeout <= 0) { sig.network = true; return null; }
  let page;
  try {
    page = await fetchHtml(url, ua, timeout);
  } catch {
    sig.network = true;
    return null;
  }
  sig.lastStatus = page.status;
  if (page.status === 404) { sig.saw404++; return null; }
  if (page.status === 429) { sig.saw429 = true; return null; }
  if (page.status === 401 || page.status === 403) { sig.sawForbidden = true; return null; }
  if (!page.html) return null;

  const meta = contextMeta(page.html);
  if (meta.isVideo) sig.knownVideo = true;
  if (!sig.metaCaption && meta.caption) sig.metaCaption = meta.caption;
  if (!sig.metaUser && meta.username) sig.metaUser = meta.username;

  // Extraction runs before wall classification: a page can carry shell
  // classes and still hold real media (og:image, simple-embed markup).
  // The wall verdict only applies when nothing could be extracted.
  const structured =
    parseContextMedia(page.html) || parseWebInfoInline(page.html) || parseEmbedHtml(page.html);
  if (structured) {
    return resultFromParsed(structured, parsed.username, {
      caption: sig.metaCaption,
      username: sig.metaUser,
    });
  }
  const items = extractFromHtml(page.html);
  if (items.length) {
    return {
      type: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "photo",
      items,
      caption: sig.metaCaption || extractCaption(page.html),
      username: sig.metaUser || extractUsername(page.html, parsed.username),
    };
  }
  if (isLoginWall(page.html, page.finalUrl)) { sig.sawWall = true; return null; }
  sig.parseMiss = true;
  return null;
}

const GQL_DOC_IDS = ["10015901848480474", "8845758582119845", "24368985919464652"];

async function strategyGraphQL(parsed, sig) {
  const referer = "https://www.instagram.com/p/" + parsed.code + "/";
  for (const docId of GQL_DOC_IDS) {
    const timeout = stratTimeout(sig);
    if (timeout <= 0) { sig.network = true; return null; }
    let out;
    try {
      const body = new URLSearchParams({
        doc_id: docId,
        variables: JSON.stringify({ shortcode: parsed.code }),
        fb_api_req_friendly_name: "PolarisPostRootQuery",
      });
      out = await fetchJson("https://www.instagram.com/api/graphql", {
        method: "POST",
        headers: {
          ...apiHeaders(DESKTOP_UA, referer),
          "Content-Type": "application/x-www-form-urlencoded",
          "X-FB-Friendly-Name": "PolarisPostRootQuery",
          Origin: "https://www.instagram.com",
        },
        body: body.toString(),
      }, timeout);
    } catch {
      sig.network = true;
      return null;
    }
    sig.lastStatus = out.status;
    if (out.status === 429) { sig.saw429 = true; return null; }
    if (!out.data) {
      // HTML shell instead of JSON: walled or wrong doc_id. One more
      // doc_id is worth trying; a wall stops the loop.
      if (isLoginWall(out.text, out.finalUrl)) { sig.sawWall = true; return null; }
      continue;
    }
    const d = out.data.data || {};
    const wi = d.xdt_api__v1__media__shortcode__web_info;
    if (wi && Array.isArray(wi.items) && wi.items[0]) {
      const parsedMedia = apiMediaToItems(wi.items[0]);
      if (parsedMedia) return resultFromParsed(parsedMedia, parsed.username, null);
    }
    if (d.shortcode_media) {
      const parsedMedia = parseShortcodeMedia(d.shortcode_media);
      if (parsedMedia) return resultFromParsed(parsedMedia, parsed.username, null);
    }
    if (out.data.errors) {
      const msg = JSON.stringify(out.data.errors);
      if (/not found|does not exist/i.test(msg)) sig.saw404++;
      // doc_id/persisted-query errors: try the next doc_id.
      continue;
    }
    sig.parseMiss = true;
    return null;
  }
  return null;
}

async function strategyMediaInfo(parsed, sig) {
  const mediaId = shortcodeToMediaId(parsed.code);
  if (!mediaId) return null;
  const timeout = stratTimeout(sig);
  if (timeout <= 0) { sig.network = true; return null; }
  let out;
  try {
    out = await fetchJson("https://i.instagram.com/api/v1/media/" + mediaId + "/info/", {
      headers: apiHeaders(IG_APP_UA, "https://www.instagram.com/p/" + parsed.code + "/"),
    }, timeout);
  } catch {
    sig.network = true;
    return null;
  }
  sig.lastStatus = out.status;
  if (out.status === 429 || out.status === 401) { sig.saw429 = true; return null; }
  if (out.status === 404) { sig.saw404++; return null; }
  if (out.data && Array.isArray(out.data.items) && out.data.items[0]) {
    const parsedMedia = apiMediaToItems(out.data.items[0]);
    if (parsedMedia) return resultFromParsed(parsedMedia, parsed.username, null);
  }
  if (out.data && out.data.status === "fail") sig.saw429 = true;
  return null;
}

async function strategyJsonA1(parsed, sig) {
  const timeout = stratTimeout(sig);
  if (timeout <= 0) { sig.network = true; return null; }
  let out;
  try {
    out = await fetchJson(
      "https://www.instagram.com/p/" + parsed.code + "/?__a=1&__d=dis",
      { headers: apiHeaders(DESKTOP_UA, "https://www.instagram.com/p/" + parsed.code + "/") },
      timeout
    );
  } catch {
    sig.network = true;
    return null;
  }
  sig.lastStatus = out.status;
  if (out.status === 429) { sig.saw429 = true; return null; }
  if (out.status === 404) { sig.saw404++; return null; }
  if (out.data) {
    const sm = out.data.graphql && out.data.graphql.shortcode_media;
    if (sm) {
      const parsedMedia = parseShortcodeMedia(sm);
      if (parsedMedia) return resultFromParsed(parsedMedia, parsed.username, null);
    }
    if (Array.isArray(out.data.items) && out.data.items[0]) {
      const parsedMedia = apiMediaToItems(out.data.items[0]);
      if (parsedMedia) return resultFromParsed(parsedMedia, parsed.username, null);
    }
  }
  return null;
}

// --- resolvers ----------------------------------------------------------

function newSignals() {
  return {
    saw404: 0,
    saw429: false,
    sawWall: false,
    sawForbidden: false,
    parseMiss: false,
    network: false,
    knownVideo: false,
    lastStatus: 0,
    metaCaption: null,
    metaUser: null,
    deadline: 0,
  };
}

function errorFromSignals(sig, notFoundCode) {
  // A genuine 404 from Instagram is strong evidence the media/profile
  // does not exist (throttling answers 429, not 404), so NOT_FOUND
  // outranks login-wall noise from sibling strategies (v25). The one
  // exception is a 403 (sawForbidden): an explicit access denial is a
  // genuine private signal, so a lone 404 beside a 403 still answers
  // LOGIN_WALL. The private message is therefore reserved for real
  // private signals — a wall/403 with no 404 evidence against it.
  if (sig.saw404 >= 2) return notFoundCode;
  if (sig.saw404 === 1 && !sig.sawForbidden) return notFoundCode;
  if (sig.saw429) return "RATE_LIMITED";
  if (sig.sawWall || sig.sawForbidden) return "LOGIN_WALL";
  if (sig.saw404 === 1) return notFoundCode;
  if (sig.network && !sig.parseMiss) return "UPSTREAM_ERROR";
  return "PARSE_FAILED";
}

// Fold one strategy's signals into the shared set (used after racing,
// where each strategy ran with its own signal object).
function mergeSignals(target, src) {
  target.saw404 += src.saw404;
  target.saw429 = target.saw429 || src.saw429;
  target.sawWall = target.sawWall || src.sawWall;
  target.sawForbidden = target.sawForbidden || src.sawForbidden;
  target.parseMiss = target.parseMiss || src.parseMiss;
  target.network = target.network || src.network;
  target.knownVideo = target.knownVideo || src.knownVideo;
  if (src.lastStatus) target.lastStatus = src.lastStatus;
  if (!target.metaCaption && src.metaCaption) target.metaCaption = src.metaCaption;
  if (!target.metaUser && src.metaUser) target.metaUser = src.metaUser;
  return target;
}

// Run strategy thunks concurrently (each gets a fresh signal object via
// make(i) returning {run, sig}). The first result passing isWin() wins
// immediately; results failing isWin() are held as fallbacks. Resolves
// { winner, fallback, sigs } once a winner appears or all settle.
function raceStrategies(makers, isWin) {
  return new Promise((resolve) => {
    const sigs = [];
    let fallback = null;
    let settled = 0;
    let done = false;
    const total = makers.length;
    if (!total) return resolve({ winner: null, fallback: null, sigs });
    makers.forEach((make, i) => {
      const { run, sig } = make(i);
      sigs[i] = sig;
      Promise.resolve()
        .then(run)
        .catch(() => null)
        .then((result) => {
          if (done) return;
          if (result && isWin(result, sig)) {
            done = true;
            resolve({ winner: result, fallback, sigs });
            return;
          }
          if (result && !fallback) fallback = result;
          settled++;
          if (settled >= total) {
            done = true;
            resolve({ winner: null, fallback, sigs });
          }
        });
    });
  });
}

async function resolvePost(parsed) {
  const sig = newSignals();
  sig.knownVideo = parsed.kind === "reel" || parsed.kind === "tv";
  sig.deadline = Date.now() + TOTAL_BUDGET_MS;
  const code = parsed.code;
  let photoFallback = null;

  // A photo-only result for a known video (copyright-blocked embed) is
  // held back: another strategy may still find the MP4.
  const isWin = (result, s) =>
    !(s.knownVideo && result.items.every((it) => it.kind === "image"));

  // Race phase: the three embed variants run concurrently; first real
  // success wins. Signals merge afterwards so the error taxonomy and
  // caption/username metadata keep every observation.
  const raceMakers = [
    (i) => { const s = newSignals(); s.knownVideo = sig.knownVideo; s.deadline = sig.deadline; return { sig: s, run: () => strategyHtmlPage("https://www.instagram.com/p/" + code + "/embed/captioned/", DESKTOP_UA, s, parsed) }; },
    (i) => { const s = newSignals(); s.knownVideo = sig.knownVideo; s.deadline = sig.deadline; return { sig: s, run: () => strategyHtmlPage("https://www.instagram.com/p/" + code + "/embed/captioned/", MOBILE_UA, s, parsed) }; },
    (i) => { const s = newSignals(); s.knownVideo = sig.knownVideo; s.deadline = sig.deadline; return { sig: s, run: () => strategyHtmlPage("https://www.instagram.com/p/" + code + "/embed/", DESKTOP_UA, s, parsed) }; },
  ];
  const raced = await raceStrategies(raceMakers, isWin);
  for (const s of raced.sigs) if (s) mergeSignals(sig, s);
  if (raced.winner) return raced.winner;
  if (raced.fallback) photoFallback = raced.fallback;

  // Sequential phase: post pages, then the JSON APIs. A 429 ends the
  // request immediately — Instagram is limiting this egress IP, more
  // attempts only burn the budget (the verdict is negative-cached by
  // the handler, so the next tap answers instantly).
  const strategies = [
    () => strategyHtmlPage("https://www.instagram.com/p/" + code + "/", DESKTOP_UA, sig, parsed),
    () => strategyHtmlPage("https://www.instagram.com/p/" + code + "/", MOBILE_UA, sig, parsed),
    () => strategyGraphQL(parsed, sig),
    () => strategyMediaInfo(parsed, sig),
    () => strategyJsonA1(parsed, sig),
  ];

  for (let i = 0; i < strategies.length; i++) {
    if (sig.saw429) break;
    if (budgetLeft(sig) <= 0) break;
    const result = await strategies[i]();
    if (!result) continue;
    if (!isWin(result, sig)) {
      if (!photoFallback) photoFallback = result;
      continue;
    }
    return result;
  }
  if (photoFallback) return photoFallback;
  const mediaError = errorFromSignals(sig, "NOT_FOUND");
  return {
    errorCode: mediaError,
    // LOGIN_WALL here means a genuine private signal survived the
    // NOT_FOUND priority above; flag it so the UI's private message
    // is tied to that signal, never to malformed-link noise.
    isPrivate: mediaError === "LOGIN_WALL" ? true : undefined,
    caption: sig.metaCaption || null,
    username: sig.metaUser || parsed.username || null,
  };
}

// --- profile posts grid -------------------------------------------------
// A grid post is a lightweight pointer: the UI fetches full media by
// shortcode on click (CDN URLs expire, so grid thumbs are display-only).
function gridPostFromNode(node) {
  if (!node || !node.shortcode) return null;
  const sidecar =
    node.edge_sidecar_to_children &&
    Array.isArray(node.edge_sidecar_to_children.edges)
      ? node.edge_sidecar_to_children.edges.length
      : 0;
  let thumb = null;
  const res = node.display_resources || node.thumbnail_resources;
  if (Array.isArray(res) && res.length) {
    const sorted = [...res].sort((a, b) => (a.config_width || 0) - (b.config_width || 0));
    thumb = sorted[0].src || null;
  }
  if (!thumb) thumb = node.display_url || node.thumbnail_src || null;
  let caption = null;
  const capEdges = node.edge_media_to_caption && node.edge_media_to_caption.edges;
  if (Array.isArray(capEdges) && capEdges[0] && capEdges[0].node) {
    caption = capEdges[0].node.text || null;
  }
  const dims = node.dimensions || {};
  return {
    code: node.shortcode,
    thumb,
    kind: sidecar > 1 ? "carousel" : node.is_video ? "video" : "image",
    slides: sidecar > 1 ? sidecar : 1,
    caption: caption ? caption.slice(0, 160) : null,
    width: dims.width || null,
    height: dims.height || null,
    takenAt: node.taken_at_timestamp || null,
  };
}

function postsFromTimeline(timeline) {
  if (!timeline || !Array.isArray(timeline.edges)) return { posts: [], pageInfo: null };
  const posts = timeline.edges.map((e) => gridPostFromNode(e && e.node)).filter(Boolean);
  return { posts, pageInfo: timeline.page_info || null };
}

// Merge post lists from several sources: dedupe by shortcode, keep the
// richest order (first source wins position), cap at 12.
function mergePosts(lists, cap = 12) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const p of list || []) {
      if (!p || seen.has(p.code)) continue;
      seen.add(p.code);
      out.push(p);
      if (out.length >= cap) return out;
    }
  }
  return out;
}

// HD profile-picture candidates from any user-shaped object
// (web_profile_info user, user-info user, embed context): every field
// that signs its own size, largest first by Instagram's own ordering.
function collectHdCandidates(user, add) {
  if (!user) return;
  if (user.hd_profile_pic_url_info && user.hd_profile_pic_url_info.url) add(user.hd_profile_pic_url_info.url);
  if (Array.isArray(user.hd_profile_pic_versions)) {
    for (const v of user.hd_profile_pic_versions) if (v && v.url) add(v.url);
  }
  if (user.profile_pic_url_hd) add(user.profile_pic_url_hd);
  if (user.profile_pic_url) add(user.profile_pic_url);
}

async function resolveProfile(parsed, deadlineTs) {
  const username = parsed.username;
  const sig = newSignals();
  sig.deadline = deadlineTs || Date.now() + TOTAL_BUDGET_MS;
  let pic = null;
  let apiPic = null;
  let sharedJar = null;
  let meta = {
    fullName: null, verified: false, followers: null, postsCount: null,
    isPrivate: null, hasPublicStory: false, userId: null,
  };
  const hdCandidates = [];
  const addHd = (u) => { if (u && !hdCandidates.includes(u)) hdCandidates.push(u); };
  let embedPosts = [];
  let apiPosts = [];
  let pageInfo = null;

  const picFromHtml = (html) => {
    const m = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
    if (m) {
      try {
        const ctx = JSON.parse(JSON.parse('"' + m[1] + '"'));
        const c = ctx && ctx.context;
        if (c) {
          if (c.profile_pic_url_hd) return c.profile_pic_url_hd;
          if (c.hd_profile_pic_url_info && c.hd_profile_pic_url_info.url) {
            return c.hd_profile_pic_url_info.url;
          }
          if (c.profile_pic_url) return c.profile_pic_url;
        }
      } catch { /* fall through to key scan */ }
    }
    return (
      extractKeyUrl(html, "profile_pic_url_hd", "cdninstagram") ||
      extractKeyUrl(html, "profile_pic_url", "cdninstagram") ||
      pickMeta(html, "og:image")
    );
  };

  // The profile embed context carries profile meta plus graphql_media:
  // the latest public posts as full shortcode_media nodes.
  const harvestEmbed = (html) => {
    const m = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
    if (!m) return;
    try {
      const ctx = JSON.parse(JSON.parse('"' + m[1] + '"'));
      const c = ctx && ctx.context;
      if (!c) return;
      if (c.full_name) meta.fullName = c.full_name;
      if (c.is_verified || c.verified) meta.verified = true;
      if (typeof c.followers_count === "number") meta.followers = c.followers_count;
      if (typeof c.posts_count === "number") meta.postsCount = c.posts_count;
      if (typeof c.is_private === "boolean") meta.isPrivate = c.is_private;
      if (c.has_public_story) meta.hasPublicStory = true;
      if (c.owner_id) meta.userId = String(c.owner_id);
      collectHdCandidates(c, addHd);
      if (Array.isArray(c.graphql_media)) {
        embedPosts = c.graphql_media
          .map((g) => gridPostFromNode(g && g.shortcode_media))
          .filter(Boolean);
      }
    } catch { /* meta is best-effort */ }
  };

  const tryPage = async (url, ua, s) => {
    const timeout = stratTimeout(s);
    if (timeout <= 0) { s.network = true; return null; }
    let page;
    try {
      page = await fetchHtml(url, ua, timeout);
    } catch {
      s.network = true;
      return null;
    }
    s.lastStatus = page.status;
    if (page.status === 404) { s.saw404++; return null; }
    if (page.status === 429) { s.saw429 = true; return null; }
    if (!page.html) return null;
    harvestEmbed(page.html);
    const p = picFromHtml(page.html);
    if (p) return p;
    if (isLoginWall(page.html, page.finalUrl)) { s.sawWall = true; return null; }
    return null;
  };

  // web_profile_info is the only anonymous source of a 12-post timeline
  // with a pagination cursor, the private flag, and HD profile-picture
  // URLs. It answers far more often with warmed session cookies, so it
  // runs in the first wave alongside the embeds instead of as a late
  // bonus call. It enriches rather than gates: the embed grid remains
  // the honest fallback when the API refuses.
  const applyProfileUser = (user) => {
    if (!apiPic) apiPic = user.profile_pic_url_hd || user.profile_pic_url || null;
    collectHdCandidates(user, addHd);
    if (user.full_name) meta.fullName = user.full_name;
    if (user.is_verified) meta.verified = true;
    if (typeof user.is_private === "boolean") meta.isPrivate = user.is_private;
    if (user.id) meta.userId = String(user.id);
    const fol = user.edge_followed_by && user.edge_followed_by.count;
    if (typeof fol === "number") meta.followers = fol;
    const conn =
      user.edge_owner_to_timeline_media ||
      user.xdt_api__v1__feed__user_timeline_graphql_connection ||
      null;
    const tl = postsFromTimeline(conn);
    if (tl.posts.length) apiPosts = tl.posts;
    if (tl.pageInfo) pageInfo = tl.pageInfo;
    if (conn && typeof conn.count === "number") meta.postsCount = conn.count;
  };

  const apiChain = async (s) => {
    sharedJar = await warmCookies(s);
    for (const ua of [DESKTOP_UA, MOBILE_UA]) {
      const timeout = stratTimeout(s);
      if (timeout <= 0) { s.network = true; return false; }
      let out;
      try {
        out = await fetchJson(
          "https://www.instagram.com/api/v1/users/web_profile_info/?username=" +
            encodeURIComponent(username),
          { headers: warmedApiHeaders(ua, "https://www.instagram.com/" + username + "/", sharedJar) },
          timeout
        );
      } catch {
        s.network = true;
        continue;
      }
      s.lastStatus = out.status;
      if (out.status === 429 || out.status === 401) { s.saw429 = true; return false; }
      if (out.status === 404) { s.saw404++; return false; }
      const user = out.data && out.data.data && out.data.data.user;
      if (user) {
        applyProfileUser(user);
        return true;
      }
      if (out.text && isLoginWall(out.text, out.finalUrl)) { s.sawWall = true; return false; }
    }
    return false;
  };

  // First wave, collected (not first-wins): both embed variants plus
  // the warmed API chain run concurrently and every result merges —
  // pic and meta from the embeds, posts/cursor/HD from the API.
  const waveSigs = [newSignals(), newSignals(), newSignals()];
  for (const s of waveSigs) s.deadline = sig.deadline;
  const [embedPicD, embedPicM] = await Promise.all([
    tryPage("https://www.instagram.com/" + username + "/embed/", DESKTOP_UA, waveSigs[0]).catch(() => null),
    tryPage("https://www.instagram.com/" + username + "/embed/", MOBILE_UA, waveSigs[1]).catch(() => null),
    apiChain(waveSigs[2]).catch(() => false),
  ]);
  for (const s of waveSigs) mergeSignals(sig, s);
  pic = embedPicD || embedPicM || apiPic || null;

  if (!pic && !sig.saw429) {
    for (const [url, ua] of [
      ["https://www.instagram.com/" + username + "/", DESKTOP_UA],
      ["https://www.instagram.com/" + username + "/", MOBILE_UA],
    ]) {
      if (sig.saw429 || budgetLeft(sig) <= 0) break;
      pic = await tryPage(url, ua, sig);
      if (pic) break;
    }
  }
  if (!pic) pic = apiPic;

  if (!pic) return { errorCode: errorFromSignals(sig, "PROFILE_NOT_FOUND") };

  // Cursor recovery: web_profile_info 429s unevenly per egress IP, but
  // the GraphQL timeline sometimes answers when it does not. When the
  // embed supplied a user id and no cursor yet, one GraphQL first page
  // can still unlock load-more (and refresh the grid to 12 posts).
  if (!pageInfo && meta.userId && budgetLeft(sig) > 1000) {
    const tl = await fetchTimelineGraphQL(meta.userId, "", username, sharedJar, sig);
    if (tl) {
      if (tl.posts.length) apiPosts = tl.posts;
      if (tl.pageInfo) pageInfo = tl.pageInfo;
    }
  }

  const posts = mergePosts([apiPosts, embedPosts], 12);
  const hasMore = !!(pageInfo && pageInfo.has_next_page && pageInfo.end_cursor);
  const profileFields = {
    type: "profile",
    caption: null,
    username,
    fullName: meta.fullName,
    verified: meta.verified,
    followers: meta.followers,
    postsCount: meta.postsCount,
    isPrivate: meta.isPrivate,
    hasPublicStory: meta.hasPublicStory,
    userId: meta.userId,
    posts,
    hasMore,
    cursor: hasMore ? pageInfo.end_cursor : null,
  };

  // DP at the largest truly-served size. The embed pic is usually the
  // 150px thumbnail (stp=dst-jpg_s150x150) and its signature binds that
  // size, so candidate URLs are gathered from every source that signs
  // its own size — web_profile_info's hd fields, the embed context, the
  // user-info API's hd_profile_pic_versions, and the s1080 swap — then
  // each candidate is probed (in parallel) and only probed-true sizes
  // are offered, largest first (honest labels).
  const picCandidates = [];
  const addCandidate = (u) => { if (u && !picCandidates.includes(u)) picCandidates.push(u); };
  addCandidate(pic);
  for (const u of hdCandidates) addCandidate(u);
  if (pic.includes("s150x150")) addCandidate(pic.replace("s150x150", "s1080x1080"));
  if (meta.userId && budgetLeft(sig) > 600) {
    try {
      const info = await fetchJson(
        "https://i.instagram.com/api/v1/users/" + meta.userId + "/info/",
        { headers: warmedApiHeaders(IG_APP_UA, "https://www.instagram.com/" + username + "/", sharedJar) },
        stratTimeout(sig)
      );
      const u = info.data && info.data.user;
      if (u) {
        collectHdCandidates(u, addCandidate);
        if (typeof u.is_private === "boolean" && meta.isPrivate === null) meta.isPrivate = u.is_private;
        if (u.full_name && !meta.fullName) meta.fullName = u.full_name;
        profileFields.isPrivate = meta.isPrivate;
        profileFields.fullName = meta.fullName;
      }
    } catch { /* enrichment only — the embed pic still serves */ }
  }
  const probedResults = await Promise.all(
    picCandidates.slice(0, 6).map(async (u) => {
      const probe = await probeMedia(u, "image");
      return probe && probe.width ? { url: u, width: probe.width, height: probe.height, size: probe.size } : null;
    })
  );
  const probedPics = probedResults.filter(Boolean);
  if (probedPics.length) {
    probedPics.sort((a, b) => b.width - a.width);
    const best = probedPics[0];
    return {
      ...profileFields,
      items: [withRenditions({
        kind: "image",
        url: best.url,
        thumb: best.url,
        width: best.width,
        height: best.height,
        size: best.size,
      }, probedPics)],
    };
  }
  return {
    ...profileFields,
    items: [withRenditions({ kind: "image", url: pic, thumb: pic, width: null, height: null, size: null }, [{ url: pic, width: null, height: null }])],
  };
}


// One GraphQL timeline page (first page when cursor is "", load-more
// otherwise). Shared by the profile resolver (cursor recovery when
// web_profile_info refuses but the embed supplied a user id) and the
// load-more resolver. Returns { posts, pageInfo } or null; signals
// record 429/wall so callers can stop spending budget.
async function fetchTimelineGraphQL(userId, cursor, username, jar, sig) {
  const referer = "https://www.instagram.com/" + username + "/";
  const attempts = [
    {
      doc_id: "7898261790222655",
      variables: JSON.stringify({ id: userId, first: 12, after: cursor }),
      fb_api_req_friendly_name: "PolarisProfilePostsQuery",
    },
    {
      query_hash: "003056d32c2554def87228bc3fd9668a",
      variables: JSON.stringify({ id: userId, first: 12, after: cursor }),
    },
  ];
  for (const body of attempts) {
    const timeout = stratTimeout(sig);
    if (timeout <= 0) { sig.network = true; return null; }
    let out;
    try {
      out = await fetchJson("https://www.instagram.com/api/graphql", {
        method: "POST",
        headers: {
          ...warmedApiHeaders(DESKTOP_UA, referer, jar),
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://www.instagram.com",
        },
        body: new URLSearchParams(body).toString(),
      }, timeout);
    } catch {
      sig.network = true;
      continue;
    }
    sig.lastStatus = out.status;
    if (out.status === 429) { sig.saw429 = true; return null; }
    if (!out.data) {
      if (isLoginWall(out.text, out.finalUrl)) { sig.sawWall = true; return null; }
      continue;
    }
    const d = out.data.data || {};
    const conn =
      d.xdt_api__v1__feed__user_timeline_graphql_connection ||
      (d.user && d.user.edge_owner_to_timeline_media);
    if (conn) {
      const tl = postsFromTimeline(conn);
      if (tl.posts.length) return tl;
    }
    if (out.data.errors) continue;
    sig.parseMiss = true;
  }
  return null;
}

// Load-more for the profile grid: GraphQL timeline with the cursor the
// profile API issued. Anonymous GraphQL is walled more often than not —
// failures return a coded error and the UI states the limit honestly.
async function resolveProfileMore(parsed, cursor, userId) {
  const sig = newSignals();
  sig.deadline = Date.now() + 6000;
  const referer = "https://www.instagram.com/" + parsed.username + "/";
  const jar = await warmCookies(sig);

  // The grid sends userId with the cursor; resolve it via
  // web_profile_info when a caller omitted it.
  if (!userId) {
    const timeout = stratTimeout(sig);
    if (timeout > 0) {
      try {
        const out = await fetchJson(
          "https://www.instagram.com/api/v1/users/web_profile_info/?username=" +
            encodeURIComponent(parsed.username),
          { headers: warmedApiHeaders(DESKTOP_UA, referer, jar) },
          timeout
        );
        sig.lastStatus = out.status;
        if (out.status === 429 || out.status === 401) sig.saw429 = true;
        const user = out.data && out.data.data && out.data.data.user;
        if (user && user.id) userId = String(user.id);
      } catch {
        sig.network = true;
      }
    }
    if (!userId) return { errorCode: errorFromSignals(sig, "PARSE_FAILED") };
  }

  const tl = await fetchTimelineGraphQL(userId, cursor, parsed.username, jar, sig);
  if (tl && tl.posts.length) {
    const hasMore = !!(tl.pageInfo && tl.pageInfo.has_next_page && tl.pageInfo.end_cursor);
    return {
      type: "profile-more",
      items: [],
      caption: null,
      username: parsed.username,
      posts: tl.posts,
      hasMore,
      cursor: hasMore ? tl.pageInfo.end_cursor : null,
    };
  }
  return { errorCode: errorFromSignals(sig, "PARSE_FAILED") };
}

async function resolveStory(parsed) {
  const sig = newSignals();
  sig.deadline = Date.now() + TOTAL_BUDGET_MS;
  const target =
    parsed.kind === "story"
      ? "https://www.instagram.com/stories/" + parsed.username + "/" + parsed.code + "/"
      : "https://www.instagram.com/stories/highlights/" + parsed.code + "/";

  const tryUa = async (ua, s) => {
    const timeout = stratTimeout(s);
    if (timeout <= 0) { s.network = true; return null; }
    let page;
    try {
      page = await fetchHtml(target, ua, timeout);
    } catch {
      s.network = true;
      return null;
    }
    s.lastStatus = page.status;
    if (page.status === 404) { s.saw404++; return null; }
    if (page.status === 429) { s.saw429 = true; return null; }
    if (!page.html) return null;
    // A bounce to the login page is the private-account signal; it
    // must be read before the redirect-away rule below.
    if (isLoginWall(page.html, page.finalUrl)) { s.sawWall = true; return null; }
    // A redirect away from /stories/ means the Story is gone (Instagram
    // bounces dead Story links to the profile or home shell).
    if (page.finalUrl && !/\/stories\//.test(page.finalUrl)) { s.parseMiss = true; return null; }
    const items = extractStoryItems(page.html);
    if (items.length) {
      return {
        type: "story",
        items,
        caption: null,
        username: extractUsername(page.html, parsed.username),
      };
    }
    if (isLoginWall(page.html, page.finalUrl)) { s.sawWall = true; return null; }
    s.parseMiss = true;
    return null;
  };

  // Desktop + mobile race: Story pages answer unevenly per UA.
  const raced = await raceStrategies(
    [
      () => { const s = newSignals(); s.deadline = sig.deadline; return { sig: s, run: () => tryUa(DESKTOP_UA, s) }; },
      () => { const s = newSignals(); s.deadline = sig.deadline; return { sig: s, run: () => tryUa(MOBILE_UA, s) }; },
    ],
    (result) => !!result
  );
  for (const s of raced.sigs) if (s) mergeSignals(sig, s);
  if (raced.winner) return raced.winner;
  if (raced.fallback) return raced.fallback;

  if (sig.saw429) return { errorCode: "RATE_LIMITED" };
  // A login wall on a Story/Highlight fetch is the private-account
  // signal: flag it so the UI shows the private reminder.
  return { errorCode: parsed.kind === "story" ? "STORY_GONE" : "HIGHLIGHT_GONE", isPrivate: sig.sawWall ? true : undefined };
}

// Username-only Story form (/stories/USER/): try the username Story page
// with the strict extractor; when Instagram does not serve Story files
// by username anonymously, fall back to the profile result flagged
// storyByUser so the UI can explain honestly and still offer the DP +
// posts grid. Never returns a profile picture dressed as a Story.
async function resolveStoryUser(parsed) {
  const sig = newSignals();
  sig.deadline = Date.now() + TOTAL_BUDGET_MS;
  const target = "https://www.instagram.com/stories/" + parsed.username + "/";
  const tryUa = async (ua, s) => {
    const timeout = stratTimeout(s);
    if (timeout <= 0) { s.network = true; return null; }
    let page;
    try {
      page = await fetchHtml(target, ua, timeout);
    } catch {
      s.network = true;
      return null;
    }
    s.lastStatus = page.status;
    if (page.status === 404) { s.saw404++; return null; }
    if (page.status === 429) { s.saw429 = true; return null; }
    if (!page.html) return null;
    const items = extractStoryItems(page.html);
    if (items.length) {
      return { type: "story", items, caption: null, username: parsed.username };
    }
    if (isLoginWall(page.html, page.finalUrl)) { s.sawWall = true; return null; }
    s.parseMiss = true;
    return null;
  };
  const raced = await raceStrategies(
    [
      () => { const s = newSignals(); s.deadline = sig.deadline; return { sig: s, run: () => tryUa(DESKTOP_UA, s) }; },
      () => { const s = newSignals(); s.deadline = sig.deadline; return { sig: s, run: () => tryUa(MOBILE_UA, s) }; },
    ],
    (result) => !!result
  );
  for (const s of raced.sigs) if (s) mergeSignals(sig, s);
  if (raced.winner) return raced.winner;
  const profile = await resolveProfile(
    { kind: "profile", code: null, username: parsed.username },
    Math.max(sig.deadline, Date.now() + 4000)
  );
  if (profile.errorCode) {
    return { errorCode: sig.saw429 ? "RATE_LIMITED" : profile.errorCode };
  }
  return { ...profile, storyByUser: true };
}

// --- media probing ------------------------------------------------------

// Read at most maxBytes from a response body, then cancel the rest.
async function readPrefix(res, maxBytes) {
  if (!res.body || !res.body.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  try { await reader.cancel(); } catch { /* already closed */ }
  const out = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - off);
    if (take <= 0) break;
    out.set(c.subarray(0, take), off);
    off += take;
  }
  return out;
}

function u32be(b, o) {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function u16be(b, o) {
  return (b[o] << 8) | b[o + 1];
}

// True pixel dimensions from the file header itself:
// MP4 tkhd box (video track), JPEG SOF marker, PNG IHDR chunk.
function probeDims(bytes, kind) {
  if (kind === "video") {
    for (let i = 4; i + 4 <= bytes.length; i++) {
      if (bytes[i] === 0x74 && bytes[i + 1] === 0x6b && bytes[i + 2] === 0x68 && bytes[i + 3] === 0x64) {
        const size = u32be(bytes, i - 4);
        if (size >= 20 && i - 4 + size <= bytes.length) {
          const w = Math.round(u32be(bytes, i - 4 + size - 8) / 65536);
          const h = Math.round(u32be(bytes, i - 4 + size - 4) / 65536);
          if (w > 0 && h > 0) return { width: w, height: h };
        }
      }
    }
    return null;
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 <= bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: u16be(bytes, i + 5), width: u16be(bytes, i + 7) };
      }
      const len = u16be(bytes, i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
    return null;
  }
  if (
    bytes.length > 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  return null;
}

// One Range request per file yields the true size (Content-Range total)
// and, from the header bytes, the true resolution. Best-effort: any
// failure leaves the Instagram-reported labels in place.
async function probeMedia(url, kind) {
  try {
    const startedAt = Date.now();
    const res = await fetchT(url, {
      headers: { ...htmlHeaders(DESKTOP_UA), Range: "bytes=0-262143" },
    }, 1500);
    if (!res.ok && res.status !== 206) return null;
    let size = null;
    const range = res.headers.get("Content-Range");
    if (range) {
      const total = range.split("/")[1];
      if (total && total !== "*") size = Number(total);
    }
    if (!size) {
      const len = res.headers.get("Content-Length");
      if (len && res.status === 200) size = Number(len);
    }
    const bytes = await Promise.race([
      readPrefix(res, 262144),
      sleep(Math.max(0, 1500 - (Date.now() - startedAt))).then(() => { throw new Error("probe body timed out"); }),
    ]);
    const dims = probeDims(bytes, kind);
    return {
      size,
      width: dims ? dims.width : null,
      height: dims ? dims.height : null,
    };
  } catch {
    return null;
  }
}

async function enrichSizes(items) {
  // Probes run through a concurrency gate with a global start budget:
  // a 20-slide carousel would otherwise fire ~80 Range requests at
  // once (Instagram's CDN throttles bursts into dropped sizes), while
  // an unbounded queue under throttling could stall for a minute.
  // Probes are ordered by rendition rank across items (every item's
  // best file first), so if the budget runs out the important labels
  // are already true and the rest keep their metadata labels.
  const startedAt = Date.now();
  const PROBE_BUDGET_MS = 3000;
  let active = 0;
  let probeAttempts = 0;
  let probeSuccesses = 0;
  const waiters = [];
  const gate = async (fn) => {
    if (active >= 12) await new Promise((r) => waiters.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = waiters.shift();
      if (next) next();
    }
  };
  for (const it of items) {
    if (!Array.isArray(it.renditions) || !it.renditions.length) {
      withRenditions(it, [{ url: it.url, width: it.width, height: it.height, size: it.size }]);
    }
  }
  const jobs = [];
  const maxRank = Math.min(4, Math.max(...items.map((it) => it.renditions.length), 0));
  for (let rank = 0; rank < maxRank; rank++) {
    for (const it of items) {
      const r = it.renditions[rank];
      if (!r) continue;
      jobs.push(() =>
        gate(async () => {
          if (Date.now() - startedAt > PROBE_BUDGET_MS) return; // keep metadata labels
          // Adaptive abort: if the first wave of probes all failed, the
          // CDN is refusing probe traffic — more attempts only add wait.
          if (probeAttempts >= 12 && probeSuccesses === 0) return;
          probeAttempts++;
          const probe = await probeMedia(r.url, it.kind);
          if (!probe) return;
          probeSuccesses++;
          if (probe.size) r.size = probe.size;
          if (probe.width && probe.height) {
            r.width = probe.width;
            r.height = probe.height;
          }
        })
      );
    }
  }
  await Promise.all(jobs.map((j) => j()));
  for (const it of items) {
    // Rebuild after probing: true dims can merge or reorder renditions.
    withRenditions(it, it.renditions);
    if (it.kind === "image") it.thumb = it.url;
  }
  return items;
}

// --- handlers -----------------------------------------------------------

export async function onRequestGet() {
  return json({ ok: true, service: "dlgenie", version: 22 });
}

async function resolveParsed(parsed) {
  if (parsed.kind === "profile") return resolveProfile(parsed);
  if (parsed.kind === "story-user") return resolveStoryUser(parsed);
  if (parsed.kind === "story" || parsed.kind === "highlight") return resolveStory(parsed);
  return resolvePost(parsed);
}

export async function handleFetch(request, ctx) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return json(
        { ok: false, error: "Send a JSON body with a url or username field.", code: "INVALID_URL", retryable: false },
        400
      );
    }
    // Server-side input normalization (the UI normalizes too, but the API
    // must not depend on it): strip a leading @ from usernames, accept a
    // bare username in the url field, and accept schemeless IG URLs.
    let parsed = null;
    const rawUser = body && typeof body.username === "string" ? body.username.trim().replace(/^@/, "") : "";
    if (/^[A-Za-z0-9._]{1,30}$/.test(rawUser)) {
      parsed = { kind: "profile", code: null, username: rawUser };
    } else {
      let rawUrl = body && typeof body.url === "string" ? body.url.trim() : "";
      const urlMatch = rawUrl.match(/https?:\/\/[^\s"'<>]+/i);
      if (urlMatch) rawUrl = urlMatch[0];
      if (/^(www\.|m\.)?instagram\.com\//i.test(rawUrl) || /^(instagr\.am|ig\.me)\//i.test(rawUrl)) {
        rawUrl = "https://" + rawUrl;
      }
      parsed = parseInstagramUrl(rawUrl);
      if (!parsed) {
        const bare = rawUrl.replace(/^@/, "");
        if (/^[A-Za-z0-9._]{1,30}$/.test(bare)) {
          parsed = { kind: "profile", code: null, username: bare };
        }
      }
    }
    if (!parsed) return fail("INVALID_URL");

    // Story-viewer pages: a bare username means "load the live Story
    // set", so route profile parses through the story-by-user resolver
    // (falls back to the profile result with an honest note).
    if (body && body.mode === "storyuser" && parsed.kind === "profile") {
      parsed = { kind: "story-user", code: null, username: parsed.username };
    }

    // Profile grid load-more: cursor pages are not cached (they are
    // cheap to re-ask and cursors go stale). userId rides along from
    // the grid; when a caller omits it, the resolver looks it up.
    const isMore =
      parsed.kind === "profile" &&
      body && typeof body.cursor === "string" && body.cursor &&
      (body.userId === undefined || (typeof body.userId === "string" && /^\d+$/.test(body.userId)));
    if (isMore) {
      const more = await resolveProfileMore(parsed, body.cursor, body.userId || null);
      if (more.errorCode) return fail(more.errorCode);
      return json({ ok: true, ...more });
    }

    const cacheKey = parsed.kind + ":" + (parsed.code || parsed.username);
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return json({ ok: true, ...hit.data });
    }
    const edgeHit = await edgeCacheGet(cacheKey);
    if (edgeHit) {
      cache.set(cacheKey, { at: Date.now(), data: edgeHit.data });
      const res = json({ ok: true, ...edgeHit.data });
      res.headers.set("X-IRG-Cache", edgeHit.stale ? "stale" : "hit");
      if (edgeHit.stale && ctx && typeof ctx.waitUntil === "function") {
        // Stale-while-revalidate: refresh in the background; only a
        // successful re-resolve replaces the stale entry.
        ctx.waitUntil(
          (async () => {
            const fresh = await resolveParsed(parsed);
            if (!fresh.errorCode) {
              fresh.items = await enrichSizes(fresh.items);
              cache.set(cacheKey, { at: Date.now(), data: fresh });
              await edgeCachePut(cacheKey, fresh);
            }
          })().catch(() => { /* stale entry keeps serving */ })
        );
      }
      return res;
    }

    // Negative cache: a coded failure from the last minute answers
    // immediately instead of re-running the strategy chain.
    const negHit = negCacheGet(cacheKey) || (await edgeNegGet(cacheKey));
    if (negHit) {
      if (body && body.mode === "caption" && negHit.caption) {
        return json({
          ok: true,
          type: "caption",
          items: [],
          caption: negHit.caption,
          username: negHit.username || parsed.username || null,
          partial: true,
        });
      }
      const res = fail(negHit.code);
      res.headers.set("X-IRG-Cache", "neg-hit");
      return res;
    }

    const data = await resolveParsed(parsed);

    if (data.errorCode) {
      if (NEGATIVE_CODES.has(data.errorCode)) {
        negCachePut(cacheKey, data.errorCode, data.caption, data.username || parsed.username);
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(edgeNegPut(cacheKey, data.errorCode, data.caption, data.username || parsed.username));
        } else {
          await edgeNegPut(cacheKey, data.errorCode, data.caption, data.username || parsed.username);
        }
      }
      // Caption tool: when media extraction fails but the caption was
      // readable (e.g. copyright-blocked video metadata), the caption
      // itself is still a successful answer for that tool.
      if (body && body.mode === "caption" && data.caption) {
        return json({
          ok: true,
          type: "caption",
          items: [],
          caption: data.caption,
          username: data.username || parsed.username || null,
          partial: true,
        });
      }
      return fail(data.errorCode, 200, { isPrivate: data.isPrivate });
    }
    data.items = await enrichSizes(data.items);
    cache.set(cacheKey, { at: Date.now(), data });
    negCache.delete(cacheKey);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(edgeCachePut(cacheKey, data));
      ctx.waitUntil(edgeNegDelete(cacheKey));
    } else {
      await edgeCachePut(cacheKey, data);
      await edgeNegDelete(cacheKey);
    }
    const res = json({ ok: true, ...data });
    res.headers.set("X-IRG-Cache", "miss");
    return res;
  } catch (err) {
    return fail("UPSTREAM_ERROR");
  }
}

export async function onRequestPost(context) {
  return handleFetch(context.request, context);
}
