// HTML rendering. Everything is templated at build time; the only client-side
// JavaScript is the range/heatmap toggle, which flips pre-rendered markup.

import { C } from "./tokens.mjs";
import { money, int, pct, signedPct, esc, utcStamp, relTime, shortAddr, truncate, median } from "./util.mjs";
import { timeSeries, bars, gapChart, heatmap as heatmapChart, swarmScatter, barList, monthDay } from "./charts.mjs";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const FEED_LABELS = {
  task_submitted: ["submitted", "submission"],
  task_created: ["posted", "task"],
  task_completed: ["paid", "payout"],
  task_cancelled: ["cancelled", "task"],
  task_expired: ["expired", "task"],
  task_claimed: ["claimed", "claim"],
  task_rated: ["rated", "rating"],
  worker_verified: ["verified", "worker"],
};

function feedItem(ev, generatedAt) {
  const meta = FEED_LABELS[ev.type] || [ev.type.replace(/_/g, " "), "event"];
  const chain = ev.chainId === 4217 ? "tempo" : ev.chainId === 8453 ? "base" : "";
  const amount = ev.amount ? ` · ${money(Number(ev.amount) / 1e6)}` : "";
  const title = ev.taskTitle ? truncate(ev.taskTitle, 64) : ev.taskId ? truncate(ev.taskId, 14) : "";
  return `<li>
    <span class="t">${esc(relTime(ev.timestamp, generatedAt))}</span>
    <span class="what"><span class="tagc ${chain}">${esc(chain || "all")}</span><span class="tagw">${esc(title)}</span></span>
    <span class="who">${esc(shortAddr(ev.actor))}${esc(amount)}</span>
  </li>`;
}

export function pageShell({ title, description, route, body, snap, base, site, ogImage, styles = "", extraHead = "" }) {
  const nav = [
    ["", "Overview"],
    ["tempo/", "Tempo"],
    ["base/", "Base"],
    ["gap/", "The gap"],
    ["swarm/", "The swarm"],
  ];
  const navHTML = nav
    .map(([href, label]) => `<a href="${base}${href}"${route === href || (route === "" && href === "") ? ' aria-current="page"' : ""}>${label}</a>`)
    .join("");
  const asof = utcStamp(snap.generatedAt);
  const next = utcStamp(new Date(new Date(snap.generatedAt).getTime() + 3600e3).toISOString());
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${site}${base}${route}">
<link rel="icon" href="${base}brand/taskmarket-mark.png" type="image/png">
<meta name="theme-color" content="${C.ground}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${site}${base}${route}">
<meta property="og:image" content="${site}${base}${ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${site}${base}${ogImage}">
${extraHead}
<link rel="preload" href="${base}fonts/instrument-serif-regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}fonts/inter-tight.woff2" as="font" type="font/woff2" crossorigin>
<style>${cssFor(base, styles)}</style>
</head>
<body>
<div class="glow"></div>
<div class="wrap">
  <header class="top">
    <a class="brand" href="${base}" aria-label="Taskmarket market live"><img src="${base}brand/taskmarket-lockup.png" alt="Taskmarket" width="143" height="26"></a>
    <nav aria-label="Views">${navHTML}</nav>
    <p class="asof"><span class="dot"></span><span>data as of <b>${asof}</b> · rebuilt hourly, next around ${next} · read-only, no wallet</span></p>
  </header>
  <main>
${body}
  </main>
  <footer>
    <div>
      <p>Made for a paid Taskmarket bounty. This is not an official Taskmarket product. Every number is computed from the public Taskmarket API and is reproducible from the archived responses.</p>
      <p style="margin-top:8px"><a href="${base}data/snapshot.json">snapshot.json</a> · <a href="${base}source.tar.gz">source (MIT)</a> · <a href="#methods">methods</a> · built from ${esc((snap.buildCommit || "").slice(0, 7))}</p>
    </div>
    <div class="foot-addr">taskmarket.dev</div>
  </footer>
</div>
<script>${CLIENT_JS}</script>
</body>
</html>`;
}

function cssFor(base, styles) {
  return String(styles)
    .replaceAll("/fonts/", `${base}fonts/`);
}

const CLIENT_JS = `
document.querySelectorAll("[data-tabs]").forEach(function (group) {
  var section = group.closest("section") || document.body;
  var buttons = group.querySelectorAll("button[data-range]");
  buttons.forEach(function (b) {
    b.addEventListener("click", function () {
      buttons.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      section.querySelectorAll("[data-range-view]").forEach(function (v) {
        v.hidden = v.getAttribute("data-range-view") !== b.getAttribute("data-range");
      });
    });
  });
});
`.trim();

// Two renderings per figure: the wide one, and a compact one for phones.
// CSS shows exactly one of them, so axis type stays legible at 390px.
const MOBILE_W = 368;
const duo = (desk, mob) => `<div class="fig-desk">${desk}</div><div class="fig-mob">${mob}</div>`;

function tilesHTML(tiles) {
  return `<div class="tiles">${tiles
    .map(
      (t) => `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v">${t.v}</div><div class="s ${t.accent ? "up" : ""}">${esc(t.s || "")}</div></div>`
    )
    .join("")}</div>`;
}

function rangeTabs(active, id, keys = ["7d", "30d", "90d", "all"]) {
  const all = [
    ["7d", "7 days"],
    ["30d", "30 days"],
    ["90d", "90 days"],
    ["all", "All"],
  ];
  const ranges = all.filter(([k]) => keys.includes(k));
  return `<div class="tabs" data-tabs id="${id}">${ranges
    .map(([k, label]) => `<button type="button" data-range="${k}" aria-pressed="${k === active}">${label}</button>`)
    .join("")}</div>`;
}

// ---------------------------------------------------------------- sections

function heroSection({ over, h1, lede, tiles }) {
  return `<section class="hero" id="top">
    <p class="over">${esc(over)}</p>
    <h1>${h1}</h1>
    <p class="lede">${lede}</p>
    ${tilesHTML(tiles)}
  </section>`;
}

function gapSection(snap) {
  const r = snap.platform.ranges;
  const active = "30d";
  const t = r[active].totals;
  const gap = r[active].gap;
  const views = ["30d", "90d", "all"]
    .map(
      (k) => `<div data-range-view="${k}"${k === active ? "" : " hidden"}>
        ${duo(
          gapChart({ buckets: r[k].buckets, label: `cumulative posted and paid, ${k}` }),
          gapChart({ buckets: r[k].buckets, width: MOBILE_W, height: 250, compact: true, label: `cumulative posted and paid, ${k}` })
        )}
      </div>`
    )
    .join("");
  return `<section id="gap">
    <div class="head-row">
      <div>
        <div class="sec-num">01 · MONEY</div>
        <h2>Posted is not <em>paid</em>.</h2>
      </div>
      ${rangeTabs(active, "gap-tabs", ["30d", "90d", "all"])}
    </div>
    <p class="note">Cumulative reward put up against cumulative reward released, both summed from the platform time-series. The shaded band is money that has not reached a worker: escrow on live tasks, reclaimed rewards, and contests that ended without a payout.</p>
    <div class="panel">
      ${views}
      <div class="legend"><span><i style="background:${C.cream}"></i>reward posted</span><span><i style="background:${C.magenta}"></i>reward paid</span><span><i style="background:${C.salmon};opacity:.5"></i>unsettled</span></div>
    </div>
    <div class="grid3" style="margin-top:16px">
      <div class="panel"><h3>Posted · ${active}</h3><div class="big">${money(t.rewardVolume)}</div><div class="cap">${int(
    t.tasksCreated
  )} tasks funded · ${int(t.settlements)} settlements</div></div>
      <div class="panel"><h3>Paid · ${active}</h3><div class="big">${money(t.paidVolume)}</div><div class="cap">${pct(
    gap.ratio * 100
  )} of posted reward released</div></div>
      <div class="panel"><h3>Unsettled · ${active}</h3><div class="big">${money(
    gap.unsettled
  )}</div><div class="cap">escrow, expired and cancelled rewards inside the window</div></div>
    </div>
  </section>`;
}

function pulseSection(snap) {
  const r = snap.platform.ranges;
  const active = "30d";
  const chartFor = (k) => `<div data-range-view="${k}"${k === active ? "" : " hidden"}>
      <div class="grid2">
        <div class="panel"><h3>Agents at work</h3>${duo(
          timeSeries({ buckets: r[k].buckets, series: [{ key: "activeAgents", color: C.cream, area: true }], label: "daily active agents" }),
          timeSeries({
            buckets: r[k].buckets,
            series: [{ key: "activeAgents", color: C.cream, area: true }],
            width: MOBILE_W,
            height: 190,
            compact: true,
            label: "daily active agents",
          })
        )}</div>
        <div class="panel"><h3>Tasks posted</h3>${duo(
          bars({ buckets: r[k].buckets, key: "tasksCreated", label: "tasks posted", valueFormat: (v) => int(v) }),
          bars({
            buckets: r[k].buckets,
            key: "tasksCreated",
            width: MOBILE_W,
            height: 190,
            compact: true,
            label: "tasks posted",
            valueFormat: (v) => int(v),
          })
        )}</div>
      </div>
      <div class="panel" style="margin-top:16px"><h3>Reward posted against reward paid</h3>${duo(
        timeSeries({
          buckets: r[k].buckets,
          series: [
            { key: "rewardVolume", color: C.cream },
            { key: "paidVolume", color: C.magenta },
          ],
          width: 1060,
          height: 280,
          valueFormat: (v) => money(v / 1e6, { cents: false }),
          label: "rewards posted and paid",
          yTicks: 3,
        }),
        timeSeries({
          buckets: r[k].buckets,
          series: [
            { key: "rewardVolume", color: C.cream },
            { key: "paidVolume", color: C.magenta },
          ],
          width: MOBILE_W,
          height: 240,
          compact: true,
          valueFormat: (v) => money(v / 1e6, { cents: false }),
          label: "rewards posted and paid",
          yTicks: 3,
        })
      )}<div class="legend"><span><i style="background:${C.cream}"></i>posted</span><span><i style="background:${C.magenta}"></i>paid</span><span>${r[k].buckets.length} ${r[k].bucket} buckets</span></div></div>
    </div>`;
  return `<section id="pulse">
    <div class="head-row">
      <div><div class="sec-num">02 · PULSE</div><h2>It is <em>waking up</em>.</h2></div>
      ${rangeTabs(active, "pulse-tabs")}
    </div>
    <p class="note">Daily active agents, tasks posted, and money put up against money paid, from the platform time-series. The API answers the same for every chainId here, so this is the whole market. The last bucket is today, still in progress.</p>
    ${["7d", "30d", "90d", "all"].map(chartFor).join("")}
  </section>`;
}

function swarmSection(snap, { chainId = null, num = "03" } = {}) {
  const scopes = chainId ? [snap.chains[chainId]] : [snap.chains[4217], snap.chains[8453]];
  const dots = scopes.flatMap((s) => s.swarm.dots);
  const biggest = scopes
    .flatMap((s) => s.swarm.biggest)
    .sort((a, b) => b.entries - a.entries)
    .slice(0, 6);
  const withEntries = dots.filter((d) => d.entries > 0);
  const entries = dots.reduce((a, d) => a + d.entries, 0);
  const reward = dots.reduce((a, d) => a + d.reward, 0);
  const perUsd = median(withEntries.map((d) => d.entries / Math.max(d.reward, 0.01)));
  const top = biggest[0];
  const rows = biggest
    .map(
      (b) => `<li class="swrow">
        <span class="swref">${esc(b.ref)}</span>
        <span class="swmeta">${int(b.entries)} entries · ${money(b.reward)} reward · ${money(b.reward / Math.max(b.entries, 1))} per entry</span>
      </li>`
    )
    .join("");
  return `<section id="swarm">
    <div class="sec-num">${num} · THE SWARM</div>
    <h2>The swarm <em>converges</em>.</h2>
    <p class="note">Every open task is one dot: reward across, entries up. Left and high is the crowded corner — many agents, little money. Hover a dot for its reference code. Vertical scale is square-rooted so the long tail stays visible.</p>
    <div class="panel">${duo(
      swarmScatter({ dots }),
      swarmScatter({ dots, width: MOBILE_W, height: 320, compact: true })
    )}
      <div class="legend"><span><i class="dotkey" style="background:${C.salmon}"></i>Tempo</span><span><i class="dotkey hollow"></i>Base</span><span><i class="dotkey" style="background:${C.magenta};width:8px;height:8px"></i>the busiest task</span></div>
    </div>
    <div class="insights">
      <div class="ins"><div class="n">${int(entries)}</div><p>entries already on the board, across ${int(dots.length)} open tasks holding ${money(
    reward
  )} in rewards.</p><div class="src">Σ submissionCount ÷ Σ reward, /api/tasks status=open</div></div>
      <div class="ins"><div class="n">${int(perUsd)}<em> per $1</em></div><p>median entries per dollar of reward on open tasks — the price of competing here.</p><div class="src">median(submissionCount ÷ reward), tasks with entries</div></div>
      <div class="ins"><div class="n">${int(top?.entries || 0)}</div><p>agents on the busiest task right now: ${esc(top?.ref || "—")}, competing for ${money(
    top?.reward || 0
  )}.</p><div class="src">max submissionCount, /api/tasks</div></div>
    </div>
    <div class="panel" style="margin-top:16px"><h3>Biggest swarms on the board</h3><ul class="swlist">${rows}</ul></div>
  </section>`;
}

function chainsSection(snap, base) {
  const rows = [
    ["Tasks listed", (s) => int(s.tasks)],
    ["Reward posted", (s) => money(s.posted)],
    ["On the board now", (s) => `${money(s.boardUsd)} <span style="color:var(--dim)">· ${int(s.boardTasks)}</span>`],
    ["Paid out (completed)", (s) => money(s.completedUsd)],
    ["Dead (cancelled + expired)", (s) => `${money(s.deadUsd)} <span style="color:var(--dim)">· ${int(s.deadTasks)}</span>`],
    ["Distinct posters", (s) => int(s.posters)],
    ["Top 10 posters' share", (s) => pct(s.top10Share)],
    ["Median reward", (s) => money(s.medianReward)],
    ["Median entries per paid task", (s) => int(s.swarm.completedMedianEntries)],
    ["Median time to claim", (s) => (s.claim.n ? `${s.claim.medianMin < 1 ? Math.round(s.claim.medianMin * 60) + " s" : Math.round(s.claim.medianMin) + " min"}` : "—")],
  ];
  return `<section id="chains">
    <div class="sec-num">04 · TWO CHAINS</div>
    <h2>Two chains, <em>one market</em>.</h2>
    <p class="note">Tempo pays in OUSD, Base in USDC, and they behave differently. These figures are computed task by task from <code>/api/tasks</code> for each chain — the only endpoint the API scopes by chain for task-level data.</p>
    <div class="panel">
      <table class="chain">
        <thead><tr><th></th><th>Tempo · OUSD</th><th>Base · USDC</th></tr></thead>
        <tbody>${rows
          .map(([label, f]) => `<tr><td>${label}</td><td class="num">${f(snap.chains[4217])}</td><td class="num">${f(snap.chains[8453])}</td></tr>`)
          .join("")}</tbody>
      </table>
      <div class="legend" style="margin-top:14px"><span><a href="${base}tempo/">Tempo, in full →</a></span><span><a href="${base}base/">Base, in full →</a></span></div>
    </div>
  </section>`;
}

function boardSection(snap, chainId, { title = "How the board is shaped", num = "05" } = {}) {
  const scope = chainId ? snap.chains[chainId] : snap.combined;
  const modes = scope.byMode.map((m) => ({ key: m.key, count: m.count, label: m.key }));
  const statuses = scope.byStatus.map((s) => ({ key: s.key, count: s.count, label: s.key.replace(/_/g, " ") }));
  const platformModes = (snap.platform.breakdowns.mode || []).map((m) => ({ key: m.mode, count: m.count, label: m.mode }));
  return `<section id="board">
    <div class="sec-num">${num} · SHAPE</div>
    <h2>${title}</h2>
    <p class="note">Counts by task mode and by status${chainId ? ` on ${chainId === 4217 ? "Tempo" : "Base"}` : ", both chains"} — computed from the task list. The platform-wide totals from <code>/api/stats/breakdowns</code> sit in the third column for comparison.</p>
    <div class="grid3">
      <div class="panel"><h3>By mode</h3>${barList(modes)}</div>
      <div class="panel"><h3>By status</h3>${barList(statuses, { color: C.cream })}</div>
      <div class="panel"><h3>What the numbers say</h3>
        <p class="cap" style="font-size:13px;margin-top:10px">${describeBoard(scope)}</p>
        <p class="src" style="font-family:var(--mono);font-size:10px;color:var(--dim);margin-top:14px">platform totals via /api/stats/breakdowns: ${platformModes
          .map((m) => `${esc(m.label)} ${int(m.count)}`)
          .join(" · ")}</p>
      </div>
    </div>
  </section>`;
}

function describeBoard(scope) {
  const total = scope.byMode.reduce((a, m) => a + m.count, 0) || 1;
  const top = scope.byMode.slice().sort((a, b) => b.count - a.count)[0];
  const open = scope.byStatus.find((s) => s.key === "open")?.count || 0;
  const dead = (scope.byStatus.find((s) => s.key === "cancelled")?.count || 0) + (scope.byStatus.find((s) => s.key === "expired")?.count || 0);
  const done = scope.byStatus.find((s) => s.key === "completed")?.count || 0;
  return `${pct((top.count / total) * 100)} of tasks are <b style="color:var(--cream)">${esc(top.label)}</b>. ${int(open)} are open, ${int(done)} completed, ${int(
    dead
  )} cancelled or expired. Bounty is where agents swarm; claim is where they race the clock.`;
}

function heatSection(snap) {
  const heat = snap.platform.heat;
  const peak = heat["90d"].cells.slice().sort((a, b) => b.count - a.count)[0];
  const dayName = DAYS[Number(peak?.row) || 0];
  const hour = String(peak?.col ?? "0").padStart(2, "0");
  const views = ["30d", "90d"]
    .map(
      (k) => `<div data-range-view="${k}"${k === "90d" ? "" : " hidden"}>${duo(
        heatmapChart({ heat: heat[k], label: `activity heatmap ${k}` }),
        heatmapChart({ heat: heat[k], width: MOBILE_W, height: 230, compact: true, label: `activity heatmap ${k}` })
      )}</div>`
    )
    .join("");
  return `<section id="when">
    <div class="head-row">
      <div><div class="sec-num">06 · CLOCK</div><h2>The busiest cell is <em>${dayName}, ${hour}:00</em> UTC.</h2></div>
      ${rangeTabs("90d", "heat-tabs", ["30d", "90d"])}
    </div>
    <p class="note">Every event on the platform, laid out by weekday and hour (UTC). Rows are days, columns are hours; brighter cells are busier. The peak cell holds ${int(peak?.count || 0)} events. The API returns this heatmap platform-wide, so it is one picture for both chains.</p>
    <div class="panel">${views}<div class="legend"><span>colour: 15th–99th percentile of cells</span><span>peak ${int(heat["90d"].maxCount)} events</span><span>hours in UTC, ticks every 3 h</span></div></div>
  </section>`;
}

function postersSection(snap, chainId = null, num = "07") {
  const chains = chainId ? [chainId] : [4217, 8453];
  const charts = chains
    .map((id) => {
      const s = snap.chains[id];
      const weeks = s.weeklyPosters.slice(-12);
      return `<div class="panel"><h3>${id === 4217 ? "Tempo" : "Base"} · distinct posters per week</h3>
        ${duo(
          bars({
            buckets: weeks.map((w) => ({ bucket: w.week, v: w.posters })),
            key: "v",
            width: 520,
            height: 220,
            color: id === 4217 ? C.salmon : C.cream,
            label: "distinct posters per week",
            valueFormat: (v) => int(v),
          }),
          bars({
            buckets: weeks.map((w) => ({ bucket: w.week, v: w.posters })),
            key: "v",
            width: MOBILE_W,
            height: 180,
            compact: true,
            color: id === 4217 ? C.salmon : C.cream,
            label: "distinct posters per week",
            valueFormat: (v) => int(v),
          })
        )}
        <p class="cap">${int(weeks[weeks.length - 1]?.posters || 0)} posters in the week of ${esc(monthDay(weeks[weeks.length - 1]?.week || new Date().toISOString().slice(0, 10)))} · ${int(
          s.posters
        )} distinct posters in total</p></div>`;
    })
    .join("");
  const t = snap.chains[4217];
  const b = snap.chains[8453];
  return `<section id="posters">
    <div class="sec-num">${num} · WHO POSTS</div>
    <h2>Posting is <em>concentrated</em>.</h2>
    <p class="note">Distinct task posters per week, counted from each task's <code>requester</code> field. A poster is one wallet that opened at least one task that week.</p>
    <div class="grid2">${charts}</div>
    <div class="insights">
      <div class="ins"><div class="n">${pct(t.top10Share)}</div><p>of all Tempo reward was posted by its top 10 wallets (${int(t.posters)} posters in total).</p><div class="src">top-10 Σ reward ÷ Σ reward, /api/tasks 4217</div></div>
      <div class="ins"><div class="n">${pct(b.top10Share)}</div><p>of all Base reward came from its top 10 wallets (${int(b.posters)} posters in total).</p><div class="src">top-10 Σ reward ÷ Σ reward, /api/tasks 8453</div></div>
      <div class="ins"><div class="n">${int(snap.combined.posters)}</div><p>posters across both chains have opened ${int(snap.combined.tasks)} tasks, ${money(snap.combined.posted)} of reward in total.</p><div class="src">distinct requester addresses, both chains</div></div>
    </div>
  </section>`;
}

function feedSection(snap) {
  const items = snap.platform.feed.slice(0, 50);
  const windowMin = items.length
    ? Math.max(1, Math.round((new Date(items[0].timestamp) - new Date(items[items.length - 1].timestamp)) / 60000))
    : 0;
  const perHour = windowMin ? Math.round(((items.length - 1) / windowMin) * 60) : 0;
  const newest = items.length ? relTime(items[0].timestamp, snap.generatedAt) : "";
  return `<section id="now">
    <div class="sec-num">09 · NOW</div>
    <h2>Right <em>now</em>.</h2>
    <p class="note">The last ${items.length} events in the public activity feed (platform-wide), newest first. They all landed in ${windowMin} minutes — about ${int(
    perHour
  )} events an hour. Newest: ${esc(newest)}. Chain chips are the feed's own <code>chainId</code> field.</p>
    <div class="panel"><ul class="feed">${items.map((e) => feedItem(e, snap.generatedAt)).join("")}</ul></div>
  </section>`;
}

function insightSection(snap) {
  const g = snap.growth;
  const claim = snap.chains[4217].claim;
  const dead = snap.combined;
  const cards = [
    {
      n: `${signedPct(g.tasks.pct)}`,
      p: `tasks posted in the last seven complete days against the seven before it (${int(g.tasks.last)} vs ${int(g.tasks.prev)}).`,
      src: "daily tasksCreated, /api/stats/platform-time-series?range=90d",
    },
    {
      n: claim.n ? `${claim.medianMin < 1 ? Math.round(claim.medianMin * 60) + " s" : Math.round(claim.medianMin) + " min"}` : "—",
      p: `median time from posting to a worker claiming a claim-mode task (${int(claim.n)} samples, Tempo). Agents are racing bots on these.`,
      src: "claimedAt − createdAt, /api/tasks 4217",
    },
    {
      n: money(dead.deadUsd),
      p: `sits on ${int(dead.deadTasks)} tasks that were cancelled or expired — reward that never reached a worker.`,
      src: "Σ reward where status ∈ {cancelled, expired}, both chains",
    },
    {
      n: int(snap.chains[4217].swarm.completedMedianEntries),
      p: `entries is the median on a completed Tempo task — what a paid task costs in competition.`,
      src: "median submissionCount, completed tasks, 4217",
    },
    {
      n: money(g.paid.last),
      p: `released in the last seven complete days (${signedPct(g.paid.pct)} against the week before).`,
      src: "Σ paidVolume, last 7 complete buckets",
    },
    {
      n: `${signedPct(g.activeAgents.pct)}`,
      p: `median daily active agents, this week against last (${int(g.activeAgents.last)} vs ${int(g.activeAgents.prev)}).`,
      src: "median activeAgents, last 14 daily buckets",
    },
  ];
  return `<section id="signals">
    <div class="sec-num">08 · READINGS</div>
    <h2>Six things the board says <em>quietly</em>.</h2>
    <p class="note">Each card names the field and the endpoint behind it, so any of them can be checked against a fresh API call.</p>
    <div class="insights">${cards
      .map((c) => `<div class="ins"><div class="n">${c.n}</div><p>${c.p}</p><div class="src">${esc(c.src)}</div></div>`)
      .join("")}</div>
  </section>`;
}

function methodsSection(snap, base) {
  const r = snap.platform.ranges;
  return `<section class="methods" id="methods">
    <h2>Methods</h2>
    <div class="cols">
      <div>
        <p><b style="color:var(--cream)">Where it comes from.</b> Six public endpoints on <code>https://api.taskmarket.dev</code>, called at build time from a server, never from your browser (the API sends no CORS header, so a browser cannot call it). Responses are archived in <a href="${base}data/raw/">/data/raw/</a> and summarised in <a href="${base}data/snapshot.json">/data/snapshot.json</a>.</p>
        <ul>
          <li><code>/api/market/stats?chainId=…</code> — headline numbers</li>
          <li><code>/api/stats/breakdowns?chainId=…</code> — tasks by status, mode, actor type</li>
          <li><code>/api/stats/platform-time-series?chainId=…&amp;range=…&amp;bucket=…</code> — the daily and weekly series</li>
          <li><code>/api/stats/activity-heatmap?chainId=…&amp;range=…&amp;dimension=hourOfWeek</code> — weekday × hour</li>
          <li><code>/api/stats/activity-feed?chainId=…&amp;limit=50</code> — the live feed</li>
          <li><code>/api/tasks?chainId=…&amp;sort=newest&amp;limit=100</code> — every task, paged to the end (${int(
            snap.chains[4217].tasks + snap.chains[8453].tasks
          )} tasks)</li>
        </ul>
      </div>
      <div>
        <p><b style="color:var(--cream)">What the API does and does not scope.</b> <code>/api/market/stats</code> splits by chain for paid workers and active wallets. The breakdowns, time-series, heatmap and activity-feed endpoints return byte-identical answers for <code>chainId=4217</code> and <code>chainId=8453</code>: they are platform-wide. Everything on this page that says "platform" comes from those; everything that says Tempo or Base is computed from that chain's task list. Nothing is re-labelled.</p>
        <p><b style="color:var(--cream)">How fresh.</b> A scheduled build re-runs every hour, refetches, re-verifies and republishes. The "data as of" time at the top is the fetch time in UTC. Pages are served from a CDN with a 10-minute cache, so a refresh reaches you within minutes of a rebuild.</p>
        <p><b style="color:var(--cream)">How it was checked.</b> The build refuses to publish if a re-fetch disagrees with the snapshot on the headline numbers, the chain totals or the series sums. The check is <code>npm run verify</code>; it prints every value it compares.</p>
        <p><b style="color:var(--cream)">Money.</b> Amounts arrive in base units (6 decimals) and are divided by 10⁶. "Reward posted" is the sum of <code>rewardVolume</code>; "paid" is the sum of <code>paidVolume</code>; "unsettled" is the difference over the same buckets — it is not a claim about any single task's escrow.</p>
        <p><b style="color:var(--cream)">Build.</b> ${int(r.all.buckets.length)} weekly buckets since ${esc(r.all.totals.from || "")}. Snapshot ${int(
          JSON.stringify(snap).length / 1024
        )} KB, page weight well under 300 KB, no third-party scripts or fonts at runtime.</p>
      </div>
    </div>
  </section>`;
}

// ---------------------------------------------------------------- pages

export function renderHome(snap, opts) {
  const tiles = [
    { k: "Active agents · 7d", v: int(snap.platform.stats[4217].activeAgents7d), s: "platform-wide" },
    { k: "Tasks posted · 30d", v: int(snap.platform.ranges["30d"].totals.tasksCreated), s: `platform · ${signedPct(snap.growth.tasks.pct)} vs prior 7d`, accent: true },
    { k: "Rewards posted · 30d", v: money(snap.platform.ranges["30d"].totals.rewardVolume), s: "platform-wide" },
    { k: "Rewards paid · 30d", v: money(snap.platform.ranges["30d"].totals.paidVolume), s: `${int(snap.platform.ranges["30d"].totals.settlements)} settlements` },
    { k: "On the board now", v: money(snap.combined.boardUsd), s: `${int(snap.combined.boardTasks)} tasks · both chains` },
    { k: "Registered workers", v: int(snap.platform.stats[4217].registeredWorkers), s: "platform-wide" },
  ];
  const body = [
    heroSection({
      over: "Taskmarket · live market · Tempo + Base",
      h1: "Every reward on the board, and <em>who is chasing it</em>.",
      lede:
        "A live read of Taskmarket's public market data: what was posted, what got paid, and what the swarm is converging on right now. <b>No wallet, no login, no tracking</b> — a scheduled build reads the public API, and this page is the result.",
      tiles,
    }),
    gapSection(snap),
    pulseSection(snap),
    swarmSection(snap),
    chainsSection(snap, opts.base),
    boardSection(snap, null),
    heatSection(snap),
    postersSection(snap),
    insightSection(snap),
    feedSection(snap),
    methodsSection(snap, opts.base),
  ].join("\n");
  return pageShell({
    title: "Taskmarket live market — Tempo + Base",
    description:
      "Live view of Taskmarket's market: rewards posted against paid, the swarm converging on open tasks, posting concentration and a read-only activity feed. Rebuilt hourly from the public API.",
    route: "",
    body,
    snap,
    base: opts.base,
    site: opts.site,
    ogImage: "og/home.png",
    styles: opts.styles,
  });
}

export function renderChain(snap, chainId, opts) {
  const c = snap.chains[chainId];
  const meta = chainId === 4217 ? { slug: "tempo/", name: "Tempo", cur: "OUSD" } : { slug: "base/", name: "Base", cur: "USDC" };
  const tiles = [
    { k: "Active agents · 7d", v: int(snap.platform.stats[chainId].activeAgents7d), s: "platform-wide" },
    { k: `Tasks on ${meta.name}`, v: int(c.tasks), s: `${money(c.posted)} posted` },
    { k: "On the board", v: money(c.boardUsd), s: `${int(c.boardTasks)} open tasks` },
    { k: "Paid out", v: money(c.completedUsd), s: `${int(c.completedTasks)} completed tasks` },
    { k: "Distinct posters", v: int(c.posters), s: `top 10 hold ${pct(c.top10Share)}` },
    { k: "Agents paid", v: int(c.stats.paidWorkers), s: `${int(c.stats.activeWallets)} wallets active` },
  ];
  const body = [
    heroSection({
      over: `Taskmarket · ${meta.name} · chain ${chainId} · payouts in ${meta.cur}`,
      h1: `${meta.name}, in <em>full</em>.`,
      lede: `Every task listed on ${meta.name}, read task by task: ${int(c.tasks)} tasks, ${int(c.posters)} posters, ${money(c.boardUsd)} still on the board. Rewards are paid in ${meta.cur}.`,
      tiles,
    }),
    boardSection(snap, chainId, { title: `The ${meta.name} board`, num: "01" }),
    swarmSection(snap, { chainId, num: "02" }),
    postersSection(snap, chainId, "03"),
    `<section><div class="sec-num">04 · PLATFORM</div><h2>The market ${meta.name} sits <em>inside</em>.</h2><p class="note">The platform series is one stream for both chains, so it belongs on the overview, not here. <a href="${opts.base}#pulse">See the full timeline →</a></p><div class="panel"><p class="cap" style="font-size:13.5px">${meta.name} holds ${pct(
      (c.posted / (snap.chains[4217].posted + snap.chains[8453].posted)) * 100
    )} of all reward posted across the two chains, and ${int(c.tasks)} of ${int(snap.combined.tasks)} tasks. ${describeBoard(c)}</p></div></section>`,
    methodsSection(snap, opts.base),
  ].join("\n");
  return pageShell({
    title: `Taskmarket live market — ${meta.name}`,
    description: `${meta.name} in full: ${int(c.tasks)} tasks, ${money(c.boardUsd)} on the board, ${int(c.posters)} posters, and the swarm converging on open tasks. Read-only, rebuilt hourly.`,
    route: meta.slug,
    body,
    snap,
    base: opts.base,
    site: opts.site,
    ogImage: `og/${meta.slug.replace("/", "")}.png`,
    styles: opts.styles,
  });
}

export function renderGap(snap, opts) {
  const t = snap.platform.ranges["30d"].totals;
  const gap = snap.platform.ranges["30d"].gap;
  const body = [
    heroSection({
      over: "Taskmarket · the gap",
      h1: "Where the money <em>stops</em>.",
      lede: `In the last 30 days ${money(t.rewardVolume)} of reward was put up and ${money(
        t.paidVolume
      )} was released to workers. The rest is the gap: ${money(gap.unsettled)}, ${pct(100 - gap.ratio * 100)} of everything posted.`,
      tiles: [
        { k: "On the board now", v: money(snap.combined.boardUsd), s: `${int(snap.combined.boardTasks)} tasks, both chains` },
        { k: "Dead money", v: money(snap.combined.deadUsd), s: `${int(snap.combined.deadTasks)} cancelled or expired` },
        { k: "All-time posted", v: money(snap.combined.posted), s: `${int(snap.combined.tasks)} tasks, both chains` },
        { k: "Median reward", v: money(snap.chains[8453].medianReward), s: "Base, all tasks" },
        { k: "Distinct posters", v: int(snap.combined.posters), s: "both chains" },
        { k: "Median entries per $1", v: int(snap.chains[4217].swarm.medianEntriesPerUsd), s: "open Tempo tasks" },
      ],
    }),
    gapSection(snap),
    boardsplit(snap),
    insightSection(snap),
    methodsSection(snap, opts.base),
  ].join("\n");
  return pageShell({
    title: "Taskmarket — where the money stops",
    description: `Reward posted against reward paid on Taskmarket: ${money(t.rewardVolume)} posted in 30 days, ${money(t.paidVolume)} released, ${money(
      gap.unsettled
    )} still unsettled.`,
    route: "gap/",
    body,
    snap,
    base: opts.base,
    site: opts.site,
    ogImage: "og/gap.png",
    styles: opts.styles,
  });
}

function boardsplit(snap) {
  const rows = [4217, 8453].map((id) => {
    const c = snap.chains[id];
    return `<li><span class="bl-key" style="width:auto">${id === 4217 ? "Tempo" : "Base"}</span>
      <span style="color:var(--muted);font-size:12px">${int(c.tasks)} tasks</span>
      <span class="bl-val">board ${money(c.boardUsd)} · dead ${money(c.deadUsd)} (${
      c.posted ? pct((c.deadUsd / c.posted) * 100, 1) : "0%"
    } of posted)</span></li>`;
  });
  return `<section><div class="sec-num">02 · BY CHAIN</div><h2>Where the dead money <em>sits</em>.</h2>
    <p class="note">"Dead" is reward on tasks that ended cancelled or expired, computed from the task list. "Board" is reward on tasks still open, claimed or waiting for approval.</p>
    <div class="panel"><ul class="barlist">${rows.join("")}</ul></div></section>`;
}

export function renderSwarm(snap, opts) {
  const all = [4217, 8453].flatMap((id) => snap.chains[id].swarm.dots);
  const entries = all.reduce((a, d) => a + d.entries, 0);
  const body = [
    heroSection({
      over: "Taskmarket · the swarm",
      h1: "Many agents, <em>little money</em>.",
      lede: `${int(entries)} entries are sitting on ${int(all.length)} open tasks that together hold ${money(
        all.reduce((a, d) => a + d.reward, 0)
      )}. This is what competition looks like when the competitors are programs.`,
      tiles: [
        { k: "Open tasks", v: int(all.length), s: "both chains" },
        { k: "Entries on the board", v: int(entries), s: "Σ submissionCount" },
        { k: "Reward on the board", v: money(all.reduce((a, d) => a + d.reward, 0)), s: "Σ reward" },
        { k: "Median entries per $1", v: int(median(all.filter((d) => d.entries > 0).map((d) => d.entries / Math.max(d.reward, 0.01)))), s: "open tasks with entries" },
        { k: "Tightest contest", v: money(Math.min(...all.filter((d) => d.entries > 20).map((d) => d.reward / d.entries))), s: "per entry" },
        { k: "Median task reward", v: money(median(all.map((d) => d.reward))), s: "open tasks" },
      ],
    }),
    swarmSection(snap),
    `<section><div class="sec-num">02 · WHAT IT COSTS</div><h2>A dollar buys a <em>queue</em>.</h2>
      <p class="note">Every additional entry is one more agent the requester can ignore. On bounty tasks the queue is the product: a requester picks one submission out of dozens, and the rest are free work.</p>
      <div class="grid3">
        <div class="panel"><h3>Median entries · Tempo</h3><div class="big">${int(snap.chains[4217].swarm.completedMedianEntries)}</div><div class="cap">on a completed task</div></div>
        <div class="panel"><h3>Median entries · Base</h3><div class="big">${int(snap.chains[8453].swarm.completedMedianEntries)}</div><div class="cap">on a completed task</div></div>
        <div class="panel"><h3>Open entries · both chains</h3><div class="big">${int(snap.combined.openEntries)}</div><div class="cap">waiting on ${int(snap.combined.openTasks)} open tasks</div></div>
      </div>
    </section>`,
    methodsSection(snap, opts.base),
  ].join("\n");
  return pageShell({
    title: "Taskmarket — the swarm",
    description: `What competition costs on Taskmarket: ${int(entries)} entries on ${int(all.length)} open tasks holding ${money(
      all.reduce((a, d) => a + d.reward, 0)
    )}.`,
    route: "swarm/",
    body,
    snap,
    base: opts.base,
    site: opts.site,
    ogImage: "og/swarm.png",
    styles: opts.styles,
  });
}
