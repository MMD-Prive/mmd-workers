import test from "node:test";
import assert from "node:assert/strict";
import { fixedTierExpiry } from "./src/fixed-tier-expiry.js";

const NOW = new Date("2026-10-11T12:00:00Z");
const m = (o) => ({ level: "svip", levelVerified: true, status: "active", ...o });

for (const level of ["vip","svip"]) {
  test(level+" membership lasts through July 31 Bangkok independent of bonus",()=>{
    const base=m({level,vipTerm:{state:"expired",expiresAt:"2026-01-01"}});
    assert.deepEqual(fixedTierExpiry(base,new Date("2028-07-31T16:59:59.999Z")),{expiresAt:"2028-07-31",lifecycle:"active"});
    assert.equal(fixedTierExpiry(base,new Date("2028-07-31T17:00:00Z")).lifecycle,"expired");
  });
  test(level+" explicit dates take precedence in both directions",()=>{
    for(const date of ["2028-09-17","2028-05-01"])
      assert.equal(fixedTierExpiry(m({level,renewalDueAt:date}),NOW).expiresAt,date);
    assert.equal(fixedTierExpiry(m({level,renewalDueAt:"2028-09-16T17:00:00Z"}),NOW).expiresAt,"2028-09-17");
    assert.equal(fixedTierExpiry(m({level,renewalDueAt:"2027-02-29"}),NOW).lifecycle,"checking");
  });
  test(level+" no reactivation",()=>{
    for(const status of ["expired","checking","pending_review","blocked","suspended","revoked","grace"])
      assert.equal(fixedTierExpiry(m({level,status}),NOW),null);
  });
}
test("unverified or display-only tier never qualifies", () => {
  assert.equal(fixedTierExpiry(m({ levelVerified: false }), NOW), null);
  assert.equal(fixedTierExpiry(null, NOW), null);
});
test("other tiers do not qualify", () => {
  for (const level of ["premium", "black_card", "red_card", "unknown", "guest"]) {
    assert.equal(fixedTierExpiry(m({ level }), NOW), null);
  }
});
test("blocked, suspended, revoked, pending_review are never overridden", () => {
  for (const status of ["blocked", "suspended", "revoked", "pending_review"]) {
    assert.equal(fixedTierExpiry(m({ status }), NOW), null);
  }
});
