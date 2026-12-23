// DL Genie — /api/dl (v19)
// Streams an Instagram CDN file back with Content-Disposition: attachment
// so the browser saves it instead of playing it. Restricted to Instagram
// CDN hosts so the endpoint cannot be used as an open proxy. Every
// failure returns a plain, honest message — never an uncaught throw.
// Range requests are forwarded to the CDN and 206 responses passed
// through, so large downloads can resume and previews can seek.

const ALLOWED_HOST_SUFFIXES = [".cdninstagram.com", ".fbcdn.net", ".instagram.com"];

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  "Referer": "https://www.instagram.com/",
};

function safeName(raw) {
  const cleaned = String(raw || "dlgenie")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "dlgenie";
}

function textError(message, status) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
  });
}

export async function handleDl(request) {
  try {
    const url = new URL(request.url);
    const target = url.searchParams.get("u");
    const name = safeName(url.searchParams.get("name"));

    if (!target) return textError("Missing u parameter.", 400);

    let media;
    try {
      media = new URL(target);
    } catch {
      return textError("Invalid media URL.", 400);
    }

    const host = media.hostname.toLowerCase();
    const allowed =
      media.protocol === "https:" &&
      ALLOWED_HOST_SUFFIXES.some((s) => host === s.slice(1) || host.endsWith(s));
    if (!allowed) {
      return textError("Only Instagram CDN files can be downloaded here.", 403);
    }

    // Forward Range (and its If-Range validator) so the CDN can answer
    // 206; HEAD probes upstream with HEAD instead of pulling the body.
    // Instagram's CDN ignores suffix ranges (bytes=-512 answers 200
    // with the full file), so translate a suffix range into an explicit
    // one via a HEAD lookup of the total size first.
    let range = request.headers.get("Range");
    const suffix = range && range.match(/^bytes=-(\d+)$/);
    if (suffix) {
      try {
        const headCtrl = new AbortController();
        const headTimer = setTimeout(() => headCtrl.abort(), 10000);
        try {
          const head = await fetch(media.toString(), {
            method: "HEAD",
            headers: BROWSER_HEADERS,
            redirect: "follow",
            signal: headCtrl.signal,
          });
          const total = Number(head.headers.get("Content-Length"));
          if (total > 0) {
            const start = Math.max(0, total - Number(suffix[1]));
            range = "bytes=" + start + "-";
          }
        } finally {
          clearTimeout(headTimer);
        }
      } catch { /* fall through with the original suffix range */ }
    }
    const upstreamHeaders = { ...BROWSER_HEADERS };
    if (range) upstreamHeaders.Range = range;
    const ifRange = request.headers.get("If-Range");
    if (ifRange) upstreamHeaders["If-Range"] = ifRange;

    // Time out only the connect phase; once headers arrive the stream
    // must be free to run to completion.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let upstream;
    try {
      upstream = await fetch(media.toString(), {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: upstreamHeaders,
        redirect: "follow",
        signal: ctrl.signal,
      });
    } catch {
      return textError(
        "The file could not be reached. Instagram CDN links expire — fetch the post again to get a fresh link.",
        502
      );
    } finally {
      clearTimeout(timer);
    }

    // Unsatisfiable range: pass the CDN's verdict through with its
    // Content-Range (bytes */<total>) so clients can recover.
    if (upstream.status === 416) {
      const headers = new Headers();
      headers.set("Content-Range", upstream.headers.get("Content-Range") || "bytes */*");
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", "private, max-age=300");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response("That byte range is not available for this file.", { status: 416, headers });
    }

    if ((!upstream.ok && upstream.status !== 206) || (!upstream.body && request.method !== "HEAD")) {
      return textError(
        "Instagram refused that file request. The link may have expired — fetch the post again to get a fresh link.",
        502
      );
    }

    const headers = new Headers();
    const type = upstream.headers.get("Content-Type");
    if (type) headers.set("Content-Type", type);
    const len = upstream.headers.get("Content-Length");
    if (len) headers.set("Content-Length", len);
    headers.set("Accept-Ranges", "bytes");
    if (upstream.status === 206) {
      const contentRange = upstream.headers.get("Content-Range");
      if (contentRange) headers.set("Content-Range", contentRange);
    }
    headers.set("Content-Disposition", 'attachment; filename="' + name + '"');
    headers.set("Cache-Control", "private, max-age=300");
    headers.set("X-Content-Type-Options", "nosniff");

    return new Response(upstream.body, { status: upstream.status === 206 ? 206 : 200, headers });
  } catch {
    return textError(
      "Something went wrong while preparing that download. Fetch the post again and retry.",
      502
    );
  }
}

export async function onRequestGet(context) {
  return handleDl(context.request);
}
