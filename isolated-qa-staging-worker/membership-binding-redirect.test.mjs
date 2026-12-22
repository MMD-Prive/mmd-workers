import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// On Cloudflare a Request with redirect "error" is rejected before the service
// binding is called (Node accepts it), so Home's membership read answered 503
// on staging while tests passed. Worker-side calls must use "manual".
test("Home membership calls member-pages-line-qa with redirect manual", async () => {
  const source = await readFile(new URL("./next-lv/hardlock-home.mjs", import.meta.url), "utf8");
  const call = source.match(/env\.QA_MEMBER_PAGES\.fetch\(new Request\('https:\/\/member-pages-line-qa\.internal\/home\/membership', \{\s*method:'POST', redirect:'(\w+)'/);
  assert.ok(call, "membership binding call not found");
  assert.equal(call[1], "manual");
  const homeCall = source.slice(source.indexOf("const secret =", call.index - 350), call.index + 500);
  assert.match(homeCall, /const secret = env\.QA_HOME_MEMBERSHIP_SECRET/);
  assert.match(homeCall, /'x-mmd-qa-home-membership-secret':secret/);
  assert.doesNotMatch(homeCall, /QA_AUTH_RESOLVER_SECRET|x-mmd-member-resolver-secret/);
  assert.doesNotMatch(homeCall, /redirect:\s*['"]error['"]/);
});
