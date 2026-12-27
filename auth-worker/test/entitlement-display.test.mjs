import assert from "node:assert/strict";
import test from "node:test";
import { applyEntitlementTier, entitlementTerm } from "../src/entitlement-display.js";
import { normalizeEntitlement } from "../src/member-entitlement-resolver.js";

const ON = { ENTITLEMENT_TIER_DISPLAY_ENABLED: "true" };
const row = (lifecycle, start, end, capability = "private_standard") => ({ capability, lifecycle, start_at: `${start}T00:00:00.000Z`, expire_at: `${end}T00:00:00.000Z` });
const snap = (...entitlements) => ({ source_status: "verified", member_blocked: false, entitlements });
const profile = (fields = {}, history = []) => ({ tier: "Member", membership_status: "checking", membership_expires_at: null, ...fields,
  customer_360: { member: { tier: "Member", membership_status: "checking" }, packages: { status: "checking", current_package: null, package_history: history }, membership_worlds: null } });
const show = (env, p, s) => { applyEntitlementTier(env, p, s); return [p.tier, p.membership_status, p.membership_expires_at]; };

test("verified rights are shown when no package row exists", () => {
  const p = profile();
  assert.deepEqual(show(ON, p, snap(row("active", "2026-12-23", "2028-06-20"))), ["Standard", "active", "2028-06-20"]);
  assert.equal(p.customer_360.member.tier, "Standard");
  assert.deepEqual(p.customer_360.membership_worlds.sigil, { state: "active", tier: "Standard", expiresAt: "2028-06-20" });
});
test("switch off changes nothing", () => {
  const p = profile(), before = structuredClone(p);
  applyEntitlementTier({}, p, snap(row("active", "2026-12-23", "2028-06-20")));
  assert.deepEqual(p, before);
});
test("an early renewal extends the shown expiry; a gap does not", () => {
  assert.equal(entitlementTerm(snap(row("active", "2026-01-10", "2027-01-10"), row("pending", "2027-01-10", "2028-01-10"))).end_date, "2028-01-10");
  assert.equal(entitlementTerm(snap(row("active", "2026-01-10", "2027-01-10"), row("pending", "2027-03-01", "2028-03-01"))).end_date, "2027-01-10");
});
test("a stale package row of the same tier takes the later expiry; another tier is left alone", () => {
  const s = snap(row("active", "2026-01-10", "2028-01-10"));
  assert.equal(show(ON, profile({ tier: "Standard", membership_status: "active", membership_expires_at: "2027-01-10" }, [{}]), s)[2], "2028-01-10");
  for (const tier of ["VIP", "Black Card", "Premium"]) assert.equal(show(ON, profile({ tier, membership_expires_at: "2027-01-10" }, [{}]), s)[0], tier);
});
test("expired and grace terms are never shown as active", () => {
  assert.deepEqual(show(ON, profile(), snap(row("expired", "2025-10-01", "2026-10-01"))), ["Standard", "expired", "2026-10-01"]);
  assert.equal(show(ON, profile(), snap(row("grace", "2025-12-15", "2026-12-15", "private_premium")))[1], "grace");
});
test("MMD Member rights are shown in the public world", () => {
  const p = profile();
  assert.deepEqual(show(ON, p, snap(row("active", "2026-12-23", "2027-12-23", "public_member"))), ["MMD Member", "active", "2027-12-23"]);
  assert.equal(p.customer_360.packages.current_package.code, "mmd_member");
  assert.deepEqual(p.customer_360.membership_worlds.public, { state: "active", tier: "MMD Member", expiresAt: "2027-12-23" });
  assert.equal(p.customer_360.membership_worlds.sigil.tier, null);
});
test("Elite is shown as Elite, ahead of MMD Member", () => {
  const elite = { ...row("active", "2026-12-23", "2028-12-23", "public_member"), package_code: "elite" };
  for (const s of [snap(elite), snap(row("active", "2026-12-23", "2027-12-23", "public_member"), elite)]) {
    const p = profile();
    assert.deepEqual(show(ON, p, s), ["Elite", "active", "2028-12-23"]);
    assert.deepEqual(p.customer_360.membership_worlds.public, { state: "active", tier: "Elite", expiresAt: "2028-12-23" });
  }
});
test("the row approval writes for a Public level is read back by its label", () => {
  const read = (label, extra = {}) => normalizeEntitlement({ fields: { capability: "public_member", entitlement_level: "public", target_package_label: label, ...extra } }).package_code;
  assert.deepEqual([read("Elite Membership"), read("MMD Member"), read("Something"), read("Elite Membership", { capability: "private_standard" })], ["elite", "mmd_member", "", ""]);
});
test("a usable private level comes before MMD Member; an ended one does not", () => {
  const mmd = row("active", "2026-12-23", "2027-12-23", "public_member");
  for (const [state, shown] of [["active", "Standard"], ["grace", "Standard"], ["expired", "MMD Member"]]) assert.equal(show(ON, profile(), snap(mmd, row(state, "2025-12-10", "2026-12-10")))[0], shown, state);
  assert.equal(show(ON, profile({ tier: "Standard", membership_expires_at: "2027-01-10" }, [{}]), snap(mmd))[0], "Standard", "a known package row is left alone");
});
for (const [name, s] of [
  ["an unknown Public package", snap({ ...row("active", "2026-12-23", "2028-12-23", "public_member"), package_code: "other" })],
  ["unverified source", { ...snap(row("active", "2026-01-10", "2027-01-10")), source_status: "unavailable" }],
  ["blocked member", { ...snap(row("active", "2026-01-10", "2027-01-10")), member_blocked: true }],
  ["revoked row", snap(row("active", "2026-01-10", "2027-01-10"), row("revoked", "2025-01-10", "2026-01-10"))],
  ["protected level", snap(row("active", "2026-01-10", "2027-01-10"), row("active", "2026-01-10", "2028-01-10", "vip"))],
  ["unreadable dates", snap({ capability: "private_standard", lifecycle: "active", start_at: null, expire_at: null })],
  ["no rights", snap()],
]) test(`stays "checking": ${name}`, () => assert.deepEqual(show(ON, profile(), s), ["Member", "checking", null]));
