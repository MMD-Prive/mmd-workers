import assert from "node:assert/strict";
import test from "node:test";
import { kenjiCtaQa } from "./kenji-cta-qa.mjs";

test("verified Kenji landing page links Home to V Final", async () => {
  const request = new Request("https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta");
  const gateway = { fetch: () => Response.json({ fixture: true, member: "MMD-STAGING-CURRENT-01" }) };
  const response = await kenjiCtaQa(request, { QA_ENABLED: "true" }, {}, gateway);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<a href="\/my-mmd\/home"><i class="icon icon-home" aria-hidden="true"><\/i>หน้าหลัก<\/a>/);
});
