// Formatting + small stats helpers. All money arrives as base units (6 dp).

export const usd = (base) => Number(base || 0) / 1e6;

export function money(n, { cents = true } = {}) {
  const v = Number(n) || 0;
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1000)
    return "$" + (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k";
  if (Math.abs(v) >= 10) return "$" + Math.round(v).toLocaleString("en-US");
  if (Math.abs(v) >= 1) return "$" + v.toFixed(cents ? 2 : 0);
  if (Math.abs(v) >= 0.01) return "$" + v.toFixed(2);
  if (v === 0) return "$0";
  if (Math.abs(v) < 0.001) return "<$0.001";
  return "$" + v.toFixed(3);
}

export const int = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("en-US") : "—");

export function pct(n, digits = 0) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function signedPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(0)}%`;
}

export const sum = (xs, f = (x) => x) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);

export function median(xs) {
  const a = xs.map(Number).filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function quantile(xs, q) {
  const a = xs.map(Number).filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const i = Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * q)));
  return a[i];
}

// Monday-start UTC week key, e.g. 2026-11-23
export function weekStart(iso) {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}

export const dayKey = (iso) => new Date(iso).toISOString().slice(0, 10);

export function shortAddr(a) {
  if (!a || typeof a !== "string") return "—";
  return a.slice(0, 6) + "…" + a.slice(-4);
}

export function truncate(s, n) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
}

export function relTime(iso, from) {
  const ms = new Date(from).getTime() - new Date(iso).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// 2026-11-29 04:12 UTC
export function utcStamp(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(
    d.getUTCMinutes()
  )} UTC`;
}

export const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Compact number for chart axes: 1.2k, 439, 0.22
export function axisNum(n) {
  if (n === 0) return "0";
  const v = Math.abs(n);
  if (v >= 1000) return (n / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k";
  if (v >= 10) return String(Math.round(n));
  if (v >= 1) return n.toFixed(1).replace(/\.0$/, "");
  return n.toFixed(2);
}
