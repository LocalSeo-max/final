// DL Genie v38 build — generates the English-only static site.
// Zero-dependency Node. Run: node build.mjs [--strict]
// Sources: content/i18n/en.json, content/site-data.json,
//          content/guides/*.md, content/pages/*.md, content/blog/*.md
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SITE = "https://dlgenie.com";
const SITE_NAME = "DL Genie";
// ===== Go-live switches — edit ONLY these two lines, everything else is automatic =====
// 1) Google Analytics 4: paste your Measurement ID (looks like "G-ABC123XYZ").
//    Leave the placeholder as-is to keep Analytics OFF. One place controls the whole site:
//    pageviews on every page, tool_use + download_complete events, and the privacy-policy
//    Analytics disclosure all switch on together. Events send only the tool name and page
//    path — never a pasted link, username, or file.
const GA_ID = "G-XXXXXXXXXX";
// 2) Google Search Console: paste the verification code from the HTML-tag method
//    (the content="..." value only — or the whole tag wrapped in 'single quotes').
//    Leave empty to keep it off.
const GSC_VERIFICATION = "";
const GA_ID_NORM = String(GA_ID).trim().toUpperCase();
const GA_ON = /^G-[A-Z0-9]{6,20}$/.test(GA_ID_NORM) && !/^G-X+$/.test(GA_ID_NORM);
const GA_SNIPPET = GA_ON
  ? `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID_NORM}');window.addEventListener('load',function(){var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=${GA_ID_NORM}';document.head.appendChild(s);});function dlgTool(){var d=document.querySelector('.downloader[data-tool]');if(d)return d.getAttribute('data-tool')||'video';if(document.querySelector('.batch-downloader'))return 'batch';return 'site';}document.addEventListener('submit',function(e){var f=e.target;if(!f||!f.closest)return;var host=f.closest('.downloader,.batch-downloader,.sticky-bar');if(!host)return;var inp=f.querySelector('input[type="url"],textarea');if(inp&&!inp.value.trim())return;gtag('event','tool_use',{tool:dlgTool(),page_path:location.pathname});},true);document.addEventListener('irg:saved',function(){gtag('event','download_complete',{tool:dlgTool(),page_path:location.pathname});});</script>\n`
  : "";
const GSC_CODE = (() => {
  const raw = String(GSC_VERIFICATION).trim();
  const m = raw.match(/content=["']([^"']+)["']/);
  const code = (m ? m[1] : raw).trim();
  return /^[A-Za-z0-9_-]{20,100}$/.test(code) ? code : "";
})();
const GSC_META = GSC_CODE ? `<meta name="google-site-verification" content="${GSC_CODE}">\n` : "";
const GA_PRIVACY_HTML = GA_ON
  ? `\n      <h2>Analytics</h2>\n      <p>DL Genie uses Google Analytics 4 to understand, in aggregate, which pages and tools are used. Google Analytics sets first-party cookies (such as <code>_ga</code>) and records page visits, the tool used, and whether a download completed. A link you paste, a username you enter, and the media you download are never sent to Google Analytics. You can block these cookies in your browser settings or with Google's Analytics opt-out browser add-on; the tools work the same either way.</p>`
  : "";
const BUILD_DATE = "2026-12-21";
const STRICT = process.argv.includes("--strict");
const INDEXNOW_KEY = "dlg3614b18328b2356edf6347c69bb7798b";

const LANGS = [
  { code: "en", name: "English", locale: "en_US", dir: "ltr" },
];
const LANG_CODES = LANGS.map((l) => l.code);
const MONTHS = {
  en: ["January","February","March","April","May","June","July","August","September","October","November","December"],
};

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const readJson = (p) => JSON.parse(read(p));
const exists = (p) => existsSync(join(ROOT, p));
function write(p, content) {
  const full = join(ROOT, p);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

const site = readJson("content/site-data.json");
const DEEP = exists("content/tool-deep.json") ? readJson("content/tool-deep.json") : {};
const EN = readJson("content/i18n/en.json");
const LOCALES = { en: EN };
const warnings = [];
for (const code of LANG_CODES) {
  if (code === "en") continue;
  const p = `content/i18n/${code}.json`;
  if (exists(p)) LOCALES[code] = readJson(p);
  else warnings.push(`missing locale file ${p}`);
}
function keyDiff(a, b, path = "", out = []) {
  if (typeof a !== typeof b || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    if (JSON.stringify(a) !== undefined && typeof a === "object") out.push(path);
    return out;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push(`${path}[len ${b.length}!=${a.length}]`);
    a.forEach((v, i) => keyDiff(v, b[i], `${path}[${i}]`, out));
  } else if (typeof a === "object") {
    for (const k of Object.keys(a)) {
      if (!(k in b)) out.push(`${path}.${k}`);
      else keyDiff(a[k], b[k], `${path}.${k}`, out);
    }
  }
  return out;
}
for (const code of LANG_CODES) {
  if (code === "en" || !LOCALES[code]) continue;
  const diff = keyDiff(EN, LOCALES[code]);
  if (diff.length) warnings.push(`${code}: ${diff.length} missing/mismatched keys (first: ${diff.slice(0, 5).join(", ")})`);
}
if (STRICT && warnings.length) {
  console.error("STRICT BUILD FAILED:\n" + warnings.join("\n"));
  process.exit(1);
}

/* ---- Feature-card pairing gate (v25) ----
   Every .feat body must match its own heading's anchor set
   (content/feat-anchors.json) and must not match a neighbouring
   heading better (rotation detector). Any failure aborts the build,
   so a rotated card can never ship again. */
const FEAT_ANCHORS = readJson("content/feat-anchors.json");
function featScore(body, anchors) {
  const b = String(body || "").toLowerCase();
  return (anchors || []).filter((a) => b.includes(a)).length;
}
function checkFeatPairing() {
  const problems = [];
  let total = 0;
  const pages = { home: EN.home.feats || [] };
  for (const slug of Object.keys(EN.tools)) pages[slug] = EN.tools[slug].feats || [];
  for (const [page, feats] of Object.entries(pages)) {
    feats.forEach((f, i) => {
      total++;
      const own = featScore(f.p, FEAT_ANCHORS[f.h]);
      let neigh = 0, neighH = "";
      feats.forEach((g, j) => {
        if (j === i) return;
        const s = featScore(f.p, FEAT_ANCHORS[g.h]);
        if (s > neigh) { neigh = s; neighH = g.h; }
      });
      if (!FEAT_ANCHORS[f.h]) problems.push(`${page}: heading "${f.h}" has no anchor set`);
      else if (own === 0) problems.push(`${page}: "${f.h}" body matches no anchor`);
      else if (neigh > own) problems.push(`${page}: "${f.h}" body matches neighbour "${neighH}" better (${neigh} > ${own}) — rotated`);
    });
  }
  return { total, problems };
}
const FEAT_GATE = checkFeatPairing();
if (FEAT_GATE.problems.length) {
  console.error(`FEAT PAIRING GATE FAILED (${FEAT_GATE.problems.length}):\n` + FEAT_GATE.problems.join("\n"));
  process.exit(1);
}
console.log(`feat pairing: ${FEAT_GATE.total}/${FEAT_GATE.total} aligned, 0 rotated`);
function L(lang) { return LOCALES[lang] || EN; }
function t(lang, path) {
  let cur = L(lang);
  for (const part of path.split(".")) { if (cur == null) break; cur = cur[part]; }
  if (cur === undefined) {
    let en = EN;
    for (const part of path.split(".")) { if (en == null) break; en = en[part]; }
    return en;
  }
  return cur;
}
function fill(str, vars) {
  return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}
function url(lang, path) { return lang === "en" ? path : `/${lang}${path}`; }
function absUrl(lang, path) { return SITE + url(lang, path); }

function escapeHtml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function escapeAttr(s) { return escapeHtml(s).replace(/"/g, "&quot;"); }
function escapeXml(s) { return escapeHtml(s).replace(/"/g, "&quot;").replace(/'/g, "&apos;"); }
function slugify(text) {
  const s = String(text).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  return s;
}
function stripInline(text) {
  return String(text).replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1").replace(/[*_~]{1,3}/g, "").trim();
}
function parseDateParts(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  if (!m) return null;
  return { y: +m[1], mo: +m[2], da: +m[3] };
}
function formatDate(lang, d) {
  const p = parseDateParts(d);
  if (!p) return d;
  return `${p.da} ${MONTHS.en[p.mo - 1]} ${p.y}`;
}
function rfc822(d) {
  const p = parseDateParts(d);
  return new Date(Date.UTC(p.y, p.mo - 1, p.da, 12, 0, 0)).toUTCString();
}
function wordCount(md) {
  const text = String(md).replace(/```[\s\S]*?```/g, " ").replace(/!\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, " $1 ").replace(/[#>*`~|_-]+/g, " ");
  return text.split(/\s+/).filter(Boolean).length;
}
function readMins(lang, md) {
  const per = 200;
  return Math.max(1, Math.round(wordCount(md) / per));
}
function jsonLdScript(obj) {
  return `<script type="application/ld+json">\n${JSON.stringify(obj, null, 1).replace(/<\//g, "<\\/")}\n</script>`;
}

/* ---------------- markdown renderer (localized links + images) ---------------- */

const IMG_DIMS = {};
/* Image folders: assets/img is split into blog/ tool/ deep/ guide/
   subfolders, each under GitHub's 100-file web-upload limit. */
const imgDir = (f) => f.startsWith("blog-") ? "blog" : f.startsWith("tool-") ? "tool" : f.startsWith("deep-") ? "deep" : "guide";
const imgPath = (f) => `/assets/img/${imgDir(f)}/${f}`;
for (const [slug, f] of Object.entries(site.images.guides)) IMG_DIMS[imgPath(f)] = [1200, 630];
for (const [slug, f] of Object.entries(site.images.posts)) IMG_DIMS[imgPath(f)] = [1200, 630];
for (const [slug, f] of Object.entries(site.images.tools)) IMG_DIMS[imgPath(f)] = [800, 600];
IMG_DIMS[imgPath("quality-compare.webp")] = [1200, 675];
IMG_DIMS[imgPath("carousel-slides.webp")] = [1200, 675];
IMG_DIMS[imgPath("iphone-files.webp")] = [1200, 675];
IMG_DIMS[imgPath("home-routing-diagram.webp")] = [1000, 620];
for (const [slug, f] of Object.entries(site.images.pages || {})) IMG_DIMS[imgPath(f)] = [1200, 630];
for (const d of Object.values(DEEP)) if (d && d.image && d.image.file) IMG_DIMS[imgPath(d.image.file)] = [1000, 620];
function srcsetFor(src) {
  if (!src || !src.endsWith(".webp")) return "";
  const dims = IMG_DIMS[src] || [1200, 675];
  const base = src.replace(/\.webp$/, "");
  const widths = dims[0] >= 1000 ? [480, 800, dims[0]] : dims[0] === 800 ? [400, 800] : [dims[0]];
  const parts = [];
  for (const w of widths) {
    const cand = w === dims[0] ? src : `${base}-${w}.webp`;
    if (exists(cand.slice(1))) parts.push(`${cand} ${w}w`);
  }
  return parts.length > 1 ? parts.join(", ") : "";
}
function srcsetAttr(src, sizes) {
  const ss = srcsetFor(src);
  return ss ? ` srcset="${ss}" sizes="${sizes}"` : "";
}

function stepsDiagram(lang) {
  const steps = t(lang, "home.steps");
  const icons = [
    "M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z",
    "M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z",
    "M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  ];
  const cells = steps.map((s, i) => `
    <div class="sd-step"><span class="sd-num">${i + 1}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i]}"/></svg><span class="sd-label">${escapeHtml(s.h)}</span></div>`).join('<span class="sd-arrow" aria-hidden="true">→</span>');
  return `<figure class="steps-diagram" role="img" aria-label="${escapeAttr(t(lang, "alts.stepsDiagram"))}">${cells}</figure>\n`;
}

function renderInline(text, lang) {
  const codes = [];
  text = String(text).replace(/`([^`]+)`/g, (m, c) => {
    codes.push("<code>" + escapeHtml(c) + "</code>");
    return "\u0001" + (codes.length - 1) + "\u0001";
  });
  text = escapeHtml(text);
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, alt, src) => {
    if (src === "steps-diagram") return "\u0002STEPS\u0002";
    const dims = IMG_DIMS[src] || [1200, 675];
    return `<img src="${src}"${srcsetAttr(src, "(max-width: 860px) 92vw, 760px")} alt="${alt.replace(/"/g, "&quot;")}" width="${dims[0]}" height="${dims[1]}" loading="lazy" decoding="async">`;
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, txt, href) => {
    let h = href;
    const ext = /^https?:\/\//i.test(h) && !h.startsWith(SITE);
    if (h.startsWith("/") && !h.startsWith("/assets/") && !h.startsWith("/api/")) h = url(lang, h);
    return `<a href="${h.replace(/"/g, "&quot;")}"${ext ? ' target="_blank" rel="noopener"' : ""}>${txt}</a>`;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  text = text.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  text = text.replace(/(^|[^A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g, "$1<em>$2</em>");
  text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  text = text.replace(/\u0001(\d+)\u0001/g, (m, i) => codes[+i]);
  return text;
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}
function isTableSeparator(line) {
  if (!line || !line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c));
}
function renderTable(headerLine, sepLine, rows, lang) {
  const head = splitRow(headerLine);
  const aligns = splitRow(sepLine).map((c) => {
    const l = c.startsWith(":"), r = c.endsWith(":");
    return l && r ? "center" : r ? "right" : "";
  });
  const cell = (tag, text, i) => `<${tag}${aligns[i] ? ` style="text-align:${aligns[i]}"` : ""}>${renderInline(text, lang)}</${tag}>`;
  let html = '<div class="table-wrap"><table><thead><tr>';
  head.forEach((c, i) => { html += cell("th", c, i); });
  html += "</tr></thead><tbody>";
  for (const row of rows) {
    const cells = splitRow(row);
    html += "<tr>";
    head.forEach((_, i) => { html += cell("td", cells[i] || "", i); });
    html += "</tr>";
  }
  return html + "</tbody></table></div>\n";
}
function renderList(items, lang) {
  function build(start, baseIndent) {
    const ordered = items[start].ordered;
    const startNum = items[start].num;
    let html = ordered ? (startNum && startNum !== 1 ? `<ol start="${startNum}">` : "<ol>") : "<ul>";
    let j = start;
    while (j < items.length) {
      const it = items[j];
      if (it.indent !== baseIndent || it.ordered !== ordered) break;
      let li = "<li>" + renderInline(it.text, lang);
      j++;
      if (j < items.length && items[j].indent > baseIndent) {
        const child = build(j, items[j].indent);
        li += child.html;
        j = child.next;
      }
      li += "</li>";
      html += li;
    }
    html += ordered ? "</ol>" : "</ul>";
    return { html, next: j };
  }
  let out = "", idx = 0;
  while (idx < items.length) { const r = build(idx, items[idx].indent); out += r.html; idx = r.next; }
  return out + "\n";
}

function renderMarkdown(md, lang) {
  const lines = String(md).replace(/\r\n?/g, "\n").split("\n");
  const toc = [];
  const usedIds = new Set();
  let html = "";
  let i = 0;
  const isBlank = (l) => /^\s*$/.test(l);
  const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  function headingId(text) {
    let base = slugify(stripInline(text));
    if (!base) base = "s" + (usedIds.size + 1);
    let id = base, n = 2;
    while (usedIds.has(id)) id = base + "-" + n++;
    usedIds.add(id);
    return id;
  }
  function startsBlock(l, next) {
    if (/^#{1,6}\s+/.test(l)) return true;
    if (/^```/.test(l)) return true;
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) return true;
    if (/^\s{0,3}>/.test(l)) return true;
    if (listRe.test(l)) return true;
    if (l.includes("|") && isTableSeparator(next)) return true;
    if (/^!\[/.test(l.trim())) return true;
    return false;
  }
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const buf = []; i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      html += `<pre><code${fence[1] ? ` class="language-${escapeAttr(fence[1])}"` : ""}>${escapeHtml(buf.join("\n"))}</code></pre>\n`;
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const level = h[1].length === 1 ? 2 : Math.min(h[1].length, 6);
      const id = headingId(h[2]);
      if (level === 2 || level === 3) toc.push({ id, text: stripInline(h[2]), level });
      html += `<h${level} id="${id}">${renderInline(h[2], lang)}</h${level}>\n`;
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { html += "<hr>\n"; i++; continue; }
    if (/^!\[/.test(line.trim())) {
      const rendered = renderInline(line.trim(), lang);
      if (rendered.includes("\u0002STEPS\u0002")) html += stepsDiagram(lang);
      else html += `<figure class="article-figure">${rendered}</figure>\n`;
      i++;
      continue;
    }
    if (line.includes("|") && isTableSeparator(lines[i + 1])) {
      const headerLine = line, sepLine = lines[i + 1];
      const rows = []; i += 2;
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes("|")) { rows.push(lines[i]); i++; }
      html += renderTable(headerLine, sepLine, rows, lang);
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const buf = [];
      while (i < lines.length && (/^\s{0,3}>/.test(lines[i]) || (!isBlank(lines[i]) && buf.length && !startsBlock(lines[i], lines[i + 1])))) {
        buf.push(lines[i].replace(/^\s{0,3}>\s?/, "")); i++;
      }
      const paras = buf.join("\n").split(/\n\s*\n/).map((p) => p.replace(/\n/g, " ").trim()).filter(Boolean);
      html += "<blockquote>" + paras.map((p) => `<p>${renderInline(p, lang)}</p>`).join("") + "</blockquote>\n";
      continue;
    }
    if (listRe.test(line)) {
      const items = [];
      while (i < lines.length && !isBlank(lines[i])) {
        const m = lines[i].match(listRe);
        if (m) {
          items.push({ indent: m[1].replace(/\t/g, "  ").length, ordered: /\d/.test(m[2]), num: /\d/.test(m[2]) ? parseInt(m[2], 10) : null, text: m[3].trim() });
          i++;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
          items[items.length - 1].text += " " + lines[i].trim(); i++;
        } else break;
      }
      html += renderList(items, lang);
      continue;
    }
    const buf = [line.trim()]; i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i], lines[i + 1])) { buf.push(lines[i].trim()); i++; }
    html += `<p>${renderInline(buf.join(" "), lang)}</p>\n`;
  }
  return { html, toc };
}

/* ---------------- frontmatter (blog) ---------------- */

function parseFrontmatter(raw, file) {
  const m = raw.replace(/\r\n?/g, "\n").match(/^---\n([\s\S]*?)\n---[ \t]*\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing frontmatter block`);
  const fm = {}; const faqs = []; let inFaqs = false; let cur = null;
  for (const rawLine of m[1].split("\n")) {
    const line = rawLine.replace(/\s+$/, "");
    if (/^\s*$/.test(line)) continue;
    if (/^\s*#/.test(line) && !inFaqs) continue;
    if (inFaqs && /^Q:\s?/.test(line)) { cur = { q: line.replace(/^Q:\s?/, "").trim(), a: "" }; faqs.push(cur); continue; }
    if (inFaqs && /^A:\s?/.test(line) && cur) { cur.a = line.replace(/^A:\s?/, "").trim(); continue; }
    const keyMatch = line.match(/^([A-Za-z_]+):\s?(.*)$/);
    if (keyMatch && !/^\s/.test(line)) {
      const key = keyMatch[1]; const val = keyMatch[2].trim();
      inFaqs = key === "faqs";
      if (!inFaqs) fm[key] = val;
      continue;
    }
    if (inFaqs) {
      const q = line.match(/^Q:\s?(.*)$/); const a = line.match(/^A:\s?(.*)$/);
      if (q) { cur = { q: q[1].trim(), a: "" }; faqs.push(cur); }
      else if (a && cur) cur.a = a[1].trim();
      else if (cur && cur.a) cur.a += " " + line.trim();
    }
  }
  return { fm, faqs, body: m[2] };
}
function splitList(val) { return String(val || "").split(",").map((s) => s.trim()).filter(Boolean); }

/* ---------------- shared chrome ---------------- */

const THEME_SCRIPT = `<script>(function(){try{var t=localStorage.getItem("dlg_theme");if(t!=="dark"&&t!=="light"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.setAttribute("data-theme",t);}catch(e){}})();</script>`;
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const CHEV = svg("M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z");
const GLOBE = svg("M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95c-.32-1.25-.78-2.45-1.38-3.56 1.84.63 3.37 1.91 4.33 3.56zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2 0 .68.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56-1.84-.63-3.37-1.9-4.33-3.56zm2.95-8H5.08c.96-1.66 2.49-2.93 4.33-3.56C8.81 5.55 8.35 6.75 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zm2.34-4.96c.08-.66.14-1.32.14-2 0-.68-.06-1.35-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38zm.25 4.44c.6-1.11 1.06-2.31 1.38-3.56h2.95c-.96 1.65-2.49 2.93-4.33 3.56z");
const LOGO_MARK = `<img class="mark-img" src="/assets/favicon-v31.svg" alt="" aria-hidden="true" width="36" height="36">`;
const LINK_ICON = svg("M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z");
const PASTE_ICON = svg("M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z");
const DL_ICON = svg("M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z");
const RSS_ICON = svg("M4 4.44v2.83c7.03 0 12.73 5.7 12.73 12.73h2.83c0-8.59-6.97-15.56-15.56-15.56zm0 5.66v2.83c3.9 0 7.07 3.17 7.07 7.07h2.83c0-5.47-4.43-9.9-9.9-9.9zM6.18 15.64a2.18 2.18 0 1 0 0 4.36 2.18 2.18 0 0 0 0-4.36z");
const TRUST_ICONS = [
  "M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z",
  "M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z",
  "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
];
const LANG_META = Object.fromEntries(LANGS.map((l) => [l.code, l]));

// Page inventory. pageKey -> path (English, no lang prefix)
const TOOL_SLUGS = Object.keys(site.tools);
function pagePath(key) {
  if (key === "home") return "/";
  if (key.startsWith("tool:")) return `/${key.slice(5)}/`;
  if (key === "tools") return "/tools/";
  if (key === "guides") return "/guides/";
  if (key.startsWith("guide:")) return `/guides/${key.slice(6)}/`;
  if (key === "blog") return "/blog/";
  if (key.startsWith("post:")) return `/blog/${key.slice(5)}/`;
  if (key.startsWith("page:")) return `/${key.slice(5)}/`;
  throw new Error("unknown pageKey " + key);
}

// Posts per language (translation availability)
const POSTS = {}; // slug -> { en: parsed, langs: {code: parsed} }
for (const f of readdirSync(join(ROOT, "content/blog"))) {
  if (!f.endsWith(".md") || f.startsWith("_")) continue;
  const slug = f.replace(/\.md$/, "");
  POSTS[slug] = { langs: { en: parseFrontmatter(read(`content/blog/${f}`), f) } };
}
const POST_SLUGS = Object.keys(POSTS).sort((a, b) =>
  (POSTS[b].langs.en.fm.date || "").localeCompare(POSTS[a].langs.en.fm.date || ""));

function existingLangs(key) {
  if (key.startsWith("post:")) return Object.keys(POSTS[key.slice(5)].langs);
  return LANG_CODES;
}
function alternates(key) {
  return []; // single-language site: canonical only, no hreflang
}

function headHtml({ lang, key, title, meta, ogType = "website", image = null, jsonLd = [], preload = null, preloadSrcset = "", preloadSizes = "", rss = false }) {
  const path = pagePath(key);
  const canonical = absUrl(lang, path);
  // og:image ships as JPG: social crawlers handle JPG most reliably,
  // while page <img> tags keep the lighter WebP files.
  const img = (image || SITE + "/assets/og-image-v15.jpg").replace(/\.webp$/, "-og.jpg");
  const ogDims = IMG_DIMS[(image || "/assets/og-image-v15.jpg").replace(SITE, "")] || [1200, 630];
  const alts = "";
  const ogAlts = "";
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeAttr(meta)}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="index,follow">
<meta name="theme-color" content="#070B1A">
${THEME_SCRIPT}
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="/assets/favicon-v31.svg">
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96-v31.png">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48-v31.png">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32-v31.png">
<link rel="icon" type="image/png" sizes="16x16" href="/assets/favicon-16-v31.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon-v31.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="/assets/style-v24.css">
${GSC_META}${GA_SNIPPET}${preload ? `<link rel="preload" as="image" href="${preload}"${preloadSrcset ? ` imagesrcset="${preloadSrcset}" imagesizes="${preloadSizes}"` : ""} fetchpriority="high">\n` : ""}${rss ? `<link rel="alternate" type="application/rss+xml" title="${escapeAttr(SITE_NAME)}" href="${url(lang, "/rss.xml")}">\n` : ""}<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="${LANG_META[lang].locale}">
<meta property="og:title" content="${escapeAttr(title)}">
<meta property="og:description" content="${escapeAttr(meta)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="${ogDims[0]}">
<meta property="og:image:height" content="${ogDims[1]}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeAttr(title)}">
<meta name="twitter:description" content="${escapeAttr(meta)}">
<meta name="twitter:image" content="${img}">
${jsonLd.map(jsonLdScript).join("\n")}`;
}

function i18nScript(lang, key) {
  const ui = t(lang, "ui");
  const path = pagePath(key);
  const data = {
    lang, dir: LANG_META[lang].dir,
    smart: ui.smart, errors: t(lang, "errors"), v8: t(lang, "v8"),
    common: { minRead: ui.common.minRead, showing: ui.common.showing, copied: ui.smart.copied },
    themeWords: { light: t(lang, "ui.nav.themeLight"), dark: t(lang, "ui.nav.themeDark") },
  };
  return `<script>window.DLG_I18N=${JSON.stringify(data).replace(/<\//g, "<\\/")};</script>
<script src="/assets/app-v23.js" defer></script>`;
}

function headerHtml(lang, key) {
  const nav = t(lang, "ui.nav");
  const toolNav = t(lang, "ui.toolNav");
  const path = pagePath(key);
  const drops = site.navGroups.map((g) => `
      <div class="drop" data-drop>
        <button class="drop-btn" type="button" aria-expanded="false" aria-haspopup="true">${escapeHtml(nav[g.key])} <span class="chev">${CHEV}</span></button>
        <div class="drop-menu" role="menu">
${g.tools.map((s) => `          <a href="${url(lang, pagePath("tool:" + s))}" role="menuitem">${svg(site.tools[s].icon)}<span>${escapeHtml(toolNav[s])}</span></a>`).join("\n")}${g.key === "more" ? `\n          <a class="drop-all" href="${url(lang, pagePath("tools"))}" role="menuitem"><span>${escapeHtml(nav.allTools)} →</span></a>` : ""}
        </div>
      </div>`).join("");
  return `<header class="site">
  <div class="container header-in">
    <a class="logo" href="${url(lang, "/")}" aria-label="DL Genie ${escapeAttr(nav.home)}"><span class="mark">${LOGO_MARK}</span>DL <em>Genie</em></a>
    <nav class="main" aria-label="Main">${drops}
      <a class="nav-link" href="${url(lang, pagePath("guides"))}">${escapeHtml(nav.guides)}</a>
      <a class="nav-link" href="${url(lang, pagePath("blog"))}">${escapeHtml(nav.blog)}</a>
      <a class="nav-link nav-wide" href="${url(lang, pagePath("page:how-it-works"))}">${escapeHtml(nav.howItWorks)}</a>
    </nav>
    <button class="icon-btn theme-btn" id="theme-toggle" data-theme-toggle type="button" aria-label="${escapeAttr(nav.themeToggle)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.4 5.4 0 0 1-5.4-5.4c0-1.81 1.02-3.41 2.52-4.21C12.92 3.06 12.46 3 12 3z"/></svg></button>
    <button class="burger" type="button" aria-label="${escapeAttr(nav.menu)}" aria-expanded="false"><span class="burger-line"></span><span class="burger-line"></span><span class="burger-line"></span></button>
  </div>
</header>
<div class="tool-strip" role="navigation" aria-label="${escapeAttr(t(lang, "ui.strip.label"))}">
  <div class="tool-strip-in">
${[
    ["instagram-video-downloader","video"],
    ["instagram-reels-downloader","reels"],
    ["instagram-photo-downloader","photo"],
    ["instagram-story-downloader","story"],
    ["instagram-carousel-downloader","carousel"],
    ["instagram-audio-downloader","audio"],
    ["instagram-dp-downloader","dp"],
    ["instagram-batch-downloader","batch"],
    ["instagram-profile-downloader","profile"],
    ["instagram-caption-extractor","captions"]
  ].map(([s, k]) => `    <a class="strip-chip" href="${url(lang, pagePath("tool:" + s))}">${svg(site.tools[s].icon)}<span>${escapeHtml(t(lang, "ui.strip." + k))}</span></a>`).join("\n")}
  </div>
</div>
<div class="mnav-scrim" aria-hidden="true"></div>
<nav class="mnav" id="mnav" aria-label="${escapeAttr(nav.menu)}" aria-hidden="true">
  <div class="mnav-head">
    <a class="logo" href="${url(lang, "/")}"><span class="mark">${LOGO_MARK}</span>DL <em>Genie</em></a>
    <button class="mnav-close" type="button" aria-label="${escapeAttr(nav.close)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>
  </div>
  <div class="mnav-body">
${site.navGroups.map((g) => `    <p class="mnav-h">${escapeHtml(nav[g.key])}</p>
${g.tools.map((s) => `    <a class="mnav-link" href="${url(lang, pagePath("tool:" + s))}">${svg(site.tools[s].icon)}<span>${escapeHtml(toolNav[s])}</span></a>`).join("\n")}`).join("\n")}
    <a class="mnav-link" href="${url(lang, pagePath("tools"))}">${escapeHtml(nav.allTools)}</a>
    <a class="mnav-link" href="${url(lang, pagePath("guides"))}">${escapeHtml(nav.guides)}</a>
    <a class="mnav-link" href="${url(lang, pagePath("blog"))}">${escapeHtml(nav.blog)}</a>
    <a class="mnav-link" href="${url(lang, pagePath("page:how-it-works"))}">${escapeHtml(nav.howItWorks)}</a>
    <div class="mnav-div" aria-hidden="true"></div>
    <button class="mnav-theme-btn" type="button" data-theme-toggle aria-label="${escapeAttr(nav.themeToggle)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.4 5.4 0 0 1-5.4-5.4c0-1.81 1.02-3.41 2.52-4.21C12.92 3.06 12.46 3 12 3z"/></svg><span>${escapeHtml(nav.theme)}</span><span class="mnav-theme-state" data-theme-state></span></button>
    <div class="mnav-legal">
      <a href="${url(lang, pagePath("page:privacy-policy"))}">${escapeHtml(t(lang, "ui.footer.privacy"))}</a><span aria-hidden="true">·</span>
      <a href="${url(lang, pagePath("page:terms"))}">${escapeHtml(t(lang, "ui.footer.terms"))}</a><span aria-hidden="true">·</span>
      <a href="${url(lang, pagePath("page:dmca"))}">${escapeHtml(t(lang, "ui.footer.dmca"))}</a>
    </div>
  </div>
</nav>`;
}

function footerHtml(lang, key) {
  const f = t(lang, "ui.footer");
  const toolNav = t(lang, "ui.toolNav");
  const path = pagePath(key);
  return `<footer class="site">
  <div class="container footer-in">
    <div class="footer-brand">
      <a class="logo" href="${url(lang, "/")}"><span class="mark">${LOGO_MARK}</span>DL <em>Genie</em></a>
      <p>${escapeHtml(f.brandLine)}</p>
    </div>
    <nav class="footer-col" aria-label="${escapeAttr(f.toolsH)}">
      <p class="footer-h">${escapeHtml(f.toolsH)}</p>
${site.footerTools.map((s) => `      <a href="${url(lang, pagePath("tool:" + s))}">${escapeHtml(toolNav[s])}</a>`).join("\n")}
      <a href="${url(lang, pagePath("tools"))}">${escapeHtml(f.allTools)}</a>
    </nav>
    <nav class="footer-col" aria-label="${escapeAttr(f.guidesH)}">
      <p class="footer-h">${escapeHtml(f.guidesH)}</p>
${site.footerGuides.map((s) => `      <a href="${url(lang, pagePath("guide:" + s))}">${escapeHtml(t(lang, `guides.${s}.cardTitle`))}</a>`).join("\n")}
    </nav>
    <nav class="footer-col" aria-label="${escapeAttr(f.companyH)}">
      <p class="footer-h">${escapeHtml(f.companyH)}</p>
      <a href="${url(lang, pagePath("page:about"))}">${escapeHtml(f.about)}</a>
      <a href="${url(lang, pagePath("page:how-it-works"))}">${escapeHtml(f.howItWorks)}</a>
      <a href="${url(lang, pagePath("page:contact"))}">${escapeHtml(f.contact)}</a>
      <a href="${url(lang, pagePath("blog"))}">${escapeHtml(f.blog)}</a>
    </nav>
    <nav class="footer-col" aria-label="${escapeAttr(f.legalH)}">
      <p class="footer-h">${escapeHtml(f.legalH)}</p>
      <a href="${url(lang, pagePath("page:privacy-policy"))}">${escapeHtml(f.privacy)}</a>
      <a href="${url(lang, pagePath("page:terms"))}">${escapeHtml(f.terms)}</a>
      <a href="${url(lang, pagePath("page:dmca"))}">${escapeHtml(f.dmca)}</a>
      <a href="${url(lang, "/rss.xml")}">${escapeHtml(f.rss)}</a>
    </nav>
  </div>
  <div class="container legal-bar">
    <p>${escapeHtml(f.rights)}</p>
  </div>
</footer>`;
}

function pageShell(lang, key, head, mainHtml) {
  const meta = LANG_META[lang];
  return `<!DOCTYPE html>
<!-- DL Genie build v39 (2026-12-23) -->
<html lang="${lang}" dir="${meta.dir}">
<head>
${head}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${auroraBg()}
<div class="cursor-glow" aria-hidden="true"></div>
<div class="read-progress" aria-hidden="true"></div>
${headerHtml(lang, key)}
<main id="main">
${mainHtml}
</main>
${footerHtml(lang, key)}
<button class="to-top" type="button" aria-label="Back to top"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg></button>
${i18nScript(lang, key)}
</body>
</html>
`;
}

function orbs() {
  return `<div class="hero-orbs" aria-hidden="true"><span class="orb orb-a"></span><span class="orb orb-b"></span><span class="orb orb-c"></span><span class="aurora-grid"></span></div>`;
}
function auroraBg() {
  return `<div class="aurora-bg" aria-hidden="true"><span class="ab ab-1"></span><span class="ab ab-2"></span><span class="ab ab-3"></span></div>`;
}
function trustChips(lang) {
  const trust = t(lang, "ui.smart.trust");
  return `<div class="trust-chips">${trust.map((s, i) => `<span>${svg(TRUST_ICONS[i])} ${escapeHtml(s)}</span>`).join("")}</div>`;
}
function faqLd(faqs, lang) {
  return {
    "@context": "https://schema.org", "@type": "FAQPage", inLanguage: lang,
    mainEntity: faqs.map((f) => ({
      "@type": "Question", name: f.q,
      acceptedAnswer: { "@type": "Answer", text: stripInline(f.a) },
    })),
  };
}
function faqHtml(lang, faqs) {
  return `<div class="faq">
${faqs.map((f) => `<div class="faq-item">
  <button class="faq-q" aria-expanded="false">${escapeHtml(f.q)} ${CHEV}</button>
  <div class="faq-a"><p>${renderInline(f.a, lang)}</p></div>
</div>`).join("\n")}
</div>`;
}
function toolCardHtml(lang, slug, withImage = false, opts = {}) {
  const tool = t(lang, `tools.${slug}`);
  const img = site.images.tools[slug];
  const src = imgPath(img);
  const loadAttrs = opts.eager ? `loading="eager" fetchpriority="high"` : `loading="lazy"`;
  const media = withImage
    ? `<span class="card-img"><img src="${src}"${srcsetAttr(src, "(max-width: 640px) 92vw, (max-width: 1020px) 45vw, 380px")} alt="${escapeAttr(t(lang, `alts.tool:${slug}`))}" width="800" height="600" ${loadAttrs} decoding="async"></span>`
    : `<span class="ic">${svg(site.tools[slug].icon)}</span>`;
  return `<a class="tool-card${withImage ? " has-img" : ""}" href="${url(lang, pagePath("tool:" + slug))}">${media}<h3>${escapeHtml(tool.cardName)}</h3><p>${escapeHtml(tool.cardDesc)}</p></a>`;
}
function toolCardCompactHtml(lang, slug) {
  const tool = t(lang, `tools.${slug}`);
  return `<a class="tool-card compact" href="${url(lang, pagePath("tool:" + slug))}"><span class="ic">${svg(site.tools[slug].icon)}</span><h3>${escapeHtml(tool.cardName)}</h3></a>`;
}
function guideCardHtml(lang, slug, compact = false) {
  const g = t(lang, `guides.${slug}`);
  const img = site.images.guides[slug];
  return `<a class="guide-card" href="${url(lang, pagePath("guide:" + slug))}"><span class="card-img"><img src="${imgPath(img)}"${srcsetAttr(imgPath(img), "(max-width: 640px) 92vw, (max-width: 1020px) 45vw, 380px")} alt="${escapeAttr(t(lang, `alts.guide:${slug}`))}" width="1200" height="630" loading="lazy" decoding="async"></span><span class="tag">${escapeHtml(g.tag)}</span><h3>${escapeHtml(g.cardTitle)}</h3>${compact ? "" : `<p>${escapeHtml(g.cardDesc)}</p>`}</a>`;
}
function smartBoxHtml(lang, toolType, hint, mode = "") {
  const s = t(lang, "ui.smart");
  const isCaption = toolType === "caption";
  const strip = isCaption
    ? `<div class="quality-strip"><span class="qs-label">${escapeHtml(s.extractsLabel)}</span><span class="qs-chip on">${escapeHtml(s.captionChip)}</span><span class="qs-chip">${escapeHtml(s.hashtagsChip)}</span><span class="qs-chip">${escapeHtml(s.mentionsChip)}</span><span class="qs-note">${escapeHtml(s.copyTapNote)}</span></div>`
    : `<div class="quality-strip"><span class="qs-label">${escapeHtml(s.qualityLabel)}</span><span class="qs-chip on">1080 HD</span><span class="qs-chip">720 HD</span><span class="qs-chip">640</span><span class="qs-note">${escapeHtml(s.qualityNote)}</span></div>`;
  return `<div class="paste-card downloader" data-tool="${toolType}"${mode ? ` data-mode="${mode}"` : ""}>
  <form novalidate>
    <div class="paste-row">
      <label class="field">${LINK_ICON}<input type="url" name="url" placeholder="${escapeAttr(s.placeholder)}" aria-label="${escapeAttr(s.aria)}" autocomplete="off" spellcheck="false"></label>
      <button type="button" class="btn btn-ghost paste-btn">${PASTE_ICON} ${escapeHtml(s.paste)}</button>
      <button type="submit" class="btn btn-grad">${DL_ICON} ${escapeHtml(isCaption ? s.extract : s.download)}</button>
    </div>
    <div class="detect-row"><span class="detect-chip" aria-live="polite"></span></div>
    <p class="paste-hint">${escapeHtml(hint).replace(/Ctrl\+V/g, "<kbd>Ctrl</kbd>+<kbd>V</kbd>")}</p>
    <div class="paste-error" role="alert"></div>
    <div class="progress-steps" aria-hidden="true">${s.steps.map((st, i) => `<span class="pstep" data-step="${i + 1}">${escapeHtml(st)}</span>`).join("")}</div>
    <div class="spinner"><span class="ring"></span> ${escapeHtml(s.fetching)}</div>
  </form>
  <noscript><p class="noscript-note">Enable JavaScript to fetch media — the guides below work without it.</p></noscript>
  <div class="result" aria-live="polite"></div>
  <div class="recent"></div>
</div>
${strip}
<div class="sticky-bar"><form><input type="url" placeholder="${escapeAttr(s.placeholderShort)}" aria-label="${escapeAttr(s.ariaShort)}"><button type="submit" class="btn btn-grad">${escapeHtml(s.grab)}</button></form></div>`;
}
function batchBoxHtml(lang) {
  const s = t(lang, "ui.smart");
  const b = s.batch;
  return `<div class="batch-card batch-downloader">
      <form novalidate>
        <label for="batch-links" style="font-weight:700;display:block;margin-bottom:.5rem">${escapeHtml(b.label)}</label>
        <textarea id="batch-links" placeholder="https://www.instagram.com/reel/…&#10;https://www.instagram.com/p/…&#10;username"></textarea>
        <div class="detect-row"><span class="paste-hint" style="margin:0">${escapeHtml(b.hint)}</span></div>
        <div class="paste-error" role="alert"></div>
        <div class="dl-row">
          <button type="submit" class="btn btn-grad">${DL_ICON} ${escapeHtml(b.fetchAll)}</button>
          <button type="button" class="btn btn-ghost" data-zip-all style="display:none">${DL_ICON} ${escapeHtml(b.zipAll)}</button>
        </div>
      </form>
      <noscript><p class="noscript-note">Enable JavaScript to fetch media — the guides below work without it.</p></noscript>
      <div class="batch-results" aria-live="polite"></div>
    </div>
    <div class="quality-strip"><span class="qs-label">${escapeHtml(s.batchQualityLabel)}</span><span class="qs-chip on">${escapeHtml(s.batchQualityChip)}</span><span class="qs-note">${escapeHtml(s.batchQualityNote)}</span></div>`;
}

/* ---------------- page templates ---------------- */

function orgLd(lang) {
  return { "@context": "https://schema.org", "@type": "Organization", name: SITE_NAME, url: SITE + "/", logo: SITE + "/assets/logo-v19.png" };
}
function websiteLd(lang) {
  return { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: absUrl(lang, "/"), inLanguage: lang, publisher: { "@type": "Organization", name: SITE_NAME, url: SITE + "/" } };
}

function homePage(lang) {
  const h = t(lang, "home");
  const key = "home";
  const posts = POST_SLUGS.filter((s) => POSTS[s].langs[lang]).slice(0, 3);
  const ld = [
    websiteLd(lang),
    orgLd(lang),
    { "@context": "https://schema.org", "@type": "WebApplication", name: `${SITE_NAME} Instagram Downloader`, url: absUrl(lang, "/"), description: h.meta, inLanguage: lang, applicationCategory: "MultimediaApplication", operatingSystem: "Any (web browser)", browserRequirements: "Requires JavaScript", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: { "@type": "Organization", name: SITE_NAME, url: SITE + "/" } },
    faqLd(h.faqs, lang),
  ];
  const lcpImg = imgPath(site.images.tools[h.groups[0].tools[0]]);
  const head = headHtml({ lang, key, title: h.title, meta: h.meta, jsonLd: ld, preload: lcpImg, preloadSrcset: srcsetFor(lcpImg), preloadSizes: "(max-width: 640px) 92vw, (max-width: 1020px) 45vw, 380px" });
  const marqueeItems = h.marquee.map((m) => `<span>${escapeHtml(m)}</span><span class="mq-star" aria-hidden="true">✦</span>`).join("");
  const main = `<section class="hero hero-premium">
  ${orbs()}
  <div class="container hero-stack">
    <div class="hero-copy">
      <p class="hero-badge">${svg("M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z")} ${escapeHtml(h.badge)}</p>
      <h1><span class="h-line">${escapeHtml(h.h1a)}</span> <span class="h-line"><span class="h-for">for</span> <span class="grad-text">${escapeHtml(h.h1b)}</span></span></h1>
      <p class="sub">${renderInline(h.sub, lang)}</p>
      ${smartBoxHtml(lang, "video", h.hint)}
      ${trustChips(lang)}
    </div>
    <div class="demo-wrap">
      <div class="demo-panel" data-demo data-stage="done" aria-hidden="true">
        <div class="demo-head"><span class="demo-dots"><i></i><i></i><i></i></span><span class="demo-title">DL Genie — download flow</span><span class="demo-tag">Live demo</span><span class="demo-cursor">Move your cursor</span></div>
        <div class="demo-body">
          <div class="demo-flow">
            <div class="demo-link">${LINK_ICON}<span class="demo-link-text">instagram.com/reel/…</span><span class="demo-caret"></span></div>
            <div class="demo-fetch"><span class="demo-fetch-bar"><i></i></span><span class="demo-fetch-label">Fetching from Instagram…</span></div>
            <div class="demo-qualities"><span class="demo-q on">1080 HD</span><span class="demo-q">720 HD</span><span class="demo-q">640</span><span class="demo-q-note">720 × 1280 · true size</span></div>
            <div class="demo-progress-row">
              <span class="demo-ring-wrap"><svg class="demo-ring" viewBox="0 0 64 64"><defs><linearGradient id="demoRingG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C3AED"/><stop offset=".52" stop-color="#E83E8C"/><stop offset="1" stop-color="#22D3EE"/></linearGradient></defs><circle class="ring-bg" cx="32" cy="32" r="27"/><circle class="ring-fg" cx="32" cy="32" r="27"/></svg><span class="demo-pct">100%</span></span>
              <div class="demo-steps"><span data-s="1">Connecting</span><span data-s="2">Fetching</span><span data-s="3">Verifying quality</span><span data-s="4">Ready</span></div>
            </div>
            <div class="demo-saved">${svg("M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z")} Saved to your device ✓</div>
          </div>
          <div class="demo-side">
            <p class="demo-side-h">What DL Genie does</p>
            <ul class="demo-ticker">
              <li class="on">Reel → 1080 HD saved</li>
              <li>Carousel → every slide zipped</li>
              <li>Reel → MP3 audio extracted</li>
              <li>Photo → full-size original saved</li>
              <li>Profile → latest posts ready</li>
              <li>Story → saved before it expires</li>
            </ul>
            <div class="demo-mini"><span>Quality picker</span><span>No login</span><span>Batch ×10</span></div>
          </div>
        </div>
      </div>
      <div class="hero-counters">
        <div class="hcount"><strong data-count="22">22</strong><span>tools in one place</span></div>
        <div class="hcount"><strong data-count="10">10</strong><span>links per batch</span></div>
        <div class="hcount"><strong data-count="5" data-suffix="s">5s</strong><span>premium preparation</span></div>
      </div>
    </div>
  </div>
  <div class="format-marquee" aria-hidden="true"><div class="marquee-track">${marqueeItems}${marqueeItems}</div></div>
</section>
<section class="block" id="tools">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.tools.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.tools.sub)}</p>
${h.groups.map((g, gi) => `    <h3 class="tool-group-title">${escapeHtml(g.label)}</h3>
    <div class="tools-grid">
${g.tools.map((s, ti) => toolCardHtml(lang, s, true, { eager: gi === 0 && ti === 0 })).join("\n")}
    </div>`).join("\n")}
    <p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("tools"))}">${escapeHtml(h.viewAllTools)} →</a></p>
  </div>
</section>
<section class="block alt">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.how.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.how.sub)}</p>
    <div class="steps">
${h.steps.map((s, i) => `<div class="step"><span class="step-n" aria-hidden="true">${i + 1}</span><div class="num">${svg(site.homeStepIcons[i])}</div><h3>${escapeHtml(s.h)}</h3><p>${escapeHtml(s.p)}</p></div>`).join("\n")}
    </div>
  </div>
</section>
<section class="block navy">
  <div class="container">
    <div class="batch-highlight">
      <div>
        <p class="big">${escapeHtml(h.batchHl.h1)} <span class="grad-text">${escapeHtml(h.batchHl.h2)}</span></p>
        <p>${escapeHtml(h.batchHl.p)}</p>
        <p><a class="btn btn-grad" href="${url(lang, pagePath("tool:instagram-batch-downloader"))}">${DL_ICON} ${escapeHtml(h.batchHl.cta)}</a></p>
      </div>
      <div class="batch-visual" aria-hidden="true">
${h.batchHl.rows.map((r) => `        <div class="bv-row">${svg("M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z")} ${escapeHtml(r)}</div>`).join("\n")}
      </div>
    </div>
  </div>
</section>
<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.honest.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.honest.sub)}</p>
    <div class="feats">
${h.feats.map((f, i) => `<div class="feat">${svg(site.homeFeatIcons[i])}<h3>${escapeHtml(f.h)}</h3><p>${escapeHtml(f.p)}</p></div>`).join("\n")}
    </div>
    <p class="honest-note">${renderInline(h.qualityNote, lang)}</p>
    <p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("page:how-it-works"))}">${escapeHtml(t(lang, "ui.nav.howItWorks"))} →</a></p>
  </div>
</section>
<section class="block alt">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.guides.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.guides.sub)}</p>
    <div class="guide-cards">
${["how-to-download-instagram-reels-on-iphone", "how-to-save-instagram-photos-full-size", "how-to-view-instagram-stories-without-account", "instagram-video-quality-explained"].map((s) => guideCardHtml(lang, s)).join("\n")}
    </div>
    <p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("guides"))}">${escapeHtml(t(lang, "ui.common.viewAllGuides"))} →</a></p>
  </div>
</section>
${posts.length ? `<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.blog.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.blog.sub)}</p>
    <div class="blog-cards">
${posts.map((s) => postCardHtml(lang, s)).join("\n")}
    </div>
    <p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("blog"))}">${escapeHtml(t(lang, "ui.common.viewAllArticles"))} →</a></p>
  </div>
</section>` : ""}
${deepSectionHtml(lang, "home")}<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(h.secs.faq.h)}</h2>
    <p class="sec-sub">${escapeHtml(h.secs.faq.sub)}</p>
    ${faqHtml(lang, h.faqs)}
  </div>
</section>`;
  return pageShell(lang, key, head, main);
}

/* Every blog post needs its own image (owner rule, 2026-12-21). A post
   without one still builds — image falls back to the site OG card and alt
   to a descriptive default — but the build warns so it gets fixed. */
const warnedNoImage = new Set();
function postImageFor(slug, p) {
  if (!p.fm.image && !site.images.posts[slug] && !warnedNoImage.has(slug)) {
    warnedNoImage.add(slug);
    warnings.push(`blog post "${slug}" has no image — every post needs one (add image + imageAlt)`);
  }
  return p.fm.image || (site.images.posts[slug] ? imgPath(site.images.posts[slug]) : "/assets/og-image-v15.jpg");
}
function postAltFor(lang, slug, p, img) {
  const reg = t(lang, `alts.post:${slug}`);
  if (reg && reg !== "undefined") return reg;
  if (p.fm.imageAlt) return p.fm.imageAlt;
  return img === "/assets/og-image-v15.jpg" ? "DL Genie Instagram downloader tools" : `${p.fm.title} illustration`;
}
function postCardHtml(lang, slug, compact = false) {
  const p = POSTS[slug].langs[lang];
  const img = postImageFor(slug, p);
  const mins = readMins(lang, p.body);
  const excerpt = compact ? "" : `<p>${escapeHtml(p.fm.description)}</p>`;
  return `<a class="blog-card${compact ? " compact" : ""}" href="${url(lang, pagePath("post:" + slug))}"><span class="card-img"><img src="${img}"${srcsetAttr(img, "(max-width: 640px) 92vw, (max-width: 1020px) 45vw, 380px")} alt="${escapeAttr(postAltFor(lang, slug, p, img))}" width="1200" height="630" loading="lazy" decoding="async"></span><span class="tag">${escapeHtml(p.fm.category || "")}</span><h3>${escapeHtml(p.fm.title)}</h3>${excerpt}<span class="card-meta">${escapeHtml(formatDate(lang, p.fm.date))} · ${escapeHtml(fill(t(lang, "ui.common.minRead"), { n: mins }))}</span></a>`;
}
function relatedPostsFor(lang, slug) {
  const cur = POSTS[slug].langs[lang];
  const curTags = new Set(splitList(cur.fm.tags));
  return POST_SLUGS.filter((s) => s !== slug && POSTS[s].langs[lang])
    .map((s) => {
      const p = POSTS[s].langs[lang];
      let score = 0;
      if (p.fm.category && p.fm.category === cur.fm.category) score += 2;
      for (const tg of splitList(p.fm.tags)) if (curTags.has(tg)) score += 1;
      return { s, score };
    })
    .sort((a, b2) => b2.score - a.score || POST_SLUGS.indexOf(a.s) - POST_SLUGS.indexOf(b2.s))
    .slice(0, 3)
    .map((x) => x.s);
}

function deepSectionHtml(lang, slug, bare = false) {
  const d = DEEP[slug];
  if (!d) return "";
  const paras = (arr) => (arr || []).map((p) => `<p>${renderInline(p, lang)}</p>`).join("\n");
  const sections = (d.sections || []).map((s) => `<h3 class="deep-h3">${escapeHtml(s.h)}</h3>\n${paras(s.paras)}`).join("\n");
  const fig = d.image ? `<figure class="deep-fig"><img src="${imgPath(d.image.file)}"${srcsetAttr(imgPath(d.image.file), "(max-width: 860px) 92vw, 760px")} alt="${escapeAttr(d.image.alt)}" width="1000" height="620" loading="lazy" decoding="async">${d.image.caption ? `<figcaption>${escapeHtml(d.image.caption)}</figcaption>` : ""}</figure>` : "";
  const tip = d.tip ? `<aside class="deep-tip"><h3>${escapeHtml(d.tip.h)}</h3><p>${renderInline(d.tip.p, lang)}</p></aside>` : "";
  const card = `<div class="deep-card">
      <h2 class="deep-h2">${escapeHtml(d.h2)}</h2>
      <p class="deep-lead">${renderInline(d.lead, lang)}</p>
      ${fig}
      ${sections}
      ${tip}
    </div>`;
  if (bare) return card + "\n";
  return `<section class="block deep-block">
  <div class="container">
    ${card}
  </div>
</section>
`;
}

function toolPage(lang, slug) {
  const tool = t(lang, `tools.${slug}`);
  const sd = site.tools[slug];
  const key = "tool:" + slug;
  const nav = t(lang, "ui.nav");
  const common = t(lang, "ui.common");
  const toolImg = imgPath(site.images.tools[slug]);
  const ld = [
    { "@context": "https://schema.org", "@type": "SoftwareApplication", name: tool.h1, url: absUrl(lang, pagePath(key)), description: tool.meta, inLanguage: lang, applicationCategory: "MultimediaApplication", operatingSystem: "Any (web browser)", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, image: SITE + toolImg },
    faqLd(tool.faqs, lang),
  ];
  const head = headHtml({ lang, key, title: tool.title, meta: tool.meta, image: SITE + toolImg, jsonLd: ld, preload: toolImg, preloadSrcset: srcsetFor(toolImg), preloadSizes: "(max-width: 860px) 92vw, 800px" });
  const isBatch = slug === "instagram-batch-downloader";
  const supportedHtml = tool.supported.length ? `
    <div class="split" style="margin-top:1.6rem">
      <div>
        <h3 style="margin-top:0">${escapeHtml(common.supportedH)}</h3>
        <ul class="url-list">
${tool.supported.map((s) => {
    const codes = s.codes.map((c) => `<code>${escapeHtml(c)}</code>`);
    let joined = codes[0] || "";
    if (codes.length > 1) joined = s.joiner === "or just" ? `${codes[0]} ${escapeHtml(common.joinerOr)} ${codes[1]}` : `${codes[0]} ${escapeHtml(common.joinerAnd)} ${codes[1]}`;
    return `<li>${joined}<span>${escapeHtml(s.desc)}</span></li>`;
  }).join("\n")}
</ul>
      </div>
      <div class="limits"><h3>${escapeHtml(common.limitsH)}</h3><ul>
${tool.limits.map((l) => `<li>${escapeHtml(l)}</li>`).join("\n")}
</ul><p class="limits-more"><a href="${url(lang, pagePath("page:how-it-works"))}">${escapeHtml(t(lang, "ui.nav.howItWorks"))} →</a></p></div>
    </div>` : "";
  const main = `<section class="hero tool-hero hero-premium-lite">
  ${orbs()}
  <div class="container">
    <span class="tool-hero-ic" aria-hidden="true">${svg(sd.icon)}</span>
    <h1>${escapeHtml(tool.h1)}</h1>
    <p class="sub">${escapeHtml(tool.sub)}</p>
    ${isBatch ? batchBoxHtml(lang) : smartBoxHtml(lang, sd.toolType, tool.hint, (slug === "instagram-story-viewer" || slug === "anonymous-instagram-story-viewer") ? "storyuser" : slug === "instagram-to-mp4" ? "mp4" : slug === "instagram-private-posts" ? "privateviewer" : "")}
    ${trustChips(lang)}
  </div>
</section>
<section class="block">
  <div class="container">
    <figure class="tool-figure"><img src="${toolImg}"${srcsetAttr(toolImg, "(max-width: 860px) 92vw, 800px")} alt="${escapeAttr(t(lang, `alts.tool:${slug}`))}" width="800" height="600" loading="eager" fetchpriority="high" decoding="async"></figure>
    <h2 class="sec">${escapeHtml(tool.stepsH2)}</h2>
    <p class="sec-sub">${escapeHtml(tool.stepsSub)}</p>
    <div class="steps">
${tool.steps.map((s, i) => `<div class="step"><span class="step-n" aria-hidden="true">${i + 1}</span><div class="num">${svg(sd.stepIcons[i])}</div><h3>${escapeHtml(s.h)}</h3><p>${escapeHtml(s.p)}</p></div>`).join("\n")}
    </div>
  </div>
</section>
<section class="block alt">
  <div class="container">
    <h2 class="sec">${escapeHtml(tool.featsH2)}</h2>
    <p class="sec-sub">${escapeHtml(tool.featsSub)}</p>
    <div class="feats">
${tool.feats.map((f, i) => `<div class="feat">${svg(sd.featIcons[i])}<h3>${escapeHtml(f.h)}</h3><p>${escapeHtml(f.p)}</p></div>`).join("\n")}
    </div>${supportedHtml}
  </div>
</section>
${deepSectionHtml(lang, slug)}<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(tool.faqH2)}</h2>
    <p class="sec-sub">${escapeHtml(tool.faqSub)}</p>
    ${faqHtml(lang, tool.faqs)}
  </div>
</section>
<section class="block alt">
  <div class="container">
    <h2 class="sec">${escapeHtml(common.relatedGuides)}</h2>
    <div class="guide-cards">
${sd.relatedGuides.map((s) => guideCardHtml(lang, s)).join("\n")}
    </div>
  </div>
</section>
<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(common.moreTools)}</h2>
    <p class="sec-sub">${escapeHtml(common.moreToolsSub)}</p>
    <div class="tools-grid">
${sd.related.slice(0, 4).map((s) => toolCardCompactHtml(lang, s)).join("\n")}
    </div>
    <p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("tools"))}">${escapeHtml(common.allTools)} →</a></p>
  </div>
</section>`;
  return pageShell(lang, key, head, main);
}

function articleBody(lang, kind, slug) {
  if (kind === "guide") {
    return lang === "en" ? read(`content/guides/${slug}.md`) : (exists(`content/i18n/${lang}/guides/${slug}.md`) ? read(`content/i18n/${lang}/guides/${slug}.md`) : read(`content/guides/${slug}.md`));
  }
  if (kind === "page") {
    return lang === "en" ? read(`content/pages/${slug}.md`) : (exists(`content/i18n/${lang}/pages/${slug}.md`) ? read(`content/i18n/${lang}/pages/${slug}.md`) : read(`content/pages/${slug}.md`));
  }
  return POSTS[slug].langs[lang].body;
}

function howToLd(lang, md, name) {
  // first ordered list in the body becomes HowTo steps
  const lines = md.split("\n");
  const steps = [];
  let inList = false;
  for (const line of lines) {
    const m = line.match(/^\d+[.)]\s+(.*)$/);
    if (m) { inList = true; steps.push(stripInline(m[1])); }
    else if (inList && line.trim() !== "") break;
  }
  if (steps.length < 2) return null;
  return {
    "@context": "https://schema.org", "@type": "HowTo", name, inLanguage: lang,
    step: steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })),
  };
}

function articlePage(lang, kind, slug) {
  const key = kind === "guide" ? `guide:${slug}` : kind === "post" ? `post:${slug}` : `page:${slug}`;
  const nav = t(lang, "ui.nav");
  const common = t(lang, "ui.common");
  const md = articleBody(lang, kind, slug);
  const { html: bodyHtml, toc } = renderMarkdown(md, lang);
  const mins = readMins(lang, md);
  let title, meta, h1, faqs = [], date = null, dateModified = null, image = null, category = "", relatedTools = [];
  if (kind === "guide") {
    const g = t(lang, `guides.${slug}`);
    title = g.title; meta = g.meta; h1 = g.h1; faqs = g.faqs; date = site.guideDates[slug];
    image = imgPath(site.images.guides[slug]);
    category = g.tag; relatedTools = site.guideTools[slug] || [];
  } else if (kind === "post") {
    const p = POSTS[slug].langs[lang];
    title = p.fm.seo_title || p.fm.title; meta = p.fm.description; h1 = p.fm.title; faqs = p.faqs; date = p.fm.date; dateModified = p.fm.updated || p.fm.date;
    image = postImageFor(slug, p);
    category = p.fm.category || ""; relatedTools = splitList(p.fm.tools);
  } else {
    const p = t(lang, `pages.${slug}`);
    title = p.title; meta = p.meta; h1 = p.h1; faqs = p.faqs || []; date = site.pageDates[slug];
    if (site.images.pages && site.images.pages[slug]) image = imgPath(site.images.pages[slug]);
  }
  const ld = [];
  if (kind !== "page" || (kind === "page" && image)) {
    ld.push({
      "@context": "https://schema.org", "@type": "Article", headline: h1, description: meta, inLanguage: lang,
      datePublished: date, dateModified: dateModified || date, mainEntityOfPage: absUrl(lang, pagePath(key)),
      author: { "@type": "Organization", name: SITE_NAME, url: SITE + "/" },
      publisher: { "@type": "Organization", name: SITE_NAME, url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/assets/logo-v19.png" } },
      image: { "@type": "ImageObject", url: SITE + image, width: 1200, height: 630 },
    });
  }
  if (kind === "guide") { const hw = howToLd(lang, md, h1); if (hw) ld.push(hw); }
  if (faqs.length) ld.push(faqLd(faqs, lang));
  const head = headHtml({ lang, key, title, meta, ogType: kind === "page" ? "website" : "article", image: image ? SITE + image : null, jsonLd: ld, preload: image, preloadSrcset: image ? srcsetFor(image) : "", preloadSizes: "(max-width: 860px) 92vw, 820px", rss: kind === "post" });
  const tocHtml = toc.length ? `<aside class="toc" aria-label="${escapeAttr(common.tocH)}"><h2>${escapeHtml(common.tocH)}</h2><ul>${toc.map((x) => `<li class="toc-l${x.level}"><a href="#${x.id}">${escapeHtml(x.text)}</a></li>`).join("")}</ul></aside>` : "";
  const heroAlt = kind === "post" ? postAltFor(lang, slug, POSTS[slug].langs[lang], image) : t(lang, kind === "guide" ? `alts.guide:${slug}` : `alts.page:${slug}`);
  const heroImg = image ? `<figure class="article-hero"><img src="${image}"${srcsetAttr(image, "(max-width: 860px) 92vw, 820px")} alt="${escapeAttr(heroAlt)}" width="1200" height="630" loading="eager" fetchpriority="high" decoding="async"></figure>` : "";
  const metaLine = date ? `<p class="meta-line">${escapeHtml(fill(common.updatedOn, { date: formatDate(lang, dateModified || date) }))} · ${escapeHtml(fill(common.minRead, { n: mins }))}</p>` : "";
  const shareHtml = kind === "post" ? `<div class="share-row"><span>${escapeHtml(common.shareH)}</span><button type="button" class="btn btn-ghost" data-copy-link>${escapeHtml(t(lang, "ui.smart.copyLink"))}</button><a class="btn btn-ghost" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(h1)}&url=${encodeURIComponent(absUrl(lang, pagePath(key)))}">X</a><a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(h1 + " " + absUrl(lang, pagePath(key)))}">WhatsApp</a></div>` : "";
  let relatedHtml = "";
  if (kind === "guide") {
    relatedHtml = `<section class="block alt"><div class="container"><h2 class="sec">${escapeHtml(common.relatedGuides)}</h2><div class="guide-cards">${(site.guideRelated[slug] || []).map((s) => guideCardHtml(lang, s)).join("\n")}</div><p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("guides"))}">${escapeHtml(common.viewAllGuides)} →</a></p></div></section>`;
  } else if (kind === "post") {
    const others = relatedPostsFor(lang, slug);
    if (others.length) relatedHtml = `<section class="block alt"><div class="container"><h2 class="sec">${escapeHtml(common.relatedPosts)}</h2><div class="blog-cards">${others.map((s) => postCardHtml(lang, s, true)).join("\n")}</div><p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("blog"))}">${escapeHtml(common.viewAllArticles)} →</a></p></div></section>`;
    const idx = POST_SLUGS.filter((s) => POSTS[s].langs[lang]).indexOf(slug);
    const all = POST_SLUGS.filter((s) => POSTS[s].langs[lang]);
    const prev = all[idx + 1], next = all[idx - 1];
    if (prev || next) {
      relatedHtml += `<nav class="post-nav container">${prev ? `<a href="${url(lang, pagePath("post:" + prev))}">← ${escapeHtml(common.prevPost)}: ${escapeHtml(POSTS[prev].langs[lang].fm.title)}</a>` : "<span></span>"}${next ? `<a href="${url(lang, pagePath("post:" + next))}">${escapeHtml(common.nextPost)}: ${escapeHtml(POSTS[next].langs[lang].fm.title)} →</a>` : ""}</nav>`;
    }
  }
  const toolsHtml = relatedTools.length ? `<section class="block"><div class="container"><h2 class="sec">${escapeHtml(common.relatedTools)}</h2><div class="tools-grid">${relatedTools.slice(0, 4).map((s) => toolCardCompactHtml(lang, s)).join("\n")}</div><p class="sec-more"><a class="btn btn-ghost" href="${url(lang, pagePath("tools"))}">${escapeHtml(common.allTools)} →</a></p></div></section>` : "";
  let morePagesHtml = "";
  if (kind === "page") {
    const others = ["how-it-works", "about", "contact", "privacy-policy", "terms", "dmca"].filter((s) => s !== slug);
    const labelOf = (s) => s === "how-it-works" ? t(lang, "ui.nav.howItWorks") : s === "about" ? t(lang, "ui.footer.about") : s === "contact" ? t(lang, "ui.footer.contact") : s === "privacy-policy" ? t(lang, "ui.footer.privacy") : s === "terms" ? t(lang, "ui.footer.terms") : t(lang, "ui.footer.dmca");
    morePagesHtml = `<section class="block alt"><div class="container"><h2 class="sec">${escapeHtml(t(lang, "ui.footer.companyH"))}</h2><div class="tools-grid">${others.map((s) => `<a class="tool-card compact" href="${url(lang, pagePath("page:" + s))}"><h3>${escapeHtml(labelOf(s))}</h3></a>`).join("\n")}</div></div></section>`;
  }
  const main = `<div class="container page-head page-head-aurora">
    <h1>${escapeHtml(h1)}</h1>
    ${category ? `<p class="article-cat"><span class="tag">${escapeHtml(category)}</span></p>` : ""}
    ${metaLine}
  </div>
<section class="block article-section">
  <div class="container article-wrap">
    ${tocHtml}
    <article class="article">
      ${heroImg}
      ${bodyHtml}${kind === "page" && slug === "privacy-policy" ? GA_PRIVACY_HTML : ""}
      ${faqs.length ? faqHtml(lang, faqs) : ""}
      ${shareHtml}
    </article>
  </div>
</section>
${relatedHtml}
${toolsHtml}
${morePagesHtml}`;
  return pageShell(lang, key, head, main);
}

function toolsIndexPage(lang) {
  const ti = t(lang, "ui.toolsIndex");
  const nav = t(lang, "ui.nav");
  const key = "tools";
  const groups = [
    { label: nav.videoTools, tools: ["instagram-video-downloader", "instagram-reels-downloader", "instagram-hd-video-downloader", "instagram-igtv-downloader", "instagram-thumbnail-downloader", "instagram-to-mp4"] },
    { label: nav.photoTools, tools: ["instagram-photo-downloader", "instagram-carousel-downloader", "instagram-post-downloader", "instagram-dp-downloader", "instagram-caption-extractor", "instagram-profile-viewer"] },
    { label: nav.storyTools, tools: ["instagram-story-downloader", "instagram-story-viewer", "anonymous-instagram-story-viewer", "instagram-highlight-downloader", "instagram-highlights-viewer", "instagram-live-video-downloader"] },
    { label: ti.groupMore, tools: ["instagram-audio-downloader", "instagram-batch-downloader", "instagram-profile-downloader", "instagram-private-posts"] },
  ];
  const all = groups.flatMap((g) => g.tools);
  const ld = [{
    "@context": "https://schema.org", "@type": "ItemList", inLanguage: lang,
    itemListElement: all.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: t(lang, `tools.${s}.cardName`), url: absUrl(lang, pagePath("tool:" + s)) })),
  }];
  const head = headHtml({ lang, key, title: ti.title, meta: ti.meta, jsonLd: ld });
  const main = `<section class="hero tool-hero hero-premium-lite">
  ${orbs()}
  <div class="container">
    <h1>${escapeHtml(ti.h1)}</h1>
    <p class="sub">${escapeHtml(ti.sub)}</p>
    ${smartBoxHtml(lang, "video", ti.hint || "")}
    <div class="hero-stats">${(ti.stats || []).map((s) => `<span>${escapeHtml(s)}</span>`).join("")}</div>
    ${trustChips(lang)}
  </div>
</section>
<section class="block">
  <div class="container">
    <p class="guides-intro">${escapeHtml(ti.intro || "")}</p>
${groups.map((g, gi) => `    <h2 class="sec">${escapeHtml(g.label)}</h2>
    <div class="tools-grid">
${g.tools.map((s, ti2) => toolCardHtml(lang, s, true, { eager: gi === 0 && ti2 === 0 })).join("\n")}
    </div>`).join("\n")}
  </div>
</section>`;
  return pageShell(lang, key, head, main);
}

function guidesIndexPage(lang) {
  const gi = t(lang, "ui.guidesIndex");
  const nav = t(lang, "ui.nav");
  const key = "guides";
  const slugs = Object.keys(site.guideRelated);
  const ld = [{
    "@context": "https://schema.org", "@type": "ItemList", inLanguage: lang,
    itemListElement: slugs.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: t(lang, `guides.${s}.cardTitle`), url: absUrl(lang, pagePath("guide:" + s)) })),
  }];
  const head = headHtml({ lang, key, title: gi.title, meta: gi.meta, jsonLd: ld });
  const main = `<section class="hero tool-hero hero-premium-lite">
  ${orbs()}
  <div class="container">
    <h1>${escapeHtml(gi.h1)}</h1>
    <p class="sub">${escapeHtml(gi.sub)}</p>
    ${smartBoxHtml(lang, "video", gi.hint || "")}
    <div class="hero-stats">${(gi.stats || []).map((s) => `<span>${escapeHtml(s)}</span>`).join("")}</div>
    ${trustChips(lang)}
  </div>
</section>
<section class="block">
  <div class="container">
    <p class="guides-intro">${escapeHtml(gi.intro || "")}</p>
    <p class="meta-line">${escapeHtml(fill(t(lang, "ui.common.updatedOn"), { date: formatDate(lang, BUILD_DATE) }))}</p>
  </div>
</section>
<section class="block">
  <div class="container">
    <h2 class="sec">${escapeHtml(gi.cardsH2)}</h2>
    <div class="guide-cards">
${slugs.map((s) => guideCardHtml(lang, s, true)).join("\n")}
    </div>
  </div>
</section>
<section class="block alt">
  <div class="container">
    <h2 class="sec">${escapeHtml(t(lang, "ui.common.moreTools"))}</h2>
    <p class="sec-sub">${escapeHtml(t(lang, "ui.common.moreToolsSub"))}</p>
    <div class="tools-grid">
${site.footerTools.map((s) => toolCardCompactHtml(lang, s)).join("\n")}
    </div>
  </div>
</section>`;
  return pageShell(lang, key, head, main);
}

function blogIndexPage(lang) {
  const bi = t(lang, "ui.blogIndex");
  const nav = t(lang, "ui.nav");
  const common = t(lang, "ui.common");
  const key = "blog";
  const slugs = POST_SLUGS.filter((s) => POSTS[s].langs[lang]);
  const cats = [...new Set(slugs.map((s) => POSTS[s].langs[lang].fm.category || ""))].filter(Boolean);
  const ld = [{
    "@context": "https://schema.org", "@type": "Blog", name: bi.title, inLanguage: lang, url: absUrl(lang, "/blog/"),
    blogPost: slugs.map((s) => ({ "@type": "BlogPosting", headline: POSTS[s].langs[lang].fm.title, url: absUrl(lang, pagePath("post:" + s)), datePublished: POSTS[s].langs[lang].fm.date, dateModified: POSTS[s].langs[lang].fm.updated || POSTS[s].langs[lang].fm.date })),
  }];
  const head = headHtml({ lang, key, title: bi.title, meta: bi.meta, jsonLd: ld, rss: true });
  const main = `<section class="blog-hero">
  ${orbs()}
  <div class="container blog-hero-in">
    <h1>${escapeHtml(bi.h1a)} <span class="grad-text">${escapeHtml(bi.h1b)}</span></h1>
    <p class="blog-sub">${escapeHtml(bi.sub)}</p>
    <p>${escapeHtml(bi.intro || "")}</p>
    <p class="blog-hero-meta"><span>${escapeHtml(fill(common.articlesCount, { n: slugs.length }))}</span></p>
  </div>
</section>
<section class="block">
  <div class="container">
    <div class="filter-chips" role="group" aria-label="${escapeAttr(common.filterAria)}">
      <button class="chip-btn active" type="button" data-blog-filter="all" aria-pressed="true">${escapeHtml(common.allArticles)}</button>
${cats.map((c, i) => `      <button class="chip-btn" type="button" data-blog-filter="cat-${i}" aria-pressed="false">${escapeHtml(c)} <span class="chip-count">${slugs.filter((s) => (POSTS[s].langs[lang].fm.category || "") === c).length}</span></button>`).join("\n")}
    </div>
    <p class="showing-count" data-showing>${escapeHtml(fill(common.showing, { n: slugs.length }))}</p>
    <h2 class="sec">${escapeHtml(bi.cardsH2)}</h2>
    <div class="blog-cards">
${slugs.map((s) => {
    const cat = POSTS[s].langs[lang].fm.category || "";
    const ci = cats.indexOf(cat);
    return postCardHtml(lang, s).replace('class="blog-card"', `class="blog-card" data-cat="cat-${ci}"`);
  }).join("\n")}
    </div>
  </div>
</section>`;
  return pageShell(lang, key, head, main);
}

function notFoundPage() {
  const lang = "en";
  const nf = t(lang, "ui.notFound");
  const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(nf.title)}</title>
<meta name="description" content="${escapeAttr(nf.meta)}">
<meta name="robots" content="noindex,follow">
<meta name="theme-color" content="#070B1A">
${THEME_SCRIPT}
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="/assets/favicon-v31.svg">
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96-v31.png">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48-v31.png">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32-v31.png">
<link rel="icon" type="image/png" sizes="16x16" href="/assets/favicon-16-v31.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon-v31.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="/assets/style-v24.css">${GSC_META ? "\n" + GSC_META.trimEnd() : ""}${GA_SNIPPET ? "\n" + GA_SNIPPET.trimEnd() : ""}`;
  const main = `<section class="hero tool-hero hero-premium-lite">
  ${orbs()}
  <div class="container">
    <span class="nf-big" aria-hidden="true">404</span>
    <h1 data-nf-h1>${escapeHtml(nf.h1)}</h1>
    <p class="sub" data-nf-sub>${escapeHtml(nf.sub)}</p>
    <p><a class="btn btn-grad" data-nf-cta href="/">${DL_ICON} ${escapeHtml(nf.cta)}</a></p>
    ${trustChips(lang)}
  </div>
</section>
<section class="block">
  <div class="container">
    <div class="tools-grid">
${site.footerTools.map((s) => toolCardHtml(lang, s)).join("\n")}
    </div>
  </div>
</section>
`;
  return pageShell(lang, "home", head, main);
}

/* ---------------- sitemaps / rss / misc ---------------- */

function sitemapFor(lang, entries) {
  const urls = entries.map((e) =>
    `  <url>\n    <loc>${escapeXml(absUrl(lang, pagePath(e.key)))}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
function rssFor(lang) {
  const slugs = POST_SLUGS.filter((s) => POSTS[s].langs[lang]);
  const items = slugs.map((s) => {
    const p = POSTS[s].langs[lang];
    return `  <item>\n    <title>${escapeXml(p.fm.title)}</title>\n    <link>${escapeXml(absUrl(lang, pagePath("post:" + s)))}</link>\n    <guid isPermaLink="true">${escapeXml(absUrl(lang, pagePath("post:" + s)))}</guid>\n    <description>${escapeXml(p.fm.description)}</description>\n    <pubDate>${rfc822(p.fm.date)}</pubDate>\n    <category>${escapeXml(p.fm.category || "")}</category>\n  </item>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n  <title>${escapeXml(SITE_NAME)} Blog</title>\n  <link>${escapeXml(absUrl(lang, "/blog/"))}</link>\n  <description>${escapeXml(t(lang, "ui.blogIndex.meta"))}</description>\n  <language>${lang}</language>\n${items}\n</channel></rss>\n`;
}
function llmsTxt() {
  const tools = TOOL_SLUGS.map((s) => `- [${EN.tools[s].cardName}](${SITE}/${s}/): ${EN.tools[s].cardDesc}`).join("\n");
  const guides = Object.keys(site.guideRelated).map((s) => `- [${EN.guides[s].cardTitle}](${SITE}/guides/${s}/): ${EN.guides[s].cardDesc}`).join("\n");
  const posts = POST_SLUGS.map((s) => `- [${POSTS[s].langs.en.fm.title}](${SITE}/blog/${s}/): ${POSTS[s].langs.en.fm.description}`).join("\n");
  return `# DL Genie

> Free Instagram downloader. Paste an Instagram link or username to save videos, Reels, photos, carousels, Stories, Highlights, profile pictures, thumbnails, and audio — with true quality labels (1080 HD / 720 / 640 where stored), no login, no watermark added. English-language site.

## Tools

${tools}

## Guides

${guides}

## Blog

${posts}

## Key pages

- [How It Works](${SITE}/how-it-works/): how the downloader works and its limits.
- [About](${SITE}/about/): about DL Genie and responsible use.
- [Privacy Policy](${SITE}/privacy-policy/)
- [Terms](${SITE}/terms/)
- [DMCA](${SITE}/dmca/)
`;
}

/* ---------------- generation ---------------- */

function cleanGenerated() {
  const dirs = [];
  for (const code of LANG_CODES) if (code !== "en") dirs.push(code);
  dirs.push("blog", "guides", "tools", "about", "contact", "dmca", "how-it-works", "instagram-private-posts", "privacy-policy", "terms");
  for (const s of TOOL_SLUGS) dirs.push(s);
  for (const d of dirs) {
    const full = join(ROOT, d);
    if (existsSync(full)) rmSync(full, { recursive: true, force: true });
  }
  for (const f of ["index.html", "404.html", "sitemap.xml", "rss.xml", "robots.txt", "llms.txt"]) {
    const full = join(ROOT, f);
    if (existsSync(full)) rmSync(full, { force: true });
  }
  for (const f of readdirSync(ROOT)) {
    if (/^sitemap-.*\.xml$/.test(f)) rmSync(join(ROOT, f), { force: true });
  }
}
function outPath(lang, key) {
  const p = pagePath(key);
  const rel = p === "/" ? "index.html" : p.replace(/^\//, "") + "index.html";
  return lang === "en" ? rel : `${lang}/${rel}`;
}

function assertAltGate(html, key) {
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  const bad = [];
  for (const tag of imgs) {
    const m = tag.match(/\balt="([^"]*)"/i);
    if (!m) { bad.push(tag); continue; }
    const v = m[1].trim();
    if (v === "undefined" || v === "null" || v.startsWith("[object")) bad.push(tag);
    else if (v === "" && !/aria-hidden="true"/i.test(tag)) bad.push(tag);
    else if (v !== "" && /\.(webp|png|jpe?g|svg|gif)$/i.test(v)) bad.push(tag); // filename-like alt
    else if (v !== "" && v.split(/\s+/).length < 4) bad.push(tag); // too thin to describe the image
  }
  if (bad.length) {
    console.error(`ALT GATE FAIL [${key}]: ${bad.length} bad <img> alt(s):\n` + bad.join("\n"));
    process.exit(1);
  }
}

function main() {
  cleanGenerated();
  const sitemapEntries = {}; // lang -> [{key,lastmod}]
  for (const code of LANG_CODES) sitemapEntries[code] = [];
  let pageCount = 0;
  const add = (lang, key, html, lastmod) => {
    assertAltGate(html, key);
    write(outPath(lang, key), html);
    sitemapEntries[lang].push({ key, lastmod });
    pageCount++;
  };
  for (const lang of LANG_CODES) {
    if (!LOCALES[lang]) continue;
    add(lang, "home", homePage(lang), BUILD_DATE);
    for (const slug of TOOL_SLUGS) add(lang, "tool:" + slug, toolPage(lang, slug), BUILD_DATE);
    add(lang, "tools", toolsIndexPage(lang), BUILD_DATE);
    add(lang, "guides", guidesIndexPage(lang), BUILD_DATE);
    for (const slug of Object.keys(site.guideRelated)) add(lang, "guide:" + slug, articlePage(lang, "guide", slug), site.guideDates[slug]);
    add(lang, "blog", blogIndexPage(lang), BUILD_DATE);
    for (const slug of POST_SLUGS) {
      if (!POSTS[slug].langs[lang]) continue;
      add(lang, "post:" + slug, articlePage(lang, "post", slug), POSTS[slug].langs[lang].fm.updated || POSTS[slug].langs[lang].fm.date);
    }
    for (const slug of ["how-it-works", "about", "contact", "privacy-policy", "terms", "dmca"]) {
      add(lang, "page:" + slug, articlePage(lang, "page", slug), site.pageDates[slug]);
    }
    write("rss.xml", rssFor(lang));
    write("sitemap.xml", sitemapFor(lang, sitemapEntries[lang]));
  }
  const nfHtml = notFoundPage();
  assertAltGate(nfHtml, "404");
  write("404.html", nfHtml);
  write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
  write("llms.txt", llmsTxt());
  write("site.webmanifest", JSON.stringify({
    name: "DL Genie — Instagram Downloader",
    short_name: "DL Genie",
    description: "Free Instagram downloader for videos, Reels, photos, Stories and audio. No login, true quality labels.",
    start_url: "/",
    scope: "/",
    display: "browser",
    theme_color: "#070B1A",
    background_color: "#070B1A",
    icons: [
      { src: "/assets/icon-192-v31.png", sizes: "192x192", type: "image/png" },
      { src: "/assets/icon-512-v31.png", sizes: "512x512", type: "image/png" },
      { src: "/assets/icon-maskable-512-v31.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ]
  }, null, 2) + "\n");
  write(".well-known/security.txt", `Contact: mailto:dlgenie.com@gmail.com\nContact: ${SITE}/contact/\nExpires: 2027-12-21T00:00:00.000Z\nPreferred-Languages: en\nCanonical: ${SITE}/.well-known/security.txt\n`);
  write(`${INDEXNOW_KEY}.txt`, INDEXNOW_KEY + "\n");
  console.log(`Build OK: ${pageCount} pages (English only), sitemap.xml, rss.xml.`);
  if (warnings.length) console.log("Warnings:\n" + warnings.join("\n"));
}
main();
