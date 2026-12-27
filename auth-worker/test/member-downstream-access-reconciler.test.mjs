import test from "node:test";
import assert from "node:assert/strict";
import { resolveMemberEntitlements } from "../src/member-entitlement-resolver.js";
import { planDownstreamAccess } from "../src/member-downstream-access-reconciler.js";

const now = "2026-09-03T00:00:00.000Z";
const row = (capability, member_status = "active", extra = {}) => ({ fields: { capability, member_status, ...extra } });
const resolve = (rows) => resolveMemberEntitlements(rows, { now });

test("public, guest and red card never create private downstream grants", () => {
  for (const capability of ["public_member", "guest_pass", "red_card"]) {
    const plan = planDownstreamAccess(resolve([row(capability)]));
    assert.deepEqual(plan.drive.grant, []);
    assert.deepEqual(plan.telegram.grant, []);
  }
});

test("active standard grants standard Drive only", () => {
  const plan = planDownstreamAccess(resolve([row("private_standard")]));
  assert.deepEqual(plan.drive.grant, ["standard"]);
  assert.deepEqual(plan.telegram.grant, []);
});

test("active premium grants standard and premium Drive", () => {
  const plan = planDownstreamAccess(resolve([row("private_premium")]));
  assert.deepEqual(plan.drive.grant, ["standard", "premium"]);
});

test("grace retains existing grants but never adds", () => {
  const snapshot = resolve([row("private_premium", "grace", { expire_at: "2026-09-01T00:00:00.000Z", grace_until: "2026-09-08T00:00:00.000Z" })]);
  const plan = planDownstreamAccess(snapshot, { drive_layers: ["standard"], telegram_rooms: [] });
  assert.deepEqual(plan.drive.grant, []);
  assert.deepEqual(plan.drive.retain, ["standard"]);
  assert.deepEqual(plan.drive.revoke, []);
});

test("protected grace retains existing room but never creates one", () => {
  const snapshot = resolve([row("black_card", "grace", { expire_at: "2026-09-01T00:00:00.000Z", grace_until: "2026-09-08T00:00:00.000Z" })]);
  const empty = planDownstreamAccess(snapshot, { telegram_rooms: [] });
  assert.deepEqual(empty.telegram.grant, []);
  const existing = planDownstreamAccess(snapshot, { telegram_rooms: ["black"] });
  assert.deepEqual(existing.telegram.retain, ["black"]);
});

test("active protected capability derives room from resolver only", () => {
  const plan = planDownstreamAccess(resolve([row("black_card")]));
  assert.deepEqual(plan.telegram.grant, ["black"]);
});

test("Drive revokes expired or blocked grants while Telegram sends them to owner review", () => {
  const expired = resolve([row("private_premium", "expired")]);
  const expiredPlan = planDownstreamAccess(expired, { drive_layers: ["standard", "premium"], telegram_rooms: ["black"] });
  assert.deepEqual(expiredPlan.drive.revoke, ["standard", "premium"]);
  assert.deepEqual(expiredPlan.telegram.revoke, []);
  assert.equal(expiredPlan.telegram.review.black.state, "review");

  const blocked = resolve([row("black_card", "blocked")]);
  const blockedPlan = planDownstreamAccess(blocked, { drive_layers: ["standard", "premium"], telegram_rooms: ["black"] });
  assert.deepEqual(blockedPlan.telegram.revoke, []);
  assert.equal(blockedPlan.telegram.review.black.reason, "membership_blocked");
});

test("VIP and Black Card produce one canonical Black Room action", () => {
  assert.deepEqual(planDownstreamAccess(resolve([row("vip"), row("black_card")])).telegram.grant, ["black"]);
});

test("Owner-approved SVIP keeps authorized Black Room access after a VIP upgrade", () => {
  const snapshot = resolve([row("vip"), row("svip", "active", { source: "owner_grant" })]);
  const plan = planDownstreamAccess(snapshot, { telegram_rooms: ["black"] });
  assert.deepEqual(plan.telegram.grant, ["svip"]);
  assert.deepEqual(plan.telegram.retain, ["black"]);
  assert.deepEqual(plan.telegram.revoke, []);
});

test("SVIP alone grants Inner Chamber only with explicit owner evidence", () => {
  assert.deepEqual(planDownstreamAccess(resolve([row("svip", "active", { source: "owner_grant" })])).telegram.grant, ["svip"]);
  const ambiguous = planDownstreamAccess(resolve([row("svip", "active", { source: "manual" })]));
  assert.deepEqual(ambiguous.telegram.grant, []);
  assert.equal(ambiguous.telegram.review.svip.reason, "svip_owner_approval_unverified");
});

test("Previous authorized VIP history preserves only existing Black Room access", () => {
  const snapshot = resolve([
    row("vip", "expired", { source: "owner_grant", start_at: "2026-01-01", expire_at: "2026-06-01" }),
    row("svip", "active", { source: "owner_grant" }),
  ]);
  assert.deepEqual(planDownstreamAccess(snapshot).telegram.grant, ["svip"]);
  assert.deepEqual(planDownstreamAccess(snapshot, { telegram_rooms: ["black"] }).telegram.retain, ["black"]);
});

test("An unavailable snapshot cannot plan a protected room grant or removal", () => {
  const plan = planDownstreamAccess({ ...resolve([row("vip")]), source_status: "unavailable" }, { telegram_rooms: ["black"] });
  assert.deepEqual(plan.telegram.grant, []);
  assert.deepEqual(plan.telegram.revoke, []);
  assert.equal(plan.telegram.review.black.reason, "authority_unavailable");
});
