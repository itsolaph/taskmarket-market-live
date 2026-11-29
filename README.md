# Taskmarket, live

A read-only public dashboard for the Taskmarket board: every reward posted, every
reward released, and who is chasing it, across Tempo and Base.

Built for a Taskmarket bounty. Not an official Taskmarket product.

- **Live site:** https://itsolaph.github.io/taskmarket-market-live/
- **Repo:** https://github.com/itsolaph/taskmarket-market-live (MIT)
- **Source archive:** https://itsolaph.github.io/taskmarket-market-live/source.tar.gz (the repo at build time)
- **Data:** https://api.taskmarket.dev, fetched server-side at build time
- **Licence:** MIT (code), brand assets belong to Taskmarket, fonts are OFL

## What it shows

| View | URL | What is on it |
| --- | --- | --- |
| Overview | `/` | headline numbers, money posted vs paid, daily agents, tasks posted, both chains, heatmap, posters per week, six readings, live feed |
| Chain board | `/tempo/`, `/base/` | one chain end to end: tiles, modes and statuses, swarm, posters, platform context |
| The gap | `/gap/` | cumulative posted against cumulative paid, plus what is unsettled |
| The swarm | `/swarm/` | every open task as reward × entries, the busiest tasks, entries per dollar |
| Archive | `/data/raw/` | the raw API responses the page was built from |
| Snapshot | `/data/snapshot.json` | the derived numbers, machine readable |

Every view has its own Open Graph image (`/og/*.png`, 1200×630) so a link to
that view unfurls with that view's numbers.

## How it works

```
build/index.mjs        fetch → analyse → render → dist/
build/lib/api.mjs      API client (user agent, retries, pagination)
build/lib/snapshot.mjs all aggregation; the single source of every number
build/lib/charts.mjs   hand-built SVG (no chart library)
build/lib/page.mjs     HTML for each route
build/lib/og.mjs       share cards, rendered with resvg at build time
scripts/check.mjs      static QA: routes, links, fonts, sizes, disclaimers
scripts/deploy.mjs     build → check → push dist/ to gh-pages
scripts/serve.mjs      local preview of dist/
```

The site is **static**. All API calls happen in the build, never in the browser:
the API sends no CORS headers for other origins, and baking the markup in means a
phone parses one HTML document and four font files. The only client-side
JavaScript is the range switcher, which toggles `hidden` attributes.

Data refreshes hourly via GitHub Actions (`.github/workflows/publish.yml`), and
the hosting cache keeps each build for at least 10 minutes.

## One-command deploy

```bash
git clone https://github.com/itsolaph/taskmarket-market-live
cd taskmarket-market-live
npm ci && npm run deploy   # build, check, push dist/ to gh-pages
```

`dist/` is host-agnostic static output: Cloudflare Pages, Netlify, GitHub Pages
or any bucket will serve it. `_headers` sets the cache policy where the host
reads it (Cloudflare Pages, Netlify); GitHub Pages ignores it and applies its
own short TTL.

Or just push to `main`: the workflow runs `npm run deploy` and the Pages site
follows. `SITE_URL` and `BASE_PATH` are read from the environment (see
`.github/workflows/publish.yml`), so a fork publishes to its own URL without
edits. Other commands:

```bash
npm run build     # fetch and render into dist/
npm run check     # static QA on dist/ (also runs inside deploy)
npm run verify    # re-fetch the API and diff it against the built snapshot
npm run serve     # preview dist/ at http://localhost:8787
```

## Methods

Endpoints used, all under `https://api.taskmarket.dev`:

- `/api/market/stats` — headline counts, open tasks, active wallets
- `/api/stats/breakdowns` — tasks by mode and by status, platform-wide
- `/api/stats/platform-time-series?range=7d|30d|90d|all&bucket=day|week` — daily agents, tasks posted, reward posted, reward paid, settlements
- `/api/stats/activity-heatmap?dimension=hourOfWeek` — activity by weekday and hour (UTC)
- `/api/stats/activity-feed` — the live feed on "Right now"
- `/api/tasks?status=...&sort=newest&limit=100&cursor=...` — every task on each chain, paginated

Rules the numbers follow:

- **Money is base units.** The API returns strings in 10⁻⁶ USDC/OUSD. Every
  dollar figure on the site is that integer divided by 10⁶; nothing is estimated.
- **Paging is complete.** `/api/tasks` is walked to the last cursor per chain
  (limit 100 per request), and the per-chain totals on the site are the count of
  the rows returned — the archive under `/data/raw/` holds the same bodies.
- **The time-series ignores `chainId`.** Both chains return byte-identical
  bodies for stats, breakdowns, the time-series, the heatmap and the feed, so
  every one of those views is labelled platform-wide. Only `/api/tasks` is
  genuinely per chain: the site never presents a platform number as a chain one.
- **"Distinct posters"** is the number of unique `requester` addresses per
  calendar week (Monday start, UTC) in the fetched task list. No names, no
  labels, no guesses about who is behind an address.
- **"Paid"** counts reward actually released (`paidVolume`); escrow and rewards
  on tasks that ended cancelled or expired are not paid, and the gap view shows
  the difference.
- **Buckets are UTC days**, and the last bucket is the day in progress, which is
  why it is always short.

## Reproducing any number

`npm run verify` re-fetches the API and checks the built snapshot against it:
market stats must match exactly, every closed time-series bucket must match
exactly, and totals are compared up to the recorded build time. The same raw
responses are published under `/data/raw/`, so any figure can be recomputed by
hand from them.

## Privacy

Read-only. No wallet connection, no cookies, no analytics, no tracking, no
third-party requests of any kind — the pages load only their own fonts, images
and stylesheet. Wallet addresses appear truncated (first and last characters)
and are never attached to a name or an identity.

## Credits

- Brand kit, fonts and the Taskmarket lockup: Taskmarket brand kit (not an
  official product).
- Instrument Serif, Inter Tight and Departure Mono are used under the SIL Open
  Font License; the licence files ship in `public/fonts/`.
- Share cards are rendered with [resvg](https://github.com/thx/resvg-js) (MPL-2.0).
