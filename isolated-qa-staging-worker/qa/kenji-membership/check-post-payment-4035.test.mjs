import test from "node:test";
import assert from "node:assert/strict";
import { runConciergeCheck } from "./check-post-payment-4035.mjs";
import { compose4035 } from "./compose-4035.mjs";

test("Kenji isolated onboarding and renewal, offline",async()=>{
  const report=await runConciergeCheck();
  assert.equal(report.ok,true);
  assert.equal(report.cases.length,10);
  assert.equal(report.guards.length,25);
  assert.equal(report.baseline,4);
  assert.doesNotMatch(JSON.stringify(report),/https:\/\/(?!liff\.line\.me\/2012247942-w3oDpgpB|[a-z]+\.example\.invalid\/)/);
});
test("refuse other targets or changed QA bases",()=>{
  assert.throws(()=>compose4035([],{},"other","5afde846-928b-4148-a542-3b93f24952ee"),/QA base changed/);
  assert.throws(()=>compose4035([],{},"mmd-isolated-qa-staging","other"),/QA base changed/);
});
