// Build, verify and publish dist/ to the gh-pages branch in one command.
//
//   npm run deploy                      push to the repo this clone points at
//   DEPLOY_REMOTE=... npm run deploy    push somewhere else
//
// The same script runs inside .github/workflows/publish.yml, so a local deploy
// and a scheduled deploy produce byte-identical output from the same API state.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: "inherit" });

const remote =
  process.env.DEPLOY_REMOTE ||
  execFileSync("git", ["config", "--get", "remote.origin.url"], { cwd: ROOT, encoding: "utf8" }).trim();

console.log(`[deploy] building`);
run(process.execPath, ["build/index.mjs"]);
console.log(`[deploy] checking`);
run(process.execPath, ["scripts/check.mjs"]);

if (existsSync(join(DIST, ".git"))) rmSync(join(DIST, ".git"), { recursive: true, force: true });
const stamp = new Date().toISOString();
run("git", ["init", "-q", "-b", "gh-pages"], DIST);
run("git", ["add", "-A"], DIST);
run(
  "git",
  ["-c", "user.name=market-live", "-c", "user.email=market-live@users.noreply.github.com", "commit", "-q", "-m", `market snapshot ${stamp}`],
  DIST
);
run("git", ["remote", "add", "origin", remote], DIST);
run("git", ["push", "-q", "-f", "origin", "HEAD:gh-pages"], DIST);
console.log(`[deploy] pushed gh-pages to ${remote.replace(/:[^:@/]+@/, ":***@")} at ${stamp}`);
