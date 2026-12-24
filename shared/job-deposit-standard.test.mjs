import test from "node:test";
import assert from "node:assert/strict";
import { jobDepositStandard } from "./job-deposit-standard.mjs";
const note = terms => "บันทึกงาน\n[SIGIL Pricing v1] " + JSON.stringify(terms) + "\n[MMD JOB X v1] {}";

test("a Public job is measured against the 20% it was sold with", () => {
  assert.deepEqual(jobDepositStandard(10000, note({ deposit_policy: "public_model_v1", deposit_minimum_percent: 20, deposit_minimum_thb: 2000, net_price_thb: 10000 })), { percent: 20, minimum_thb: 2000 });
  assert.deepEqual(jobDepositStandard(10000, undefined, note({ deposit_policy: "public_model_v1" })), { percent: 20, minimum_thb: 2000 });
});
test("the saved amount counts a discount, and is dropped once the job total changes", () => {
  const terms = note({ deposit_policy: "public_model_v1", deposit_minimum_percent: 20, deposit_minimum_thb: 2000, net_price_thb: 9000 });
  assert.equal(jobDepositStandard(9000, terms).minimum_thb, 2000);
  assert.equal(jobDepositStandard(12000, terms).minimum_thb, 2400);
});
test("a Curated job uses the agreed amount", () => {
  assert.deepEqual(jobDepositStandard(10000, note({ deposit_minimum_percent: null, deposit_minimum_thb: 1500, net_price_thb: 10000 })), { percent: 15, minimum_thb: 1500 });
});
test("jobs without readable terms keep 30%", () => {
  for (const notes of [[], [null], ["[SIGIL Pricing v1] {bad"], [note({ deposit_minimum_percent: 0 })], [note({ deposit_minimum_percent: 900 })]]) {
    assert.deepEqual(jobDepositStandard(10000, ...notes), { percent: 30, minimum_thb: 3000 });
  }
  assert.deepEqual(jobDepositStandard(null), { percent: 30, minimum_thb: null });
});
