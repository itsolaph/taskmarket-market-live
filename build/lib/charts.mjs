// Hand-built SVG charts. No chart library: the markup is generated at build
// time, so a phone gets plain SVG with no client-side rendering cost.
//
// Sizing note: each chart's viewBox width is close to the width it is displayed
// at, so the 12px axis type never gets scaled down into illegibility.

import { C } from "./tokens.mjs";
import { axisNum, esc } from "./util.mjs";

const OPEN = (w, h, label) =>
  `<svg viewBox="0 0 ${w} ${h}" class="chart" role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">`;
const CLOSE = "</svg>";
const px = (n) => Math.round(n * 10) / 10;

export function monthDay(bucket) {
  const d = new Date(bucket + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function niceMax(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / mag;
  const ladder = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  return (ladder.find((s) => n <= s + 1e-9) ?? 10) * mag;
}

const linePath = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${px(p.x)},${px(p.y)}`).join("");

function yAxis({ pad, width, maxVal, Y, yTicks, valueFormat }) {
  let out = "";
  for (let t = 0; t <= yTicks; t++) {
    const v = (maxVal / yTicks) * t;
    const y = Y(v);
    out += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${px(y)}" y2="${px(y)}" stroke="${C.line}" stroke-width="1" opacity="${
      t === 0 ? 0.85 : 0.3
    }"/>`;
    out += `<text x="${pad.l - 9}" y="${px(y + 4)}" text-anchor="end" class="ax">${esc(valueFormat(v))}</text>`;
  }
  return out;
}

/** Line / area time series. series: [{ key, color, area }] */
export function timeSeries({
  buckets,
  series,
  width = 540,
  height = 230,
  valueFormat = axisNum,
  label = "time series",
  yTicks = 3,
  compact = false,
}) {
  const pad = compact ? { l: 38, r: 8, t: 12, b: 24 } : { l: 46, r: 12, t: 16, b: 28 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const n = buckets.length;
  const maxVal = niceMax(Math.max(...series.flatMap((s) => buckets.map((b) => Number(b[s.key]) || 0)), 0));
  const X = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const Y = (v) => pad.t + ih - (Math.max(0, Number(v) || 0) / maxVal) * ih;

  let out = OPEN(width, height, label);
  out += yAxis({ pad, width, maxVal, Y, yTicks, valueFormat });

  for (const s of series) {
    const pts = buckets.map((b, i) => ({ x: X(i), y: Y(b[s.key]) }));
    if (s.area) {
      const base = Y(0);
      out += `<path d="${linePath(pts)}L${px(pts[n - 1].x)},${px(base)}L${px(pts[0].x)},${px(base)}Z" fill="${s.color}" opacity="0.14"/>`;
    }
    out += `<path d="${linePath(pts)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    out += `<circle cx="${px(pts[n - 1].x)}" cy="${px(pts[n - 1].y)}" r="3" fill="${s.color}"/>`;
  }
  for (const i of new Set([0, n - 1])) {
    out += `<text x="${px(X(i))}" y="${height - 9}" text-anchor="${i === 0 ? "start" : "end"}" class="ax">${esc(
      monthDay(buckets[i].bucket)
    )}</text>`;
  }
  out += CLOSE;
  return out;
}

/** Vertical bars for counts per bucket. */
export function bars({
  buckets,
  key,
  width = 540,
  height = 230,
  color = C.cream,
  label = "bars",
  valueFormat = (v) => axisNum(v),
  compact = false,
}) {
  const pad = compact ? { l: 38, r: 8, t: 12, b: 24 } : { l: 46, r: 12, t: 16, b: 28 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const n = buckets.length;
  const maxVal = niceMax(Math.max(...buckets.map((b) => Number(b[key]) || 0), 0));
  const step = iw / Math.max(n, 1);
  const bw = Math.max(1.5, Math.min(20, step * 0.66));
  const Y = (v) => pad.t + ih - ((Number(v) || 0) / maxVal) * ih;

  let out = OPEN(width, height, label);
  out += yAxis({ pad, width, maxVal, Y, yTicks: 2, valueFormat });
  buckets.forEach((b, i) => {
    const x = pad.l + i * step + (step - bw) / 2;
    const y = Y(b[key]);
    out += `<rect x="${px(x)}" y="${px(y)}" width="${px(bw)}" height="${px(Math.max(0, Y(0) - y))}" fill="${color}" opacity="${
      i === n - 1 ? 1 : 0.7
    }"><title>${esc(monthDay(b.bucket))}: ${esc(valueFormat(b[key]))}</title></rect>`;
  });
  for (const i of new Set([0, n - 1])) {
    if (!buckets[i]) continue;
    out += `<text x="${px(i === 0 ? pad.l : width - pad.r)}" y="${height - 9}" text-anchor="${
      i === 0 ? "start" : "end"
    }" class="ax">${esc(monthDay(buckets[i].bucket))}</text>`;
  }
  out += CLOSE;
  return out;
}

/** Cumulative posted vs paid, with the unsettled band between them. */
export function gapChart({ buckets, width = 1060, height = 340, label = "cumulative rewards posted and paid", compact = false }) {
  const pad = compact ? { l: 42, r: 10, t: 18, b: 26 } : { l: 58, r: 16, t: 26, b: 32 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const n = buckets.length;
  let posted = 0;
  let paid = 0;
  const rows = buckets.map((b) => {
    posted += Number(b.rewardVolume) / 1e6 || 0;
    paid += Number(b.paidVolume) / 1e6 || 0;
    return { bucket: b.bucket, posted, paid };
  });
  const maxVal = niceMax(posted);
  const X = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const Y = (v) => pad.t + ih - (v / maxVal) * ih;
  const top = rows.map((r, i) => ({ x: X(i), y: Y(r.posted) }));
  const bottom = rows.map((r, i) => ({ x: X(i), y: Y(r.paid) }));

  let out = OPEN(width, height, label);
  out += yAxis({ pad, width, maxVal, Y, yTicks: 4, valueFormat: (v) => "$" + axisNum(v) });
  out += `<path d="${linePath(top)}L${px(bottom[n - 1].x)},${px(bottom[n - 1].y)}${bottom
    .slice()
    .reverse()
    .map((p) => `L${px(p.x)},${px(p.y)}`)
    .join("")}Z" fill="${C.salmon}" opacity="0.2"/>`;
  out += `<path d="${linePath(top)}" fill="none" stroke="${C.cream}" stroke-width="2.2"/>`;
  out += `<path d="${linePath(bottom)}" fill="none" stroke="${C.magenta}" stroke-width="2.2"/>`;
  out += `<circle cx="${px(top[n - 1].x)}" cy="${px(top[n - 1].y)}" r="3.4" fill="${C.cream}"/>`;
  out += `<circle cx="${px(bottom[n - 1].x)}" cy="${px(bottom[n - 1].y)}" r="3.4" fill="${C.magenta}"/>`;

  const lastRow = rows[rows.length - 1];
  out += `<text x="${px(width - pad.r)}" y="${px(top[n - 1].y - 14)}" text-anchor="end" class="ax">$${axisNum(
    lastRow.posted
  )} posted</text>`;
  out += `<text x="${px(width - pad.r)}" y="${px(bottom[n - 1].y + 22)}" text-anchor="end" class="ax">$${axisNum(
    lastRow.paid
  )} paid</text>`;

  for (const i of new Set([0, n - 1])) {
    out += `<text x="${px(X(i))}" y="${height - 10}" text-anchor="${i === 0 ? "start" : "end"}" class="ax">${esc(
      monthDay(rows[i].bucket)
    )}</text>`;
  }
  out += CLOSE;
  return out;
}

/** Weekday × hour heatmap (row 0 = Sunday, UTC). */
export function heatmap({ heat, width = 1060, height = 300, label = "activity by weekday and hour, UTC", compact = false }) {
  const rows = heat.rowKeys;
  const cols = heat.colKeys;
  const pad = compact ? { l: 34, r: 4, t: 16, b: 22 } : { l: 46, r: 10, t: 22, b: 26 };
  const cw = (width - pad.l - pad.r) / cols.length;
  const ch = (height - pad.t - pad.b) / rows.length;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const cellCount = new Map(heat.cells.map((c) => [`${c.row}:${c.col}`, c]));

  const counts = heat.cells.map((c) => c.count).sort((a, b) => a - b);
  const lo = counts[Math.floor(counts.length * 0.15)] || 0;
  const hi = counts[Math.floor(counts.length * 0.995)] || 1;

  let out = OPEN(width, height, label);
  for (const r of rows) {
    const ri = Number(r);
    out += `<text x="${pad.l - 10}" y="${px(pad.t + ri * ch + ch / 2 + 4)}" text-anchor="end" class="ax">${days[ri] ?? r}</text>`;
  }
  for (const c of cols) {
    const ci = Number(c);
    if (ci % 3 !== 0) continue;
    out += `<text x="${px(pad.l + ci * cw + cw / 2)}" y="${height - 9}" text-anchor="middle" class="ax">${String(ci).padStart(
      2,
      "0"
    )}</text>`;
  }
  for (const r of rows) {
    for (const c of cols) {
      const cell = cellCount.get(`${r}:${c}`);
      const v = cell ? cell.count : 0;
      const t = Math.max(0, Math.min(1, (v - lo) / Math.max(hi - lo, 1)));
      const col = v === 0 ? C.line : t > 0.7 ? C.magenta : t > 0.35 ? C.salmon : "#8A4A4A";
      out += `<rect x="${px(pad.l + Number(c) * cw + 1)}" y="${px(pad.t + Number(r) * ch + 1)}" width="${px(
        cw - 2
      )}" height="${px(ch - 2)}" rx="2" fill="${col}" opacity="${px(v === 0 ? 0.25 : 0.3 + t * 0.7)}">${
        compact ? "" : `<title>${days[Number(r)]} ${String(c).padStart(2, "0")}:00 UTC — ${v} events</title>`
      }</rect>`;
    }
  }
  out += CLOSE;
  return out;
}

/** Open tasks: reward (log) against entries (sqrt). One dot per task, coloured by chain. */
export function swarmScatter({ dots, width = 1060, height = 420, label = "open tasks: reward against entries", compact = false }) {
  const pad = compact ? { l: 42, r: 10, t: 14, b: 40 } : { l: 62, r: 22, t: 20, b: 52 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const rewards = dots.map((d) => Math.max(d.reward, 0.01));
  const maxEntries = Math.max(...dots.map((d) => d.entries), 10);
  const minR = Math.min(...rewards, 0.02);
  const maxR = Math.max(...rewards, 1);
  const lr = (v) => Math.log10(Math.max(v, 0.01));
  const X = (r) => pad.l + ((lr(r) - lr(minR)) / Math.max(lr(maxR) - lr(minR), 0.2)) * iw;
  const Y = (e) => pad.t + ih - Math.sqrt(e / maxEntries) * ih;

  let out = OPEN(width, height, label);
  const yTicks = [0, 0.05, 0.2, 0.45, 0.8, 1].map((f) => Math.round(maxEntries * f * f));
  for (const v of [...new Set(yTicks)]) {
    out += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${px(Y(v))}" y2="${px(Y(v))}" stroke="${C.line}" stroke-width="1" opacity="${
      v === 0 ? 0.85 : 0.26
    }"/>`;
    out += `<text x="${pad.l - 10}" y="${px(Y(v) + 4)}" text-anchor="end" class="ax">${axisNum(v)}</text>`;
  }
  const ticks = (compact ? [0.1, 1, 10] : [0.02, 0.1, 0.5, 2, 10, 50]).filter((v) => v >= minR * 0.95 && v <= maxR * 1.05);
  for (const v of ticks) {
    out += `<line x1="${px(X(v))}" x2="${px(X(v))}" y1="${pad.t}" y2="${pad.t + ih}" stroke="${C.line}" stroke-width="1" opacity="0.2"/>`;
    out += `<text x="${px(X(v))}" y="${height - 26}" text-anchor="middle" class="ax">$${axisNum(v)}</text>`;
  }
  out += `<text x="${px(pad.l)}" y="${height - 6}" class="ax">reward per task (log)</text>`;
  out += `<text x="${px(width - pad.r)}" y="${pad.t - 6}" text-anchor="end" class="ax">entries</text>`;

  // Tasks that land on the same pixel (same reward, same entry count, same
  // chain) draw as one circle. Thousands of identical micro-bounties used to
  // stack into thousands of invisible duplicates and push the home page past
  // its size budget; the picture is unchanged, the tooltip carries the count.
  const sorted = dots.slice().sort((a, b) => b.reward - a.reward);
  const groups = new Map();
  for (const d of sorted) {
    const big = d.entries >= maxEntries * 0.5;
    const kind = big ? "big" : d.chain === "base" ? "base" : "tempo";
    const key = `${kind}|${px(X(d.reward))}|${px(Y(d.entries))}`;
    const g = groups.get(key);
    if (g) g.n += 1;
    else groups.set(key, { d, kind, n: 1 });
  }
  for (const { d, kind, n } of groups.values()) {
    if (kind === "big") {
      out += `<circle cx="${px(X(d.reward))}" cy="${px(Y(d.entries))}" r="${compact ? 4 : 5.5}" fill="${C.magenta}">`;
    } else if (kind === "base") {
      out += `<circle cx="${px(X(d.reward))}" cy="${px(Y(d.entries))}" r="${compact ? 2.6 : 3.6}" fill="none" stroke="${C.cream}" stroke-width="1.6" opacity="0.85">`;
    } else {
      out += `<circle cx="${px(X(d.reward))}" cy="${px(Y(d.entries))}" r="${compact ? 2.6 : 3.6}" fill="${C.salmon}" opacity="0.85">`;
    }
    const tip = n > 1 ? `${n} tasks incl. ${esc(d.ref)}` : esc(d.ref);
    out += `${compact ? "" : `<title>${tip} — $${d.reward} reward, ${d.entries} entries, ${d.chain}</title>`}</circle>`;
  }
  out += CLOSE;
  return out;
}

/** Horizontal bar list rendered as HTML (responsive, no SVG scaling issues). */
export function barList(rows, { formatValue = (n) => n, color = C.salmon } = {}) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return `<ul class="barlist">${rows
    .map(
      (r) => `<li><span class="bl-key">${esc(r.label ?? r.key)}</span>
      <span class="bl-track"><span class="bl-fill" style="width:${Math.max(2, (r.count / max) * 100).toFixed(1)}%;background:${color}"></span></span>
      <span class="bl-val">${esc(formatValue(r.count))}</span></li>`
    )
    .join("")}</ul>`;
}
