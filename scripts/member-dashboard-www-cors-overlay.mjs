// Offline overlay for the live member-dashboard-chat-worker module. No network, no upload.
// Usage: node scripts/member-dashboard-www-cors-overlay.mjs <live-module> <candidate>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DEF = "async function handleMemberLiffFrontGate(request, env) {";
const ANCHOR = `  headers.set("x-mmd-upstream-service", "member-pages-worker");
  return new Response(upstreamResponse.body, {`;
export const MARK = 'headers.set("access-control-allow-credentials", "true");';
const PATCH = ANCHOR.replace("  return new", `  if (request.method === "GET" && MEMBER_DASHBOARD_API_PATHS.has(new URL(request.url).pathname) && request.headers.get("origin") === "https://www.mmdbkk.com") {
    headers.set("access-control-allow-origin", "https://www.mmdbkk.com");
    ${MARK}
    headers.append("vary", "Origin");
  }
  return new`);

export function applyOverlay(code) {
  assert.equal(code.split(DEF).length, 2, "front gate drift");
  assert.match(code, /MEMBER_DASHBOARD_API_PATHS = [^;]*new Set\(\["\/api\/member\/dashboard", "\/api\/member\/dashboard\/"\]\)/, "path list drift");
  const start = code.indexOf(DEF), end = code.indexOf("\n}\n", start) + 3;
  const fn = code.slice(start, end);
  assert.ok(!fn.includes("access-control-allow-credentials"), "already applied");
  assert.equal(fn.split(ANCHOR).length, 2, "anchor drift");
  return code.slice(0, start) + fn.replace(ANCHOR, () => PATCH) + code.slice(end);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  const live = readFileSync(input), candidate = Buffer.from(applyOverlay(live.toString("utf8")));
  assert.deepEqual(Buffer.from(live.toString("utf8")), live, "invalid source encoding");
  writeFileSync(output, candidate, { flag: "wx" });
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  console.log(JSON.stringify({ live: sha(live), candidate: sha(candidate), added: candidate.length - live.length }));
}
