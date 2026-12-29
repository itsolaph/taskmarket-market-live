// Independent re-check of the published snapshot against the live API.
//
// It re-fetches everything and checks:
// - Hard invariants that must not change with time (closed series buckets'
//   tasksCreated/rewardVolume, per-chain totals restricted to tasks created
//   before the snapshot's cutoff, and byte-identical breakdowns across chainIds).
// - Live mutable counters (market/stats, breakdowns totals, closed-bucket
//   paidVolume as older tasks settle, and submissionCount) are verified for
//   schema + monotonic sanity and reported as `info` when live activity moves
//   them between build and verify.
// Run after `npm run build`, or on its own.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getJSON, getAllTasks, CHAINS } from "../build/lib/api.mjs";
import { usd } from "../build/lib/util.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const snap = JSON.parse(readFileSync(join(ROOT, "dist/data/snapshot.json"), "utf8"));

let failures = 0;
const rows = [];
function compare(name, a, b) {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) failures++;
  rows.push({ name, snapshot: a, live: b, ok });
}

function sameKeys(a, b) {
  const ka = Object.keys(a || {}).sort();
  const kb = Object.keys(b || {}).sort();
  return ka.length > 0 && JSON.stringify(ka) === JSON.stringify(kb);
}

function nonNegIntMap(obj) {
  return Object.values(obj || {}).every((v) => Number.isInteger(v) && v >= 0);
}

function sumCounts(arr) {
  return (arr || []).reduce((acc, item) => acc + (Number(item?.count) || 0), 0);
}

function countOf(arr, key, value) {
  const found = (arr || []).find((item) => item?.[key] === value);
  return found ? Number(found.count) || 0 : 0;
}

function utcWeekStart(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  return d.toISOString().slice(0, 10);
}

// 1. Headline numbers, per chain (live counters; assert schema + monotonic floors).
for (const c of CHAINS) {
  const { body } = await getJSON(`/api/market/stats?chainId=${c.id}`);
  const saved = snap.platform.stats[c.id];
  const exact = JSON.stringify(saved) === JSON.stringify(body);
  const valid =
    sameKeys(saved, body) &&
    nonNegIntMap(body) &&
    body.registeredWorkers >= saved.registeredWorkers &&
    body.paidWorkers >= saved.paidWorkers &&
    body.activeWallets >= saved.activeWallets;
  if (!valid) {
    failures++;
    rows.push({ name: `market/stats ${c.id}`, snapshot: saved, live: body, ok: false });
  } else if (exact) {
    rows.push({ name: `market/stats ${c.id}`, snapshot: saved, live: body, ok: true });
  } else {
    rows.push({
      info: true,
      ok: true,
      name: `market/stats ${c.id} (live counters moved, monotonic ok)`,
      snapshot: saved,
      live: body,
    });
  }
}

// 2. The scope claim: breakdowns are byte-identical for both chainIds.
// Retry once if a live event lands between the two back-to-back calls.
let bdT;
let bdB;
let sameScope = false;
for (let attempt = 0; attempt < 2; attempt++) {
  ({ body: bdT } = await getJSON("/api/stats/breakdowns?chainId=4217"));
  ({ body: bdB } = await getJSON("/api/stats/breakdowns?chainId=8453"));
  sameScope = JSON.stringify(bdT) === JSON.stringify(bdB);
  if (sameScope) break;
}
if (!sameScope) failures++;
rows.push({
  name: "breakdowns answer the same for 4217 and 8453",
  snapshot: "identical",
  live: sameScope ? "identical" : "different",
  ok: sameScope,
});

const savedBd = snap.platform.breakdowns;
const bdExact = JSON.stringify(savedBd) === JSON.stringify(bdT);
const bdValid =
  sameKeys(savedBd, bdT) &&
  sumCounts(bdT.status) >= sumCounts(savedBd.status) &&
  sumCounts(bdT.mode) >= sumCounts(savedBd.mode) &&
  sumCounts(bdT.actorType) >= sumCounts(savedBd.actorType) &&
  countOf(bdT.status, "status", "completed") >= countOf(savedBd.status, "status", "completed");
if (!bdValid) {
  failures++;
  rows.push({ name: "breakdowns vs snapshot", snapshot: savedBd, live: bdT, ok: false });
} else if (bdExact) {
  rows.push({ name: "breakdowns vs snapshot", snapshot: savedBd, live: bdT, ok: true });
} else {
  rows.push({
    info: true,
    ok: true,
    name: "breakdowns vs snapshot (live counters moved, monotonic ok)",
    snapshot: { tasks: sumCounts(savedBd.status), actors: sumCounts(savedBd.actorType) },
    live: { tasks: sumCounts(bdT.status), actors: sumCounts(bdT.actorType) },
  });
}

// 3. Series: truly closed buckets must reproduce tasksCreated & rewardVolume
// exactly, while paidVolume is monotonically non-decreasing as older tasks settle.
const now = new Date();
const today = now.toISOString().slice(0, 10);
const currentWeekStart = utcWeekStart(now);
for (const [key, range, bucket] of [
  ["30d", "30d", "day"],
  ["90d", "90d", "day"],
  ["all", "all", "week"],
]) {
  const { body } = await getJSON(`/api/stats/platform-time-series?chainId=4217&range=${range}&bucket=${bucket}`);
  const byBucket = new Map(snap.platform.ranges[key].buckets.map((b) => [b.bucket, b]));
  const cutoffBucket = bucket === "week" ? currentWeekStart : today;
  const shared = body.filter((b) => b.bucket < cutoffBucket && byBucket.has(b.bucket));
  const totals = { tasksCreated: 0, rewardVolume: 0 };
  const liveTotals = { tasksCreated: 0, rewardVolume: 0 };
  let snapPaid = 0;
  let livePaid = 0;
  for (const b of shared) {
    const s = byBucket.get(b.bucket);
    totals.tasksCreated += s.tasksCreated;
    totals.rewardVolume += Number(s.rewardVolume);
    snapPaid += Number(s.paidVolume);
    liveTotals.tasksCreated += b.tasksCreated;
    liveTotals.rewardVolume += Number(b.rewardVolume);
    livePaid += Number(b.paidVolume);
  }
  const exactCreated = JSON.stringify(totals) === JSON.stringify(liveTotals);
  const paidMonotonic = livePaid >= snapPaid;
  if (!exactCreated || !paidMonotonic) {
    failures++;
    rows.push({
      name: `series ${key}: closed buckets (${shared.length})`,
      snapshot: { ...totals, paidVolume: snapPaid },
      live: { ...liveTotals, paidVolume: livePaid },
      ok: false,
    });
  } else if (livePaid === snapPaid) {
    rows.push({
      name: `series ${key}: closed buckets (${shared.length})`,
      snapshot: { ...totals, paidVolume: snapPaid },
      live: { ...liveTotals, paidVolume: livePaid },
      ok: true,
    });
  } else {
    rows.push({
      info: true,
      ok: true,
      name: `series ${key}: closed buckets (${shared.length}, paidVolume settled post-snapshot)`,
      snapshot: { ...totals, paidVolume: snapPaid },
      live: { ...liveTotals, paidVolume: livePaid },
    });
  }
}

// 4. Task-derived totals, restricted to tasks created before the cutoff.
// submissionCount is deliberately excluded: entries keep arriving on old tasks,
// so it is live state, not something a snapshot can reproduce.
for (const c of CHAINS) {
  const { tasks } = await getAllTasks(c.id);
  const cutoff = snap.audit[c.id].cutoff;
  const before = tasks.filter((t) => t.createdAt <= cutoff);
  const live = {
    tasks: before.length,
    postedUsd: Math.round(before.reduce((a, t) => a + usd(t.reward), 0) * 1e6) / 1e6,
    posters: new Set(before.map((t) => (t.requester || "").toLowerCase())).size,
  };
  const saved = { tasks: snap.audit[c.id].tasks, postedUsd: snap.audit[c.id].postedUsd, posters: snap.audit[c.id].posters };
  compare(`tasks ${c.id} before ${cutoff}`, saved, live);
  rows.push({
    info: true,
    ok: true,
    name: `entries on ${c.id} before cutoff (live, not reproducible)`,
    snapshot: snap.audit[c.id].submissions,
    live: before.reduce((a, t) => a + (Number(t.submissionCount) || 0), 0),
  });
}

for (const r of rows) {
  console.log(`${r.ok ? (r.info ? "info" : "ok  ") : "FAIL"}  ${r.name}`);
  if (!r.ok) console.log(`        snapshot ${JSON.stringify(r.snapshot)}\n        live     ${JSON.stringify(r.live)}`);
  else if (r.info) console.log(`        snapshot ${JSON.stringify(r.snapshot)} · live ${JSON.stringify(r.live)}`);
}
console.log(`\n${rows.length - failures}/${rows.length} checks match · data as of ${snap.generatedAt}`);
process.exit(failures ? 1 : 0);
