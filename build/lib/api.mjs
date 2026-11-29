// Taskmarket public API client.
// The API refuses browser-origin requests (no CORS), so every call here runs
// during the build and the result is baked into the static site.

const BASE = "https://api.taskmarket.dev";
const UA = "taskmarket-market-live/1.0 (+https://github.com/0xmago77/taskmarket-market-live)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function getJSON(path, { tries = 4, timeoutMs = 45000 } = {}) {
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
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
      const body = await res.json();
      clearTimeout(timer);
      return { body, fetchedAt: new Date().toISOString(), path };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i < tries - 1) await sleep(700 * (i + 1));
    }
  }
  throw new Error(`GET ${path} failed: ${lastErr?.message || lastErr}`);
}

// /api/tasks caps `limit` at 100 and paginates with a cursor that is bound to
// the sort order. Walk it to the end for a complete per-chain task list.
export async function getAllTasks(chainId) {
  const out = [];
  let cursor = null;
  let pages = 0;
  const seen = new Set();
  for (;;) {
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
