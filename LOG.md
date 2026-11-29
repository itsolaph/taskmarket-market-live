# Build log

One entry per working session, newest last. Times are UTC. This file exists so
whoever inherits the project can see what was measured, what was decided and
what was thrown away — not just the final state of the code.

## 2026-11-29 — first build

**Read the API before designing anything.** Probing `api.taskmarket.dev` first
saved a wrong information architecture later:

- Requests without a `User-Agent` get `403`. The client sends a stable one.
- `/api/tasks` caps `limit` at 100 (101 is a validation error) and cursors are
  bound to their sort order, so a cursor from `sort=newest` cannot be replayed
  against another sort.
- `/api/market/stats`, `/api/stats/breakdowns`,
  `/api/stats/platform-time-series`, `/api/stats/activity-heatmap` and
  `/api/stats/activity-feed` return identical bodies for `chainId=4217` and
  `chainId=8453`. Only `paidWorkers` and `activeWallets` differ. Anything
  single-chain would therefore have been invented, so every platform view is
  labelled platform-wide and only `/api/tasks` (genuinely per chain) is split.
- `activity-feed?limit=100` returns an error body, not `{items}`. 40 works.
- Chain ids other than 4217 and 8453 return `chain_not_served`.

**Decided: static output, built hourly.** The API sends no CORS headers, so the
browser cannot call it directly; fetching at build time is both required and
faster (a phone gets one HTML document instead of six authenticated fetches).
The range switcher is the only client JavaScript and it only toggles attributes.

**Built.** `build/lib/api.mjs` (retries, pagination), `snapshot.mjs` (all
aggregation, the single source of every number), `charts.mjs` (SVG by hand — no
chart library to ship), `page.mjs` (five routes), `og.mjs` (share cards via
resvg at 1200×630), `scripts/check.mjs` (static QA) and `scripts/deploy.mjs`
(build, check, push `gh-pages`).

**Second pass after looking at rendered screenshots.** Screenshots at 1440px and
390px caught what the markup did not:

- Axis type at 10px inside a 720-unit viewBox scaled down to 5px on desktop
  thirds. Fixed by rendering each figure at roughly the width it is displayed
  at, and by rendering a **second, compact** figure for phones that CSS swaps
  in under 640px.
- The swarm scatter's linear y-axis squeezed 250 of 260 dots into the bottom
  tenth because one task had 592 entries. Switched to a square-root axis, which
  keeps the outlier visible and the cloud readable.
- The heatmap was a flat magenta rectangle until the colour scale moved from
  linear to the 15th–99th percentile of cells; the real shape (Fri 02:00 UTC,
  evenings) only appeared after that.
- "Fridays" was rendered as "Fris" by naive pluralisation. The headline now
  states the peak cell plainly.
- The share card's lockup was 12% of the frame; the brand kit asks for at least
  30%. Re-laid out the card to 30.5% and moved the footer up so it cannot clip.

**Measured.** Home page 283 KB of HTML (SVG included), four woff2 subsets 77 KB,
lockup 30 KB, five share cards. Gzip takes the HTML to roughly a quarter of
that. No third-party requests at all.

**Open.** The chain comparison is only as good as `/api/tasks`; if the API ever
returns partial pages under load, the totals would silently shrink. `verify`
re-fetches and diffs the closed buckets, which catches that on the next run.
