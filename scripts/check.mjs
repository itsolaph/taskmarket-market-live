// Static QA on dist/. Fails the build if a page, a link, an image or a font is
// missing, if anything loads from a third-party host, or if a page gets heavy.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const BASE = (process.env.BASE_PATH || "/taskmarket-market-live/").replace(/\/?$/, "/");

const failures = [];
const notes = [];
const fail = (m) => failures.push(m);
const ok = (m) => notes.push(m);

const PAGES = ["index.html", "tempo/index.html", "base/index.html", "gap/index.html", "swarm/index.html", "404.html"];
const REQUIRED = [
  ...PAGES,
  "data/snapshot.json",
  "og/home.png",
  "og/tempo.png",
  "og/base.png",
  "og/gap.png",
  "og/swarm.png",
  "brand/taskmarket-lockup.png",
  "brand/taskmarket-mark.png",
  "fonts/inter-tight.woff2",
  "fonts/instrument-serif-regular.woff2",
  "fonts/instrument-serif-italic.woff2",
  "fonts/departure-mono.woff2",
  "fonts/font-license-inter-tight.OFL.txt",
  "fonts/font-license-instrument-serif.OFL.txt",
  "fonts/font-license-departure-mono.OFL.txt",
  "robots.txt",
  "source.tar.gz",
  "_headers",
];
for (const f of REQUIRED) if (!existsSync(join(DIST, f))) fail(`missing ${f}`);

// PNG dimensions from the IHDR chunk.
function pngSize(file) {
  const b = readFileSync(file);
  if (b.toString("ascii", 1, 4) !== "PNG") return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
for (const f of readdirSync(join(DIST, "og"))) {
  const s = pngSize(join(DIST, "og", f));
  if (!s || s.w !== 1200 || s.h !== 630) fail(`og/${f} is not 1200×630 (${s ? `${s.w}×${s.h}` : "not a png"})`);
}
ok(`og cards: ${readdirSync(join(DIST, "og")).length} at 1200×630`);

const snapshot = JSON.parse(readFileSync(join(DIST, "data/snapshot.json"), "utf8"));
if (!snapshot.generatedAt) fail("snapshot has no generatedAt");
if (!snapshot.audit?.[4217] || !snapshot.audit?.[8453]) fail("snapshot has no per-chain audit block");

for (const page of PAGES) {
  const file = join(DIST, page);
  if (!existsSync(file)) continue;
  const html = readFileSync(file, "utf8");
  const kb = Math.round(Buffer.byteLength(html) / 1024);

  if (!/<title>[^<]{10,}<\/title>/.test(html)) fail(`${page}: title missing or too short`);
  if (!/<meta name="description" content="[^"]{40,}"/.test(html)) fail(`${page}: meta description missing`);
  if (!/property="og:image" content="https:\/\/[^"]+\.png"/.test(html)) fail(`${page}: og:image missing`);
  if (!/name="twitter:card" content="summary_large_image"/.test(html)) fail(`${page}: twitter card missing`);
  if (!/data as of/.test(html)) fail(`${page}: no "data as of" line`);
  if (!/not an official Taskmarket product/.test(html)) fail(`${page}: missing the unofficial disclaimer`);
  if (/<script[^>]+src=/.test(html)) fail(`${page}: loads an external script`);
  if (/google-analytics|gtag\(|plausible|segment\.io|mixpanel|hotjar|posthog/i.test(html)) fail(`${page}: analytics present`);
  if (/fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com/i.test(html)) fail(`${page}: third-party font/CDN reference`);
  if (page === "index.html" && kb > 340) fail(`${page}: ${kb} KB is too heavy`);

  // Every internal link must resolve to a file that exists.
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    if (/^(https?:|mailto:|#)/.test(href)) continue;
    let target = href.split("#")[0];
    if (!target.startsWith(BASE)) continue;
    target = target.slice(BASE.length);
    if (target === "" || target.endsWith("/")) target += "index.html";
    if (!existsSync(join(DIST, target))) fail(`${page}: broken link ${href}`);
  }

  // No local paths or personal traces in anything we publish. The repo owner's
  // handle is unavoidable in the canonical GitHub link; nothing else may leak.
  // LEAK_TOKENS lets a local run add private strings without committing them.
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const scrubbed = html.replace(/https?:\/\/[\w.-]*github\.io/g, "https://<host>");
  const traces = [
    [/\/home\/[a-z0-9._-]+\//i, "a local home path"],
    [/\blocalhost\b/i, "localhost"],
    [/\b127\.0\.0\.1\b/, "a loopback address"],
    [/\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i, "an email address"],
    ...(process.env.LEAK_TOKENS || "")
      .split(",")
      .filter(Boolean)
      .map((t) => [new RegExp(esc(t), "i"), `"${t}"`]),
  ];
  for (const [re, label] of traces) if (re.test(scrubbed)) fail(`${page}: contains ${label}`);
  ok(`${page}: ${kb} KB`);
}

// Fonts referenced by CSS must be present.
const css = readFileSync(join(ROOT, "build/lib/styles.css"), "utf8");
for (const m of css.matchAll(/url\("\/([^"]+)"\)/g)) {
  if (!existsSync(join(DIST, m[1]))) fail(`css references missing asset ${m[1]}`);
}

// The published numbers must match the rendered pages.
const home = readFileSync(join(DIST, "index.html"), "utf8");
const fmt = (n) => (Math.abs(n) >= 1000 ? "$" + (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k" : "$" + n.toFixed(2));
const posted = snapshot.platform.ranges["30d"].totals.rewardVolume;
if (!home.includes(fmt(posted).replace("$", "$"))) fail(`home: posted reward ${fmt(posted)} not rendered`);

console.log(notes.join("\n"));
if (failures.length) {
  console.error("\nFAILED:\n" + failures.map((f) => " - " + f).join("\n"));
  process.exit(1);
}
console.log(`\ncheck passed · ${notes.length} checks`);
