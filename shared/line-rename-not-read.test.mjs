import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The owner may rename customers in LINE however they like. Names, levels and dates are read from
// their own fields, so nothing outside this list may touch the rename.
const ALLOWED = {
  "admin-worker/src/line-rename-draft.js": "turns an old rename into a draft",
  "admin-worker/src/owner-membership-correction.js": "shows the draft for the owner to confirm",
  "admin-worker/src/line-ofc-client-import.js": "stores the raw rename it was given",
  "member-pages-worker/src/member-app-api-runtime.js": "holds a row once sorted as a member for review, never shows its level",
  "immigrate-worker/src/internal-routes.ts": "stores the raw rename it was given",
};
// Kenji keeps the rename for now, by the owner's team's choice on 24 Dec 2026, until every old customer's
// fields are confirmed. The change that empties this list is its own pull request.
const KENJI_FOR_NOW = [
  "ai-worker/src/services/kenji-customer-reasoning.js",
  "immigrate-worker/netlify/functions/kenji-member-memory-context.mjs",
  "member-dashboard-chat-worker/src/kenji-line-customer-memory-runtime.mjs",
  "member-dashboard-chat-worker/src/payment-proof-intelligence.mjs",
  "member-pages-worker/src/kenji-owner-membership-context.js",
  "shared/kenji-member-memory-snapshot.mjs",
  "shared/my-mmd-fast-trust-source.mjs",
];
const READS = /Current LINE Rename|line_renamed_name|parsed_client_level|parsed_membership_(?:tier|package)|FromRenamedName|parsePerRename|fastTrustRenamedName/;

test("only the owner's confirmation page, the importers and, for now, Kenji touch the LINE rename", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const files = execFileSync("git", ["ls-files", "--", "*.js", "*.mjs", "*.ts"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\n").filter((file) => /^(?!isolated-qa)(?:[\w-]+-worker|shared)\//.test(file) && !/(?:^|\/)(?:tests?|test-runtime|live-baseline|isolated-qa|fixtures)\/|\.test\./.test(file));
  assert.ok(files.length > 200, "the scan must see the whole repository");
  const found = files.filter((file) => { try { return READS.test(readFileSync(root + file, "utf8")); } catch { return false; } });
  assert.deepEqual(found.filter((file) => !(file in ALLOWED)), KENJI_FOR_NOW);
});
