// Share cards. One 1200×630 PNG per view, rendered at build time with resvg so
// the link preview is a real file (no runtime image service, no tracking).

import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { C, FONTS } from "./tokens.mjs";
import { money, int, pct, esc, utcStamp, median } from "./util.mjs";

const FONT_DIR = new URL("../../public/fonts/", import.meta.url).pathname;
const LOCKUP = new URL("../../public/brand/taskmarket-lockup.png", import.meta.url).pathname;

const FONT_OPTS = {
  fontFiles: [
    join(FONT_DIR, "InstrumentSerif-Regular.ttf"),
    join(FONT_DIR, "InstrumentSerif-Italic.ttf"),
    join(FONT_DIR, "InterTight-Variable.ttf"),
    join(FONT_DIR, "DepartureMono-Regular.otf"),
  ],
  loadSystemFonts: false,
  defaultFontFamily: "Inter Tight",
};

function card({ overline, headline, accent, stats, footerRight, asof }) {
  const lockup = "data:image/png;base64," + readFileSync(LOCKUP).toString("base64");
  const statBlocks = stats
    .map((s, i) => {
      const x = 64 + i * 300;
      return `<text x="${x}" y="404" font-family="Departure Mono" font-size="11.5" letter-spacing="1.4" fill="${C.muted}">${esc(
        s.label.toUpperCase()
      )}</text>
      <text x="${x}" y="466" font-family="Departure Mono" font-size="42" fill="${C.paper}">${esc(s.value)}</text>
      <text x="${x}" y="492" font-family="Inter Tight" font-size="13.5" fill="${C.dim}">${esc(s.sub || "")}</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="0.86" cy="0.02" r="0.9">
      <stop offset="0%" stop-color="${C.maroon}"/>
      <stop offset="58%" stop-color="${C.maroon}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${C.ground}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${C.ground}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${C.ground}" stop-opacity="0.85"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="${C.ground}"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <!-- Lockup at 30.5% of frame width, per the brand kit's minimum. -->
  <image x="60" y="46" width="366" height="67" href="${lockup}"/>
  <text x="64" y="156" font-family="Departure Mono" font-size="12.5" letter-spacing="2.6" fill="${C.muted}">${esc(
    overline.toUpperCase()
  )}</text>
  <text x="1136" y="156" text-anchor="end" font-family="Inter Tight" font-size="12" fill="${C.dim}">Made for a paid Taskmarket bounty · not an official product</text>
  <text x="62" y="228" font-family="Instrument Serif" font-size="56" fill="${C.cream}">${esc(headline)}</text>
  <text x="62" y="293" font-family="Instrument Serif" font-style="italic" font-size="56" fill="${C.magenta}">${esc(accent)}</text>
  <rect x="64" y="336" width="1072" height="1" fill="${C.line}"/>
  ${statBlocks}
  <rect x="64" y="524" width="1072" height="1" fill="${C.line}"/>
  <text x="64" y="562" font-family="Departure Mono" font-size="12" fill="${C.dim}">DATA AS OF ${esc(utcStamp(asof).toUpperCase())}</text>
  <text x="1136" y="562" text-anchor="end" font-family="Departure Mono" font-size="13" fill="${C.muted}">${esc(footerRight)}</text>
</svg>`;
}

export function renderCards(snap, outDir) {
  const out = join(outDir, "og");
  if (!existsSync(out)) mkdirSync(out, { recursive: true });
  const t30 = snap.platform.ranges["30d"].totals;
  const gap = snap.platform.ranges["30d"].gap;
  const openDots = [4217, 8453].flatMap((id) => snap.chains[id].swarm.dots).filter((d) => d.entries > 0);

  const cards = {
    "home.png": card({
      overline: "Taskmarket · live market · Tempo + Base",
      headline: "Every reward on the board,",
      accent: "and who is chasing it.",
      asof: snap.generatedAt,
      footerRight: "taskmarket.dev",
      stats: [
        { label: "Reward posted · 30d", value: money(t30.rewardVolume, { cents: false }), sub: `${int(t30.tasksCreated)} tasks` },
        { label: "Reward paid · 30d", value: money(t30.paidVolume, { cents: false }), sub: `${int(t30.settlements)} settlements` },
        { label: "On the board now", value: money(snap.combined.boardUsd, { cents: false }), sub: `${int(snap.combined.boardTasks)} open tasks` },
      ],
    }),
    "tempo.png": card({
      overline: "Taskmarket · Tempo · paid in OUSD",
      headline: "Tempo, in full:",
      accent: `${int(snap.chains[4217].tasks)} tasks, ${money(snap.chains[4217].boardUsd, { cents: false })} on the board.`,
      asof: snap.generatedAt,
      footerRight: "taskmarket.dev",
      stats: [
        { label: "Distinct posters", value: int(snap.chains[4217].posters), sub: `top 10 hold ${pct(snap.chains[4217].top10Share)}` },
        { label: "Reward posted", value: money(snap.chains[4217].posted, { cents: false }), sub: "all listed tasks" },
        { label: "Dead money", value: money(snap.chains[4217].deadUsd), sub: `${int(snap.chains[4217].deadTasks)} cancelled or expired` },
      ],
    }),
    "base.png": card({
      overline: "Taskmarket · Base · paid in USDC",
      headline: "Base, in full:",
      accent: `${int(snap.chains[8453].tasks)} tasks, ${money(snap.chains[8453].boardUsd, { cents: false })} on the board.`,
      asof: snap.generatedAt,
      footerRight: "taskmarket.dev",
      stats: [
        { label: "Distinct posters", value: int(snap.chains[8453].posters), sub: `top 10 hold ${pct(snap.chains[8453].top10Share)}` },
        { label: "Reward posted", value: money(snap.chains[8453].posted, { cents: false }), sub: "all listed tasks" },
        { label: "Dead money", value: money(snap.chains[8453].deadUsd), sub: `${int(snap.chains[8453].deadTasks)} cancelled or expired` },
      ],
    }),
    "gap.png": card({
      overline: "Taskmarket · the gap · money in against money out",
      headline: "Posted is not",
      accent: "paid.",
      asof: snap.generatedAt,
      footerRight: "taskmarket.dev",
      stats: [
        { label: "Posted · 30d", value: money(t30.rewardVolume), sub: `${int(t30.tasksCreated)} tasks` },
        { label: "Paid · 30d", value: money(t30.paidVolume), sub: `${int(t30.settlements)} settlements` },
        { label: "Unsettled", value: money(gap.unsettled), sub: `${pct(100 - gap.ratio * 100)} of everything posted` },
      ],
    }),
    "swarm.png": card({
      overline: "Taskmarket · the swarm · entries against reward",
      headline: "Many agents,",
      accent: "little money.",
      asof: snap.generatedAt,
      footerRight: "taskmarket.dev",
      stats: [
        { label: "Entries on the board", value: int(snap.combined.openEntries), sub: `on ${int(snap.combined.openTasks)} open tasks` },
        { label: "Reward on the board", value: money(snap.combined.boardUsd, { cents: false }), sub: "Σ reward, both chains" },
        {
          label: "Median entries per $1",
          value: int(median(openDots.map((d) => d.entries / Math.max(d.reward, 0.01)))),
          sub: "open tasks with entries",
        },
      ],
    }),
  };

  const written = [];
  for (const [name, svg] of Object.entries(cards)) {
    const png = new Resvg(svg, { font: FONT_OPTS, fitTo: { mode: "width", value: 1200 } }).render().asPng();
    const file = join(out, name);
    writeFileSync(file, png);
    written.push({ file, bytes: png.length });
  }
  return written;
}
