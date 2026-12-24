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
const READS = /Current LINE Rename|line_renamed_name|parsed_client_level|parsed_membership_(?:tier|package)|FromRenamedName|parsePerRename|fastTrustRenamedName/;

test("only the owner's confirmation page and the importers touch the LINE rename", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const files = execFileSync("git", ["ls-files", "--", "*.js", "*.mjs", "*.ts"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\n").filter((file) => /^(?!isolated-qa)(?:[\w-]+-worker|shared)\//.test(file) && !/(?:^|\/)(?:tests?|test-runtime|live-baseline|isolated-qa|fixtures)\/|\.test\./.test(file));
  assert.ok(files.length > 200, "the scan must see the whole repository");
  const found = files.filter((file) => { try { return READS.test(readFileSync(root + file, "utf8")); } catch { return false; } });
  assert.deepEqual(found.filter((file) => !(file in ALLOWED)), []);
});
