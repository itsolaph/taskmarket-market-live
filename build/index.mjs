// Build: fetch -> analyse -> render -> write dist/.
//
// Run by hand (`npm run build`) or by the hourly GitHub Action
// (.github/workflows/publish.yml). It never writes anything outside dist/.

import { mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { fetchAll, analyse } from "./lib/snapshot.mjs";
import { renderHome, renderChain, renderGap, renderSwarm, pageShell } from "./lib/page.mjs";
import { renderCards } from "./lib/og.mjs";
import { usd, int } from "./lib/util.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist");

const SITE = (process.env.SITE_URL || "https://0xmago77.github.io").replace(/\/$/, "");
const BASE = (process.env.BASE_PATH || "/taskmarket-market-live/").replace(/\/?$/, "/");

const styles = readFileSync(join(ROOT, "build/lib/styles.css"), "utf8");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

let commit = "dev";
try {
  // Fixed argv, no shell, no interpolation.
  commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] })
    .toString()
    .trim();
} catch {}

const t0 = Date.now();
console.log(`[build] fetching api.taskmarket.dev (site ${SITE}${BASE})`);
const fetched = await fetchAll();
console.log(
  `[build] fetched: ${int(fetched.tasks[4217].length)} tempo tasks, ${int(fetched.tasks[8453].length)} base tasks, ${
    Object.keys(fetched.raw).length
  } archived responses`
);

const snap = analyse(fetched);
const generatedAt = new Date().toISOString();
snap.generatedAt = generatedAt;
snap.buildCommit = commit;
snap.repo = process.env.REPO_SLUG || "0xmago77/taskmarket-market-live";
snap.site = SITE;
snap.base = BASE;

// Immutable audit numbers: everything restricted to tasks created before the
// snapshot time, so a later re-fetch must reproduce them exactly.
snap.audit = {};
for (const id of [4217, 8453]) {
  const before = fetched.tasks[id].filter((t) => t.createdAt <= generatedAt);
  snap.audit[id] = {
    cutoff: generatedAt,
    tasks: before.length,
    postedUsd: Math.round(before.reduce((a, t) => a + usd(t.reward), 0) * 1e6) / 1e6,
    posters: new Set(before.map((t) => (t.requester || "").toLowerCase())).size,
    submissions: before.reduce((a, t) => a + (Number(t.submissionCount) || 0), 0),
  };
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const opts = { base: BASE, site: SITE, styles };
const pages = {
  "index.html": renderHome(snap, opts),
  "tempo/index.html": renderChain(snap, 4217, opts),
  "base/index.html": renderChain(snap, 8453, opts),
  "gap/index.html": renderGap(snap, opts),
  "swarm/index.html": renderSwarm(snap, opts),
};

for (const [file, html] of Object.entries(pages)) {
  for (const bad of ["NaN", "undefined", "Infinity", "]]>"]) {
    if (html.includes(`>${bad}<`) || html.includes(`${bad}%`) || html.includes(`$${bad}`)) {
      throw new Error(`refusing to publish ${file}: found "${bad}" in the rendered page`);
    }
  }
  const target = join(OUT, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, html);
}

// Static assets: only the subsets and licences the pages actually use.
mkdirSync(join(OUT, "fonts"), { recursive: true });
for (const f of readdirSync(join(ROOT, "public/fonts"))) {
  if (f.endsWith(".woff2") || f.includes("OFL")) cpSync(join(ROOT, "public/fonts", f), join(OUT, "fonts", f));
}
cpSync(join(ROOT, "public/brand"), join(OUT, "brand"), { recursive: true });

// Data: one snapshot + the raw responses it came from.
mkdirSync(join(OUT, "data/raw"), { recursive: true });
writeFileSync(
  join(OUT, "data/snapshot.json"),
  JSON.stringify(
    {
      generatedAt,
      site: SITE,
      base: BASE,
      commit,
      version: pkg.version,
      endpoints: Object.keys(fetched.raw).sort(),
      platform: snap.platform,
      chains: snap.chains,
      combined: snap.combined,
      growth: snap.growth,
      audit: snap.audit,
    },
    null,
    1
  )
);
for (const [name, body] of Object.entries(fetched.raw)) {
  writeFileSync(join(OUT, `data/raw/${name}.json`), JSON.stringify(body, null, 1));
}

// A browsable index for the archived responses (GitHub Pages does no listing).
const rawFiles = Object.keys(fetched.raw).sort();
writeFileSync(
  join(OUT, "data/raw/index.html"),
  pageShell({
    title: "Archived API responses — Taskmarket live market",
    description: `The ${rawFiles.length} raw API responses behind the dashboard, captured at one build time. Download any of them and recompute any number on the site.`,
    route: "data/raw/",
    body: `<section class="hero"><p class="over">Archive</p><h1>Every response, <em>as fetched</em>.</h1>
      <p class="lede">These are the exact bodies behind the page, captured at ${generatedAt}. Amounts are base units (6 decimals); divide by 10⁶ for dollars.</p>
      <div class="panel"><ul class="swlist">${rawFiles
        .map(
          (f) =>
            `<li class="swrow"><a class="swref" href="${BASE}data/raw/${f}.json">${f}.json</a><span class="swmeta">${Math.round(
              Buffer.byteLength(JSON.stringify(fetched.raw[f])) / 1024
            )} KB</span></li>`
        )
        .join("")}</ul></div></section>`,
    snap,
    base: BASE,
    site: SITE,
    ogImage: "og/home.png",
    styles,
  })
);

// Share cards
const cards = renderCards(snap, OUT);

// The complete source, so the site always carries its own MIT-licensed repo
// even if the git host does not answer.
try {
  writeFileSync(
    join(OUT, "source.tar.gz"),
    execFileSync("git", ["archive", "--format=tar.gz", "HEAD"], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
  );
  console.log("[build] source.tar.gz from git HEAD");
} catch {
  console.warn("[build] no git checkout, skipping source.tar.gz");
}

writeFileSync(join(OUT, "robots.txt"), "User-agent: *\nAllow: /\n");

// Host-level cache policy for static hosts that read _headers (Cloudflare Pages,
// Netlify). GitHub Pages ignores the file and applies its own short TTL, which
// is also why the site works there unchanged.
writeFileSync(
  join(OUT, "_headers"),
  [
    "/*",
    "  Cache-Control: public, max-age=600",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: no-referrer",
    "",
    "/fonts/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/og/*",
    "  Cache-Control: public, max-age=86400",
    "",
  ].join("\n")
);
writeFileSync(join(OUT, ".nojekyll"), "");
writeFileSync(
  join(OUT, "404.html"),
  pageShell({
    title: "Not found — Taskmarket live market",
    description: "This page does not exist on the Taskmarket live market dashboard. The overview is one click away and the market keeps running.",
    route: "",
    body: `<section class="hero"><p class="over">404</p><h1>That page is <em>not here</em>.</h1>
      <p class="lede">The market is still running. <a href="${BASE}">Back to the overview →</a></p></section>`,
    snap,
    base: BASE,
    site: SITE,
    ogImage: "og/home.png",
    styles,
  })
);

const bytes = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce((a, e) => {
    const p = join(dir, e.name);
    return a + (e.isDirectory() ? bytes(p) : statSync(p).size);
  }, 0);

const homeKB = Math.round(statSync(join(OUT, "index.html")).size / 1024);
console.log(`[build] pages: ${Object.keys(pages).join(", ")}`);
console.log(`[build] home page ${homeKB} KB · dist ${Math.round(bytes(OUT) / 1024)} KB · ${cards.length} share cards`);
console.log(`[build] data as of ${generatedAt} · done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
