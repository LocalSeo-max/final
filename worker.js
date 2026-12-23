// DL Genie — Worker entry (v22)
// Routes /api/* to the engine modules and everything else to the static
// assets binding. The engine logic lives in functions/api/ (shared with
// the Pages format); this file owns the serving layer:
//   - www -> apex 301 (combined with the canonical-path 301, one hop)
//   - canonical 301s: no-trailing-slash, *.html, /index.html
//   - staging noindex: HTML on any host other than dlgenie.com gets
//     X-Robots-Tag: noindex; /api/* is always noindex
//   - HTML validators: strong SHA-256 ETag + If-None-Match -> 304
//   - security headers: HSTS + CSP (inline-script hashes computed from
//     the served HTML, so theme/i18n/GA edits can never stale the CSP)
// /api/* always returns JSON, even on unexpected errors — the tool UI
// depends on it.

import { handleFetch } from "./functions/api/fetch.js";
import { handleDl } from "./functions/api/dl.js";

const APEX_HOST = "dlgenie.com";
const PROD_HOSTS = new Set(["dlgenie.com", "www.dlgenie.com"]);

const HSTS = "max-age=31536000; includeSubDomains";

// CSP notes (verified against app-v19.js + built pages, v22):
// - script-src hashes cover the inline theme script, the DLG_I18N
//   block, and the GA loader when enabled (computed per response).
// - cdnjs is required: app-v19.js loads lamejs (MP3) and JSZip (batch
//   ZIP) from cdnjs.cloudflare.com on demand.
// - googletagmanager serves gtag.js when GA is switched on at go-live;
//   google-analytics/analytics.google receive its beacons.
// - blob: covers download blobs (Save button), the re-encode <video>
//   source, and MediaRecorder output. No eval, no inline handlers.
// - style-src keeps 'unsafe-inline' for the few inline style attributes
//   in built pages (style="margin-top:..." in tool templates).
function buildCsp(scriptHashes) {
  const hashes = (scriptHashes || []).map((h) => "'sha256-" + h + "'").join(" ");
  return [
    "default-src 'self'",
    "script-src 'self' https://www.googletagmanager.com https://cdnjs.cloudflare.com" +
      (hashes ? " " + hashes : " 'unsafe-inline'"),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.cdninstagram.com https://*.fbcdn.net https://www.google-analytics.com https://www.googletagmanager.com",
    "media-src 'self' blob: https://*.cdninstagram.com https://*.fbcdn.net",
    "connect-src 'self' blob: https://*.cdninstagram.com https://*.fbcdn.net https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

function isStagingHost(hostname) {
  return !PROD_HOSTS.has(String(hostname || "").toLowerCase());
}

// Canonical-path 301 target (path + query), or null when the path is
// already canonical. Single hop by construction: *.html and
// */index.html resolve straight to the slashed clean path.
function canonicalRedirect(url) {
  const p = url.pathname;
  if (p === "/api" || p.startsWith("/api/")) return null;
  let target = null;
  if (p === "/index.html") {
    target = "/";
  } else if (p.endsWith("/index.html")) {
    target = p.slice(0, -"index.html".length);
  } else if (p.endsWith(".html")) {
    const base = p.slice(0, -".html".length);
    target = base.endsWith("/") ? base : base + "/";
  } else if (p !== "/" && !p.endsWith("/")) {
    const last = p.slice(p.lastIndexOf("/") + 1);
    if (!last.includes(".")) target = p + "/";
  }
  if (!target || target === p) return null;
  return target + url.search;
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  return String(ifNoneMatch)
    .split(",")
    .map((s) => s.trim())
    .some((p) => p === "*" || p.replace(/^W\//, "") === etag);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Base64(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  let bin = "";
  for (const b of new Uint8Array(digest)) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Hashes of the executable inline scripts in a page (theme, DLG_I18N,
// GA loader). JSON-LD data blocks are skipped: CSP script-src does not
// govern them. The build escapes "</" inside inline JSON, so a plain
// close-tag scan cannot end a script early.
async function inlineScriptHashes(html) {
  const hashes = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] || "";
    if (/\bsrc\s*=/.test(attrs)) continue;
    const typeM = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    if (typeM && !/^(text\/javascript|application\/javascript|module)$/i.test(typeM[1].trim())) continue;
    if (!m[2]) continue;
    hashes.push(await sha256Base64(m[2]));
  }
  return hashes;
}

// CSP is a pure function of the page bytes: memoize by ETag so repeat
// views skip the hashing pass. Bounded; isolates recycle anyway.
const cspMemo = new Map();
async function cspForHtml(html, etag) {
  const hit = cspMemo.get(etag);
  if (hit) return hit;
  let csp;
  try {
    csp = buildCsp(await inlineScriptHashes(html));
  } catch {
    csp = buildCsp([]); // hashing unavailable: 'unsafe-inline' fallback
  }
  if (cspMemo.size > 64) cspMemo.clear();
  cspMemo.set(etag, csp);
  return csp;
}

function securityHeaders() {
  return {
    "Strict-Transport-Security": HSTS,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

function redirect301(location) {
  return new Response(null, {
    status: 301,
    headers: { Location: location, ...securityHeaders() },
  });
}

function jsonError(message, code, status) {
  return new Response(
    JSON.stringify({ ok: false, error: message, code, retryable: true }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
        ...securityHeaders(),
      },
    }
  );
}

// /api/* post-processing: always noindex + HSTS. Cache-Control is left
// alone when the handler set one (/api/dl keeps private, max-age=300);
// otherwise API JSON is no-store.
function withApiHeaders(res) {
  const headers = new Headers(res.headers);
  headers.set("X-Robots-Tag", "noindex");
  for (const [k, v] of Object.entries(securityHeaders())) headers.set(k, v);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function serveAsset(request, env, url, forceStatus) {
  const host = url.hostname.toLowerCase();
  const isHead = request.method === "HEAD";
  // HEAD needs the body to compute the ETag; fetch as GET, strip later.
  const assetRequest = forceStatus
    ? new Request(new URL("/404.html", url), { method: "GET", headers: request.headers })
    : isHead
      ? new Request(request.url, { method: "GET", headers: request.headers })
      : request;
  const res = await env.ASSETS.fetch(assetRequest);

  // Belt and braces: the Worker 301s canonical paths before ASSETS, so
  // an assets 307 should never occur — normalize one if it slips past.
  if ((res.status === 307 || res.status === 308) && (request.method === "GET" || isHead)) {
    const loc = res.headers.get("Location");
    if (loc) return redirect301(loc);
  }

  const type = res.headers.get("Content-Type") || "";
  const isHtml = type.includes("text/html");
  if (!isHtml) {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(securityHeaders())) {
      if (!headers.has(k)) headers.set(k, v);
    }
    return new Response(isHead ? null : res.body, { status: res.status, statusText: res.statusText, headers });
  }

  const html = await res.text();
  const etag = '"' + (await sha256Hex(html)) + '"';
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(securityHeaders())) headers.set(k, v);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", await cspForHtml(html, etag));
  if (isStagingHost(host)) headers.set("X-Robots-Tag", "noindex");
  headers.delete("Content-Length"); // body is re-emitted; let runtime frame it

  if (!forceStatus && res.status === 200) {
    headers.set("ETag", etag);
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    if (etagMatches(request.headers.get("If-None-Match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
  }
  return new Response(isHead ? null : html, { status: forceStatus || res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const host = url.hostname.toLowerCase();

    // security.txt served from code (v38): the .well-known dotfolder can
    // be dropped by web uploads, so the file alone is not reliable.
    if (path === "/.well-known/security.txt") {
      return new Response(
        "Contact: mailto:dlgenie.com@gmail.com\n" +
        "Contact: https://dlgenie.com/contact/\n" +
        "Expires: 2027-12-21T00:00:00.000Z\n" +
        "Preferred-Languages: en\n" +
        "Canonical: https://dlgenie.com/.well-known/security.txt\n",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400", ...securityHeaders() } }
      );
    }

    // Removed in v22 (owner decision: no redirection). Every form of
    // the short alias answers the clean 404 directly — no 301 (the tool lives at /instagram-private-posts/)
    // hop into a dead URL.
    const bare = path.replace(/\/index\.html$/i, "").replace(/\.html$/i, "").replace(/\/$/, "");
    if (bare === "/private-posts") {
      return serveAsset(request, env, url, 404);
    }

    // www -> apex, combined with the canonical-path rule: one hop.
    if (host.startsWith("www.")) {
      const canon = canonicalRedirect(url);
      return redirect301("https://" + APEX_HOST + (canon || path + url.search));
    }

    if ((request.method === "GET" || request.method === "HEAD")) {
      const canon = canonicalRedirect(url);
      if (canon) return redirect301(canon);
    }

    try {
      if (path === "/api/fetch") {
        if (request.method === "GET" || request.method === "HEAD") {
          return withApiHeaders(
            new Response(
              JSON.stringify({ ok: true, service: "dlgenie", version: 39 }),
              { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }
            )
          );
        }
        if (request.method === "POST") {
          return withApiHeaders(await handleFetch(request, ctx));
        }
        return jsonError("Use POST with a JSON body, or GET for the health check.", "INVALID_URL", 405);
      }

      if (path === "/api/dl") {
        if (request.method === "GET" || request.method === "HEAD") {
          return withApiHeaders(await handleDl(request));
        }
        return jsonError("Use GET with a media URL.", "INVALID_URL", 405);
      }

      if (path.startsWith("/api/")) {
        return jsonError("That API route does not exist.", "NOT_FOUND", 404);
      }
    } catch (err) {
      return jsonError(
        "Something went wrong on the server. Wait a few seconds and try again.",
        "UPSTREAM_ERROR",
        502
      );
    }

    return serveAsset(request, env, url);
  },
};

// Exported for unit tests (tests-worker/); unused at runtime.
export { canonicalRedirect, isStagingHost, etagMatches, buildCsp, inlineScriptHashes, sha256Hex };
