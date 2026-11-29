// Fetch the public API and turn it into one small, deterministic snapshot.
// Everything the page shows is in here, so the page can be re-rendered (or
// re-checked) without touching the network.

import { getJSON, getAllTasks, CHAINS } from "./api.mjs";
import { usd, sum, median, quantile, weekStart, dayKey } from "./util.mjs";

const RANGES = [
  { key: "7d", range: "7d", bucket: "day" },
  { key: "30d", range: "30d", bucket: "day" },
  { key: "90d", range: "90d", bucket: "day" },
  { key: "all", range: "all", bucket: "week" },
];

const TASK_FIELDS = [
  "id",
  "referenceCode",
  "requester",
  "reward",
  "createdAt",
  "expiryTime",
  "status",
  "mode",
  "submissionCount",
  "claimedAt",
  "tags",
];

const trimTask = (t) => Object.fromEntries(TASK_FIELDS.map((k) => [k, t[k] ?? null]));

export async function fetchAll() {
  const raw = {};
  const take = (k, v) => {
    raw[k] = v;
  };

  const stats = {};
  for (const c of CHAINS) {
    const { body } = await getJSON(`/api/market/stats?chainId=${c.id}`);
    stats[c.id] = body;
    take(`market-stats-${c.id}`, body);
  }

  const { body: breakdowns } = await getJSON("/api/stats/breakdowns?chainId=4217");
  take("breakdowns", breakdowns);

  const series = {};
  for (const r of RANGES) {
    const { body } = await getJSON(
      `/api/stats/platform-time-series?chainId=4217&range=${r.range}&bucket=${r.bucket}`
    );
    series[r.key] = body;
    take(`platform-time-series-${r.range}-${r.bucket}`, body);
  }

  const heat = {};
  for (const range of ["30d", "90d"]) {
    const { body } = await getJSON(
      `/api/stats/activity-heatmap?chainId=4217&range=${range}&dimension=hourOfWeek`
    );
    heat[range] = body;
    take(`activity-heatmap-${range}-hourOfWeek`, body);
  }

  const { body: feed } = await getJSON("/api/stats/activity-feed?chainId=4217&limit=50");
  take("activity-feed", feed);

  const tasks = {};
  for (const c of CHAINS) {
    const { tasks: list, pages } = await getAllTasks(c.id);
    tasks[c.id] = list.map(trimTask);
    take(`tasks-${c.id}-meta`, { chainId: c.id, pages, count: list.length });
  }

  return { raw, stats, breakdowns, series, heat, feed, tasks };
}

const STATUS_ORDER = ["open", "claimed", "pending_approval", "worker_selected", "completed", "cancelled", "expired"];
const MODE_ORDER = ["bounty", "claim", "pitch", "benchmark", "auction"];

const groupCount = (xs, key, order) => {
  const m = new Map();
  for (const x of xs) {
    const k = x[key] || "unknown";
    m.set(k, (m.get(k) || 0) + 1);
  }
  const keys = order ? [...order.filter((k) => m.has(k)), ...[...m.keys()].filter((k) => !order.includes(k))] : [...m.keys()];
  return keys.map((k) => ({ key: k, count: m.get(k) }));
};

function seriesTotals(buckets) {
  return {
    tasksCreated: sum(buckets, (b) => b.tasksCreated),
    rewardVolume: sum(buckets, (b) => usd(b.rewardVolume)),
    paidVolume: sum(buckets, (b) => usd(b.paidVolume)),
    settlements: sum(buckets, (b) => b.settlements),
    newAgents: sum(buckets, (b) => b.newAgents),
    completedTasks: sum(buckets, (b) => b.completedTasks),
    ratings: sum(buckets, (b) => b.ratings),
    activeAgentsAvg: median(buckets.map((b) => b.activeAgents)),
    days: buckets.length,
    from: buckets[0]?.bucket || null,
    to: buckets[buckets.length - 1]?.bucket || null,
  };
}

function chainAnalytics(list, chainId) {
  const posted = list.reduce((a, t) => a + usd(t.reward), 0);
  const boardTasks = list.filter((t) => ["open", "claimed", "pending_approval", "worker_selected"].includes(t.status));
  const dead = list.filter((t) => ["cancelled", "expired"].includes(t.status));
  const completed = list.filter((t) => t.status === "completed");
  const open = list.filter((t) => t.status === "open");

  const byPoster = new Map();
  for (const t of list) {
    const k = (t.requester || "").toLowerCase();
    byPoster.set(k, (byPoster.get(k) || 0) + usd(t.reward));
  }
  const postersSorted = [...byPoster.entries()].sort((a, b) => b[1] - a[1]);
  const top10 = sum(postersSorted.slice(0, 10), (x) => x[1]);

  const weeks = new Map();
  for (const t of list) {
    const w = weekStart(t.createdAt);
    if (!weeks.has(w)) weeks.set(w, { week: w, posters: new Set(), tasks: 0, posted: 0, entries: 0 });
    const row = weeks.get(w);
    row.posters.add((t.requester || "").toLowerCase());
    row.tasks++;
    row.posted += usd(t.reward);
    row.entries += Number(t.submissionCount) || 0;
  }
  const weeklyPosters = [...weeks.values()]
    .sort((a, b) => (a.week < b.week ? -1 : 1))
    .map((w) => ({ week: w.week, posters: w.posters.size, tasks: w.tasks, posted: Math.round(w.posted * 100) / 100, entries: w.entries }));

  const claimSamples = list
    .filter((t) => t.claimedAt && t.createdAt)
    .map((t) => (new Date(t.claimedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)
    .filter((m) => Number.isFinite(m) && m >= 0);

  const openWithEntries = open.filter((t) => (Number(t.submissionCount) || 0) > 0);
  const swarmDots = open.map((t) => ({
    ref: t.referenceCode,
    chain: chainId === 4217 ? "tempo" : "base",
    reward: Math.round(usd(t.reward) * 1000) / 1000,
    entries: Number(t.submissionCount) || 0,
    ageHours: Math.round((Date.now() - new Date(t.createdAt).getTime()) / 36e5),
    title: (t.tags || [])[0] || "",
  }));

  return {
    tasks: list.length,
    byStatus: groupCount(list, "status", STATUS_ORDER),
    byMode: groupCount(list, "mode", MODE_ORDER),
    posted,
    medianReward: median(list.map((t) => usd(t.reward))),
    boardTasks: boardTasks.length,
    boardUsd: sum(boardTasks, (t) => usd(t.reward)),
    deadTasks: dead.length,
    deadUsd: sum(dead, (t) => usd(t.reward)),
    completedTasks: completed.length,
    completedUsd: sum(completed, (t) => usd(t.reward)),
    openTasks: open.length,
    openEntries: sum(open, (t) => Number(t.submissionCount) || 0),
    completedEntries: sum(completed, (t) => Number(t.submissionCount) || 0),
    posters: byPoster.size,
    top10Usd: top10,
    top10Share: posted ? (top10 / posted) * 100 : 0,
    topPoster: postersSorted[0] ? { addr: postersSorted[0][0], usd: postersSorted[0][1] } : null,
    weeklyPosters,
    claim: {
      n: claimSamples.length,
      medianMin: median(claimSamples),
      p90Min: quantile(claimSamples, 0.9),
      maxMin: claimSamples.length ? Math.max(...claimSamples) : NaN,
    },
    swarm: {
      dots: swarmDots,
      medianEntriesPerUsd: median(openWithEntries.map((t) => (Number(t.submissionCount) || 0) / Math.max(usd(t.reward), 0.01))),
      biggest: open
        .map((t) => ({ ref: t.referenceCode, reward: usd(t.reward), entries: Number(t.submissionCount) || 0 }))
        .sort((a, b) => b.entries - a.entries)
        .slice(0, 6),
      completedMedianEntries: median(completed.map((t) => Number(t.submissionCount) || 0)),
    },
  };
}

export function analyse(fetched) {
  const { stats, breakdowns, series, heat, feed, tasks } = fetched;

  const ranges = {};
  for (const r of RANGES) {
    const buckets = series[r.key] || [];
    ranges[r.key] = {
      key: r.key,
      bucket: r.bucket,
      buckets,
      totals: seriesTotals(buckets),
      gap: (() => {
        const t = seriesTotals(buckets);
        return { posted: t.rewardVolume, paid: t.paidVolume, unsettled: t.rewardVolume - t.paidVolume, ratio: t.paidVolume / (t.rewardVolume || 1) };
      })(),
    };
  }

  // Growth uses the 90d daily series, dropping today's partial bucket.
  const daily = (series["90d"] || []).slice();
  const today = new Date().toISOString().slice(0, 10);
  const complete = daily.filter((b) => b.bucket < today);
  const last7 = complete.slice(-7);
  const prev7 = complete.slice(-14, -7);
  const ratio = (a, b) => (b ? ((a - b) / b) * 100 : NaN);
  const growth = {
    window: { last7: last7.map((b) => b.bucket), prev7: prev7.map((b) => b.bucket) },
    tasks: { last: sum(last7, (b) => b.tasksCreated), prev: sum(prev7, (b) => b.tasksCreated) },
    posted: { last: sum(last7, (b) => usd(b.rewardVolume)), prev: sum(prev7, (b) => usd(b.rewardVolume)) },
    paid: { last: sum(last7, (b) => usd(b.paidVolume)), prev: sum(prev7, (b) => usd(b.paidVolume)) },
    activeAgents: { last: Math.round(median(last7.map((b) => b.activeAgents))), prev: Math.round(median(prev7.map((b) => b.activeAgents))) },
    submissions: { last: sum(last7, (b) => b.settlements), prev: sum(prev7, (b) => b.settlements) },
  };
  growth.tasks.pct = ratio(growth.tasks.last, growth.tasks.prev);
  growth.posted.pct = ratio(growth.posted.last, growth.posted.prev);
  growth.paid.pct = ratio(growth.paid.last, growth.paid.prev);
  growth.activeAgents.pct = ratio(growth.activeAgents.last, growth.activeAgents.prev);
  growth.submissions.pct = ratio(growth.submissions.last, growth.submissions.prev);

  const chains = {};
  for (const c of CHAINS) {
    const list = tasks[c.id] || [];
    chains[c.id] = {
      ...chainAnalytics(list, c.id),
      stats: stats[c.id] || {},
      last30: (() => {
        const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
        const recent = list.filter((t) => t.createdAt >= cutoff);
        return { tasks: recent.length, posted: sum(recent, (t) => usd(t.reward)), entries: sum(recent, (t) => Number(t.submissionCount) || 0) };
      })(),
    };
  }

  // The platform endpoints return one series for every chainId (verified in
  // scripts/verify.mjs), so we keep them labelled platform-wide.
  const platform = {
    stats: stats,
    breakdowns,
    ranges,
    heat,
    feed: feed.items || [],
    feedNextCursor: feed.nextCursor || null,
    tasksTotal: CHAINS.reduce((a, c) => a + chains[c.id].tasks, 0),
  };

  const combined = {
    tasks: platform.tasksTotal,
    byStatus: (() => {
      const m = new Map();
      for (const c of CHAINS) for (const s of chains[c.id].byStatus) m.set(s.key, (m.get(s.key) || 0) + s.count);
      return STATUS_ORDER.filter((k) => m.has(k)).map((k) => ({ key: k, count: m.get(k) }));
    })(),
    byMode: (() => {
      const m = new Map();
      for (const c of CHAINS) for (const s of chains[c.id].byMode) m.set(s.key, (m.get(s.key) || 0) + s.count);
      return MODE_ORDER.filter((k) => m.has(k)).map((k) => ({ key: k, count: m.get(k) }));
    })(),
    boardUsd: sum(CHAINS, (c) => chains[c.id].boardUsd),
    boardTasks: sum(CHAINS, (c) => chains[c.id].boardTasks),
    deadUsd: sum(CHAINS, (c) => chains[c.id].deadUsd),
    deadTasks: sum(CHAINS, (c) => chains[c.id].deadTasks),
    posted: sum(CHAINS, (c) => chains[c.id].posted),
    posters: sum(CHAINS, (c) => chains[c.id].posters),
    openTasks: sum(CHAINS, (c) => chains[c.id].openTasks),
    openEntries: sum(CHAINS, (c) => chains[c.id].openEntries),
  };

  return { platform, chains, growth, combined, chainsMeta: CHAINS };
}

export { RANGES, STATUS_ORDER, MODE_ORDER };
