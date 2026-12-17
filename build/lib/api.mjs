// Taskmarket public API client.
// The API refuses browser-origin requests (no CORS), so every call here runs
// during the build and the result is baked into the static site.

const BASE = "https://api.taskmarket.dev";
const UA = "taskmarket-market-live/1.0 (+https://github.com/itsolaph/taskmarket-market-live)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseRetryAfterMs(header) {
  if (!header) return 0;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(60_000, Math.ceil(secs * 1000));
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) return Math.min(60_000, Math.max(0, dateMs - Date.now()));
  return 0;
}

export async function getJSON(path, { tries = 6, timeoutMs = 45000 } = {}) {
  const url = BASE + path;
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { accept: "application/json", "user-agent": UA },
        signal: ac.signal,
      });
      if (!res.ok) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
        const err = new Error(`HTTP ${res.status} for ${path}`);
        err.status = res.status;
        err.retryAfterMs = retryAfterMs;
        throw err;
      }
      const body = await res.json();
      clearTimeout(timer);
      return { body, fetchedAt: new Date().toISOString(), path };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      const status = err?.status;
      const nonRetryable = status >= 400 && status < 500 && status !== 429 && status !== 408;
      if (nonRetryable || i >= tries - 1) break;
      const jitter = Math.floor(Math.random() * 500);
      const backoffMs =
        status === 429
          ? Math.max(err.retryAfterMs || 0, Math.min(30_000, 2000 * 2 ** i)) + jitter
          : Math.max(err.retryAfterMs || 0, 700 * (i + 1)) + jitter;
      await sleep(backoffMs);
    }
  }
  throw new Error(`GET ${path} failed: ${lastErr?.message || lastErr}`);
}

// /api/tasks caps `limit` at 100 and paginates with a cursor that is bound to
// the sort order. Walk it to the end for a complete per-chain task list.
export async function getAllTasks(chainId, { pageDelayMs = 150 } = {}) {
  const out = [];
  let cursor = null;
  let pages = 0;
  const seen = new Set();
  for (;;) {
    if (pages > 0 && pageDelayMs > 0) await sleep(pageDelayMs);
    const q = new URLSearchParams({ chainId: String(chainId), sort: "newest", limit: "100" });
    if (cursor) q.set("cursor", cursor);
    const { body } = await getJSON(`/api/tasks?${q}`);
    for (const t of body.tasks || []) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
    pages++;
    cursor = body.hasMore ? body.nextCursor : null;
    if (!cursor || pages > 80) break;
  }
  return { tasks: out, pages };
}

export const CHAINS = [
  { id: 4217, slug: "tempo", name: "Tempo", currency: "OUSD" },
  { id: 8453, slug: "base", name: "Base", currency: "USDC" },
];
