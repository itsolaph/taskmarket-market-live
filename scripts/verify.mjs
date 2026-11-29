// Independent re-check of the published snapshot against the live API.
//
// It re-fetches everything and recomputes the numbers that do not change with
// time (stats, series buckets that are already closed, and per-chain totals
// restricted to tasks created before the snapshot's cutoff). Any difference is
// a hard failure. Run after `npm run build`, or on its own.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getJSON, getAllTasks, CHAINS } from "../build/lib/api.mjs";
import { usd, int } from "../build/lib/util.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const snap = JSON.parse(readFileSync(join(ROOT, "dist/data/snapshot.json"), "utf8"));

let failures = 0;
const rows = [];
function compare(name, a, b) {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) failures++;
  rows.push({ name, snapshot: a, live: b, ok });
}

// 1. Headline numbers, per chain.
for (const c of CHAINS) {
  const { body } = await getJSON(`/api/market/stats?chainId=${c.id}`);
  compare(`market/stats ${c.id}`, snap.platform.stats[c.id], body);
}

// 2. The scope claim: breakdowns are byte-identical for both chainIds.
const { body: bdT } = await getJSON("/api/stats/breakdowns?chainId=4217");
const { body: bdB } = await getJSON("/api/stats/breakdowns?chainId=8453");
const sameScope = JSON.stringify(bdT) === JSON.stringify(bdB);
if (!sameScope) failures++;
rows.push({ name: "breakdowns answer the same for 4217 and 8453", snapshot: "identical", live: sameScope ? "identical" : "different", ok: sameScope });
compare("breakdowns vs snapshot", snap.platform.breakdowns, bdT);

// 3. Series: closed buckets must reproduce exactly.
const today = new Date().toISOString().slice(0, 10);
for (const [key, range, bucket] of [
  ["30d", "30d", "day"],
  ["90d", "90d", "day"],
  ["all", "all", "week"],
]) {
  const { body } = await getJSON(`/api/stats/platform-time-series?chainId=4217&range=${range}&bucket=${bucket}`);
  const byBucket = new Map(snap.platform.ranges[key].buckets.map((b) => [b.bucket, b]));
  const shared = body.filter((b) => b.bucket < today && byBucket.has(b.bucket));
  const totals = { tasksCreated: 0, rewardVolume: 0, paidVolume: 0 };
  const liveTotals = { tasksCreated: 0, rewardVolume: 0, paidVolume: 0 };
  for (const b of shared) {
    const s = byBucket.get(b.bucket);
    totals.tasksCreated += s.tasksCreated;
    totals.rewardVolume += Number(s.rewardVolume);
    totals.paidVolume += Number(s.paidVolume);
    liveTotals.tasksCreated += b.tasksCreated;
    liveTotals.rewardVolume += Number(b.rewardVolume);
    liveTotals.paidVolume += Number(b.paidVolume);
  }
  compare(`series ${key}: closed buckets (${shared.length})`, totals, liveTotals);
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
