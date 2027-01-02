import test from "node:test";
import assert from "node:assert/strict";

import {
  groupEntitlementsByMember,
  lifecycleMode, readLifecycleSubject, readRenewalGuard, reconcileGuardedLifecycle, snapshotReview,
  runLifecycleReconciliation,
} from "../src/member-lifecycle-reconciliation.js";

import { resolveMemberEntitlements } from "../src/member-entitlement-resolver.js";

const NOW = Date.parse("2026-09-03T00:00:00.000Z");

test("groups rows for the same member across email and LINE aliases", () => {
  const rows = [
    row("a", { member_email: "member@example.com", line_user_id: "U11111111111111111111111111111111", capability: "private_standard", member_lifecycle_status: "active" }),
    row("b", { line_user_id: "U11111111111111111111111111111111", telegram_user_id: "123456789", capability: "vip", member_lifecycle_status: "active" }),
  ];
  const groups = groupEntitlementsByMember(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].member_email, "member@example.com");
  assert.equal(groups[0].telegram_user_id, "123456789");
  assert.equal(groups[0].records.length, 2);
});

test("scheduled sweep derives grace from expire_at and sends canonical identity to reconciliation", async () => {
  const seen = [];
  const env = fixtureEnv([
    row("grace", {
      member_email: "member@example.com",
      telegram_user_id: "123456789",
      capability: "private_premium",
      member_lifecycle_status: "active",
      expire_at: "2026-09-01T00:00:00.000Z",
    }),
  ]);

  const summary = await runLifecycleReconciliation(env, {
    now: NOW,
    mode: "apply",
    async reconcileMember(identity, snapshot) {
      seen.push({ identity, snapshot });
      return { ok: true, http_status: 200 };
    },
  });

  assert.equal(summary.authority, "my_mmd_entitlement_resolver_v1");
  assert.equal(summary.reconciled, 1);
  assert.deepEqual(seen[0].identity, {
    member_email: "member@example.com",
    line_user_id: "",
    telegram_user_id: "123456789",
  });
  assert.deepEqual(seen[0].snapshot.capability_state.grace, ["private_premium"]);
  assert.equal(seen[0].snapshot.access.new_drive_grants_allowed, false);
  assert.equal(seen[0].snapshot.access.new_telegram_grants_allowed, false);
});

test("scheduled sweep derives expired after grace and still reconciles downstream removal", async () => {
  let snapshot;
  const env = fixtureEnv([
    row("expired", {
      member_email: "member@example.com",
      capability: "private_standard",
      member_lifecycle_status: "active",
      expire_at: "2026-08-10T00:00:00.000Z",
    }),
  ]);

  const summary = await runLifecycleReconciliation(env, {
    now: NOW,
    mode: "apply",
    async reconcileMember(_identity, resolved) {
      snapshot = resolved;
      return { ok: true, http_status: 200 };
    },
  });

  assert.equal(summary.reconciled, 1);
  assert.deepEqual(snapshot.capability_state.active, []);
  assert.deepEqual(snapshot.capability_state.grace, []);
  assert.deepEqual(snapshot.capability_state.inactive, ["private_standard"]);
});

test("Guest Pass receives no grace during scheduled evaluation", async () => {
  let snapshot;
  const env = fixtureEnv([
    row("guest", {
      member_email: "guest@example.com",
      capability: "guest_pass",
      member_lifecycle_status: "active",
      expire_at: "2026-09-02T00:00:00.000Z",
    }),
  ]);
  await runLifecycleReconciliation(env, {
    now: NOW,
    mode: "apply",
    async reconcileMember(_identity, resolved) {
      snapshot = resolved;
      return { ok: true, http_status: 200 };
    },
  });
  assert.deepEqual(snapshot.capability_state.grace, []);
  assert.deepEqual(snapshot.capability_state.inactive, ["guest_pass"]);
});

test("sweep fails closed when member count exceeds configured cap", async () => {
  const env = fixtureEnv([
    row("one", { member_email: "one@example.com", capability: "private_standard", member_lifecycle_status: "active" }),
    row("two", { member_email: "two@example.com", capability: "private_standard", member_lifecycle_status: "active" }),
  ]);
  env.LIFECYCLE_RECONCILIATION_MAX_MEMBERS = "1";
  await assert.rejects(() => runLifecycleReconciliation(env, {
    now: NOW,
    mode: "apply",
    reconcileMember: async () => ({ ok: true }),
  }), /lifecycle_member_limit_exceeded_2_1/);
});

test("disabled lifecycle worker does not touch Airtable or downstream", async () => {
  let called = false;
  const summary = await runLifecycleReconciliation({ LIFECYCLE_RECONCILIATION_ENABLED: "false" }, {
    reconcileMember: async () => { called = true; return { ok: true }; },
  });
  assert.equal(summary.disabled, true);
  assert.equal(called, false);
});

function row(id, fields) { return { id, fields }; }

function fixtureEnv(records) {
  return {
    LIFECYCLE_RECONCILIATION_APPLY_ENABLED: "true",
    AIRTABLE_API_KEY: "test-key",
    AIRTABLE_BASE_ID: "app-test",
    AIRTABLE_TABLE_MEMBER_ENTITLEMENTS: "MMD — Member Entitlements",
    AIRTABLE_HTTP: {
      async fetch() {
        return new Response(JSON.stringify({ records }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  };
}


const ID = { member_email: "person@example.com", line_user_id: "", telegram_user_id: "" };
const TG = { ...ID, telegram_user_id: "123456789" };
const snapshot = (...fields) => ({ ...resolveMemberEntitlements(fields.map((f, i) => row(String(i), f)), { now: NOW }), source_status: "verified" });
const active = (capability = "private_premium", extra = {}) => snapshot({ capability, member_lifecycle_status: "active", expire_at: "2027-01-01", ...extra });
const expired = (capability = "private_premium") => snapshot({ capability, member_lifecycle_status: "active", expire_at: "2026-08-01" });
const subject = (s, fingerprint = "stable") => ({ snapshot: s, fingerprint });
function integration({ mode = "dry_run", id = ID, snaps = [subject(active())], layers = [], role = "single_reader", rooms = [], revokeEnabled = true, payments = [{ fingerprint: "stable-payment" }], failDrive = false, hideWrite = false } = {}) {
  let reads = 0, paymentReads = 0, current = [...layers];
  const writes = [], inspections = [];
  const readSubject = async () => snaps[Math.min(reads++, snaps.length - 1)];
  const readPayments = async () => payments[Math.min(paymentReads++, payments.length - 1)];
  const drive = async (request) => {
    if (request.mode === "inspect") {
      inspections.push("drive");
      return { ok: true, payload: { drive_layers: current, permission_safety: Object.fromEntries(["standard","premium"].map(layer => [layer, current.includes(layer) ? role : "absent"])) } };
    }
    writes.push(["drive", request.actions]);
    if (failDrive) return { ok: false };
    if (!hideWrite) current = [...new Set([...current.filter(layer => !request.actions.revoke.includes(layer)), ...request.actions.grant])];
    return { ok: true };
  };
  const telegram = async (request) => {
    if (request.mode === "inspect") { inspections.push("telegram"); return { ok: true, payload: { telegram_rooms: rooms, observations: ["black","svip"].map(room=>({room,configured:true})) } }; }
    writes.push(["telegram", request.mode]);
    return { ok: true, payload: { state: "queued" } };
  };
  const invoke = () => reconcileGuardedLifecycle({ mode, identity: id, revokeEnabled, readSubject, readPayments, drive, telegram });
  return { writes, inspections, invoke, get reads() { return reads; }, get paymentReads() { return paymentReads; } };
}
test("default dry run never calls the mutating sweep callback even when apply is provisioned", async () => {
  const env = fixtureEnv([row("s", { member_email: ID.member_email, capability: "private_standard", member_lifecycle_status: "active", expire_at: "2027-01-01" })]);
  let inspected = 0, writes = 0;
  const summary = await runLifecycleReconciliation(env, { now: NOW, inspectMember: async () => { inspected++; return { ok: true }; }, reconcileMember: async () => { writes++; return { ok: true }; } });
  assert.equal(summary.mode, "dry_run"); assert.equal(summary.previewed, 1); assert.equal(summary.reconciled, 0);
  assert.equal(inspected, 1); assert.equal(writes, 0);
  assert.equal(lifecycleMode({}, "apply"), "dry_run");
});
test("dry run computes expired Drive and Telegram review without mutation", async () => {
  const fx = integration({ id: TG, snaps: [subject(expired())], layers: ["standard", "premium"], rooms: ["svip", "black"] });
  const out = await fx.invoke();
  assert.equal(out.ok, true); assert.equal(out.review_required, true);
  assert.deepEqual(out.plan.drive.revoke, ["standard", "premium"]); assert.deepEqual(out.plan.telegram.revoke, []);
  assert.equal(out.plan.telegram.review.black.state, "review"); assert.equal(out.plan.telegram.review.svip.state, "review");
  assert.deepEqual(fx.writes, []); assert.deepEqual(fx.inspections, ["drive", "telegram"]); assert.equal(fx.paymentReads, 1);
});
test("renewed canonical entitlement re-grants only missing layer and replay is no-op", async () => {
  const fx = integration({ mode: "apply", layers: ["standard"], snaps: [subject(active())] });
  const out = await fx.invoke(); assert.equal(out.ok, true);
  assert.deepEqual(fx.writes, [["drive", { grant: ["premium"], retain: [], revoke: [] }]]);
  await fx.invoke(); assert.equal(fx.writes.length, 1);
});
test("latest entitlement change while inspecting prevents all external writes", async () => {
  const fx = integration({ mode: "apply", snaps: [subject(expired()), subject(active(), "renewed")], layers: ["standard", "premium"] });
  const out = await fx.invoke(); assert.equal(out.reason, "entitlement_changed_review"); assert.deepEqual(fx.writes, []);
});
test("renewal arriving after dispatch re-grants only previously removed, now-authorized access", async () => {
  const old = subject(expired()), fresh = subject(active(), "renewed");
  const fx = integration({ mode: "apply", layers: ["standard", "premium"], snaps: [old, old, old, fresh, fresh] });
  const out = await fx.invoke();
  assert.equal(out.reason, "concurrent_renewal_regrant_dispatched_review");
  assert.deepEqual(fx.writes, [["drive", { grant: [], retain: [], revoke: ["standard", "premium"] }], ["drive", { grant: ["standard", "premium"], retain: [], revoke: [] }]]);
});
test("revocation gate, pending renewal evidence, and changing payment evidence all stop before write", async () => {
  const common = { mode: "apply", snaps: [subject(expired())], layers: ["standard"] };
  for (const extra of [{ revokeEnabled: false }, { payments: [{ review: "payment_or_renewal_pending" }] }, { payments: [{ fingerprint: "one" }, { fingerprint: "two" }] }]) {
    const fx = integration({ ...common, ...extra }); const out = await fx.invoke();
    assert.equal(out.review_required, true); assert.deepEqual(fx.writes, []);
  }
});
test("conflicting connected identities are one Review component; other people continue", async () => {
  const anchor = "U11111111111111111111111111111111";
  const rows = [
    row("a", { member_email: "a@example.com", line_user_id: anchor, capability:"private_standard", member_lifecycle_status:"active", expire_at:"2027-01-01" }),
    row("b", { member_email: "b@example.com", line_user_id: anchor, capability:"private_premium", member_lifecycle_status:"active", expire_at:"2027-01-01" }),
    row("c", { member_email: "c@example.com", capability:"private_standard", member_lifecycle_status:"active", expire_at:"2027-01-01" }),
  ];
  let seen = [];
  const summary = await runLifecycleReconciliation(fixtureEnv(rows), { now: NOW, inspectMember: async identity => { seen.push(identity.member_email); return { ok: true }; } });
  assert.equal(summary.review_required, 1); assert.deepEqual(seen, ["c@example.com"]);
});
test("missing identity, unknown entitlement, or missing expiry routes to review without callbacks", async () => {
  const rows = [
    row("a", { telegram_user_id:"123456789", capability:"private_standard", member_lifecycle_status:"active", expire_at:"2027-01-01" }),
    row("b", { member_email:"b@example.com", capability:"unknown" }),
    row("c", { member_email:"c@example.com", capability:"private_premium", member_lifecycle_status:"active" }),
  ];
  const summary = await runLifecycleReconciliation(fixtureEnv(rows), { now: NOW, inspectMember: async () => { throw Error("unexpected"); } });
  assert.equal(summary.previewed, 0); assert.equal(summary.review_required, 3);
});
test("VIP/SVIP legacy early expiry is held for review while Black Card preserves canonical expiry", () => {
  assert.equal(snapshotReview(expired("vip"), NOW), "legacy_protected_membership_review");
  assert.equal(snapshotReview(expired("svip"), NOW), "legacy_protected_membership_review");
  assert.equal(snapshotReview(active("black_card"), NOW), "");
  assert.equal(active("black_card").entitlements[0].expire_at, "2027-01-01T00:00:00.000Z");
});
test("Black and SVIP routes remain distinct; protected removal remains review", async () => {
  const fx = integration({ mode: "dry_run", id: TG, snaps: [subject(active("black_card"))], rooms: ["svip"] });
  const out = await fx.invoke(); assert.deepEqual(out.plan.telegram.grant, ["black"]);
  assert.equal(out.plan.telegram.review.svip.state, "review"); assert.deepEqual(fx.writes, []);
});
test("grace overlapping with another active tier retains valid existing layers", async () => {
  const both = snapshot({ capability:"private_standard", member_status:"active", expire_at:"2026-09-01" }, { capability:"private_premium", member_status:"active", expire_at:"2027-01-01" });
  const fx = integration({ snaps:[subject(both)], layers:["standard","premium"] });
  const out = await fx.invoke(); assert.deepEqual(out.plan.drive.retain, ["standard","premium"]); assert.deepEqual(out.plan.drive.revoke, []);
});
test("existing editor or inherited rights are not automatically revoked", async () => {
  for (const role of ["protected_role_or_inherited","ambiguous"]) {
    const fx = integration({ mode:"apply", snaps: [subject(expired())], layers:["standard"], role });
    const out = await fx.invoke(); assert.equal(out.reason,"drive_permission_role_review"); assert.deepEqual(fx.writes,[]);
  }
});
test("provider failure marks partial failure and retry rather than claiming completed access", async () => {
  const fx = integration({ mode:"apply", layers:[], failDrive:true });
  const out = await fx.invoke(); assert.equal(out.ok,false); assert.equal(out.reason,"drive_partial_failure_retry_review");
});
test("absolute cap remains 500 regardless of mistakenly higher configuration", async () => {
  const rows = Array.from({length:501}, (_, i)=>row(String(i), { member_email:`test${i}@example.com`, capability:"private_standard", expire_at:"2027-01-01" }));
  const env = fixtureEnv(rows); env.LIFECYCLE_RECONCILIATION_MAX_MEMBERS="999";
  await assert.rejects(()=>runLifecycleReconciliation(env, {now:NOW}), /lifecycle_member_limit_exceeded_501_500/);
});
test("latest subject lookup is paginated, conflicting aliases held, and read-only", async () => {
  const a = row("a",{...ID,capability:"private_standard",member_lifecycle_status:"active",expire_at:"2027-01-01"});
  let calls = 0;
  const env = fixtureEnv([]);
  env.AIRTABLE_HTTP.fetch = async req => {
    assert.equal(req.method,"GET");
    assert.ok(new URL(req.url).searchParams.has("filterByFormula")); calls++;
    return Response.json(calls===1?{records:[a],offset:"page2"}:{records:[row("b",{...a.fields,line_user_id:"U11111111111111111111111111111111"})]});
  };
  const result = await readLifecycleSubject(env, ID, NOW);
  assert.equal(calls,2); assert.equal(result.review,"identity_changed");
});
test("payment status check holds pending or newer approval; old nonmembership is ignored", async () => {
  const env = fixtureEnv([row("p", {"Payment Stage":"membership","Payment Status":"paid","Verification Status":"verified","Payment Date":"2026-09-02"})]);
  assert.equal((await readRenewalGuard(env, ID, expired())).review,"payment_newer_than_entitlement");
  const pending = fixtureEnv([row("p",{"Payment Stage":"membership","Payment Status":"pending","Payment Date":"2026-09-02"})]);
  assert.equal((await readRenewalGuard(pending, ID, expired())).review,"payment_or_renewal_pending");
  const ordinary = fixtureEnv([row("p",{"Payment Stage":"deposit","Payment Status":"pending"})]);
  assert.equal((await readRenewalGuard(ordinary, ID, expired())).review,"payment_history_unverified");
  const oldMembership = fixtureEnv([row("old", {"Payment Stage":"membership","Payment Status":"paid","Verification Status":"verified","Payment Date":"2026-06-01"}), row("job",{"Payment Stage":"deposit","Payment Status":"pending"})]);
  assert.ok((await readRenewalGuard(oldMembership, ID, expired())).fingerprint);
});

test("Drive adapter inspects and rechecks role immediately before a lifecycle DELETE; no editor removal", async t => {
  const { handleDriveReconcile } = await import("../../member-pages-worker/src/drive-access-reconcile.js");
  const env = {
    AUTH_SERVICE_AUTH_TO_MEMBER_PAGES: "qa-key", GOOGLE_DRIVE_CLIENT_ID: "qa", GOOGLE_DRIVE_CLIENT_SECRET:"qa", GOOGLE_DRIVE_REFRESH_TOKEN:"qa",
    DRIVE_STANDARD_PACKAGE_FOLDER_ID:"qa-standard", DRIVE_PREMIUM_PACKAGE_FOLDER_ID:"qa-premium",
  };
  let role = "reader", deletes = 0, inherited=false, omitDetails=false, grants=0, repeatCursor=false;
  const mock = t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const href = String(url), method = init.method || "GET";
    if (href === "https://oauth2.googleapis.com/token") return Response.json({access_token:"qa-token"});
    if (method === "GET" && href.includes("googleapis.com/drive/v3/files/")) return Response.json({permissions:[
      {id:"qa-group",emailAddress:"test-group@example.com",type:"group",role:"reader"},
      {id:"qa-perm",emailAddress:ID.member_email,type:"user",role,...(omitDetails ? {} : {permissionDetails:[{inherited}]})},
    ],...(repeatCursor ? {nextPageToken:"same"} : {})});
    if (method === "POST" && href.includes("googleapis.com/drive/v3/files/")) { grants++; return Response.json({id:"new"}); }
    if (method === "DELETE") { deletes++; return new Response(null,{status:204}); }
    throw Error("unexpected provider call");
  });
  const invoke = body => handleDriveReconcile(new Request("https://internal/__internal/member-drive/reconcile", {
    method:"POST",headers:{"content-type":"application/json","x-mmd-auth-reconcile-secret":"qa-key"},body:JSON.stringify({member_email:ID.member_email,...body}),
  }),env);
  const preview = await (await invoke({mode:"inspect"})).json(); assert.equal(preview.permission_safety.standard,"single_reader"); assert.equal(deletes,0);
  const legacy = await (await invoke({actions:{grant:["premium"],revoke:["standard"]}})).json();
  assert.equal(legacy.error,"drive_revoke_requires_guarded_lifecycle_review"); assert.equal(grants,0); assert.equal(deletes,0);
  omitDetails=true; const uncertain = await (await invoke({mode:"inspect"})).json();
  assert.equal(uncertain.permission_safety.standard,"direct_permission_unverified");
  const uncertainRemoval=await (await invoke({lifecycle_guard:true,actions:{revoke:["standard"]}})).json();
  assert.equal(uncertainRemoval.ok,false); assert.equal(deletes,0);
  omitDetails=false; repeatCursor=true;
  const incomplete=await (await invoke({mode:"inspect"})).json(); assert.equal(incomplete.error,"drive_permissions_read_failed");
  repeatCursor=false;
  role="writer"; const denied = await (await invoke({lifecycle_guard:true,actions:{revoke:["standard"]}})).json(); assert.equal(denied.ok,false); assert.equal(deletes,0);
  role="reader"; inherited=true; const inheritedResult = await (await invoke({lifecycle_guard:true,actions:{revoke:["standard"]}})).json(); assert.equal(inheritedResult.ok,false); assert.equal(deletes,0);
  inherited=false; const ok = await (await invoke({lifecycle_guard:true,actions:{revoke:["standard"]}})).json(); assert.equal(ok.ok,true); assert.equal(deletes,1);
  mock.mock.restore();
});

test("actual auth Worker route and scheduled handler dry run make only observations: no audit, payment, Telegram queue or Drive writes", async t => {
  const { default: worker } = await import("../src/my-mmd-line-identity-bridge.js");
  const actions = [];
  const entry = row("test-member", { ...TG, capability:"private_premium", member_lifecycle_status:"active", expire_at:"2035-01-01" });
  const env = {
    LIFECYCLE_RECONCILIATION_ENABLED:"true", LIFECYCLE_RECONCILIATION_APPLY_ENABLED:"false", LIFECYCLE_HYPE_ALERT_ENABLED:"true",
    AUTH_RECONCILE_SECRET:"qa-auth", AUTH_SERVICE_AUTH_TO_MEMBER_PAGES:"qa-drive", AUTH_SERVICE_AUTH_TO_TELEGRAM:"qa-telegram",
    AIRTABLE_API_KEY:"qa-key", AIRTABLE_BASE_ID:"app-test",
    AIRTABLE_HTTP:{fetch: async req => { assert.equal(req.method,"GET"); actions.push("airtable_get"); return Response.json({records:[entry]}); }},
    DRIVE_ACCESS_RECONCILER:{fetch:async req=>{const body=await req.json();assert.equal(body.mode,"inspect");actions.push("drive_inspect");return Response.json({ok:true,drive_layers:[],permission_safety:{standard:"absent",premium:"absent"}});}},
    TELEGRAM_ACCESS_RECONCILER:{fetch:async req=>{const body=await req.json();assert.equal(body.mode,"inspect");actions.push("telegram_inspect");return Response.json({ok:true,telegram_rooms:[],observations:[]});}},
  };
  t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected outbound network");});
  const request = (body, key) => new Request("https://auth.internal/__internal/member-access/reconcile", {method:"POST",headers:{"content-type":"application/json","x-mmd-access-reconcile-secret":key},body:JSON.stringify(body)});
  assert.equal((await worker.fetch(request({mode:"dry_run",...TG},"bad"),env,{})).status,401);
  assert.deepEqual(actions,[]);
  const out = await (await worker.fetch(request({mode:"dry_run",scope:"telegram",...TG},"qa-auth"),env,{})).json();
  assert.equal(out.ok,true);assert.equal(out.mode,"dry_run");assert.ok(out.audit_preview);assert.deepEqual(out.audit_preview.after.actions.drive.grant,["standard","premium"]);
  assert.ok(actions.includes("drive_inspect"));assert.ok(actions.includes("telegram_inspect"));
  actions.length=0;
  const batch=await (await worker.fetch(request({mode:"dry_run",scope:"lifecycle_batch"},"qa-auth"),{...env,LIFECYCLE_RECONCILIATION_ENABLED:"false"},{})).json();
  assert.equal(batch.ok,true);assert.equal(batch.previewed,1);assert.equal(batch.reconciled,0);assert.ok(batch.results[0].audit_preview);
  assert.ok(actions.every(v=>["airtable_get","drive_inspect","telegram_inspect"].includes(v)));
  actions.length=0;
  let job; await worker.scheduled({scheduledTime:NOW},env,{waitUntil(p){job=p;}});
  const summary=await job;assert.equal(summary.mode,"dry_run");assert.equal(summary.previewed,1);assert.equal(summary.reconciled,0);
  assert.ok(actions.includes("drive_inspect"));assert.ok(actions.includes("telegram_inspect"));
  assert.ok(actions.every(v=>["airtable_get","drive_inspect","telegram_inspect"].includes(v)));
});


test("explicit apply and implicit trusted callers cannot bypass the lifecycle revoke gate", async t => {
  const { default: worker } = await import("../src/my-mmd-line-identity-bridge.js");
  const candidate = row("historic", { member_email:ID.member_email, capability:"private_premium", member_status:"active", expire_at:"2020-01-01" });
  let mutations=0, audits=0;
  const env = {
    LIFECYCLE_RECONCILIATION_APPLY_ENABLED:"false", LIFECYCLE_RECONCILIATION_REVOKE_ENABLED:"false",
    AUTH_RECONCILE_SECRET:"qa-auth", AUTH_SERVICE_AUTH_TO_MEMBER_PAGES:"qa-drive",
    AIRTABLE_API_KEY:"qa-key", AIRTABLE_BASE_ID:"app-test",
    AIRTABLE_HTTP:{fetch:async req=>{
      if(req.method==="POST"){
        const payload=await req.json();
        assert.equal(payload.records[0].fields.Reason,"drive_revoke_requires_guarded_lifecycle_review");
        audits++; return Response.json({records:[{id:"qa-audit"}]});
      }
      assert.equal(req.method,"GET");
      return Response.json({records:new URL(req.url).pathname.endsWith("Payments")?[]:[candidate]});
    }},
    DRIVE_ACCESS_RECONCILER:{fetch:async req=>{
      const body=await req.json();
      if(body.mode!=="inspect"){mutations++; throw Error("unexpected Drive mutation");}
      return Response.json({ok:true,drive_layers:["standard","premium"],permission_safety:{standard:"single_reader",premium:"single_reader"}});
    }},
  };
  t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected outbound network");});
  const invoke = body => worker.fetch(new Request("https://auth.internal/__internal/member-access/reconcile",{
    method:"POST",headers:{"content-type":"application/json","x-mmd-access-reconcile-secret":"qa-auth"},
    body:JSON.stringify({member_email:ID.member_email,...body}),
  }),env,{});
  const legacy=await invoke({}); const old=await legacy.json();
  assert.equal(legacy.status,409); assert.equal(old.review_required,true);
  assert.equal(old.error,"drive_revoke_requires_guarded_lifecycle_review"); assert.equal(audits,1);
  const explicit = await invoke({mode:"apply"}); const preview=await explicit.json();
  assert.equal(preview.mode,"dry_run"); assert.equal(preview.review_required,true); assert.equal(audits,1);
  assert.equal(mutations,0);
});

test("HYPE has a dedicated default-off grant-only mode independent of legacy apply", () => {
  assert.equal(lifecycleMode({}, "grant_only"), "dry_run");
  assert.equal(lifecycleMode({ LIFECYCLE_RECONCILIATION_APPLY_ENABLED: "true" }, "grant_only"), "dry_run");
  const env = { LIFECYCLE_HYPE_MEMBERSHIP_REGRANT_ENABLED: "true" };
  assert.equal(lifecycleMode(env, "grant_only"), "grant_only");
  assert.equal(lifecycleMode(env, "apply"), "dry_run");
  assert.equal(lifecycleMode(env, "dry_run"), "dry_run");
});

test("HYPE returns missing current Drive layer, requires fresh readback, and replay retains access", async () => {
  const fx = integration({ mode: "grant_only", layers: ["standard"], snaps: [subject(active())] });
  const result = await fx.invoke();
  assert.equal(result.reason, "drive_regrant_verified");
  assert.equal(result.applied.drive_regrant_verified.ok, true);
  assert.deepEqual(fx.writes, [["drive", { grant: ["premium"], retain: [], revoke: [] }]]);
  assert.deepEqual(fx.inspections, ["drive", "drive"]);
  await fx.invoke(); assert.equal(fx.writes.length, 1);
  const missing = integration({ mode: "grant_only", hideWrite: true, layers: ["standard"] });
  const unverified = await missing.invoke();
  assert.equal(unverified.reason, "drive_regrant_readback_review");
  assert.equal(unverified.review_required, true);
  assert.equal(unverified.applied.drive_regrant_verified, undefined);
});

test("HYPE cannot revoke even with legacy revoke flag, or grant stale/conflicting entitlements", async () => {
  const expiredAccess = integration({ mode: "grant_only", revokeEnabled: true, snaps: [subject(expired())], layers: ["standard", "premium"] });
  const result = await expiredAccess.invoke();
  assert.equal(result.reason, "hype_grant_only_revoke_review");
  assert.deepEqual(expiredAccess.writes, []);
  const race = integration({ mode: "grant_only", layers: ["standard"], snaps: [subject(active()), subject(expired(), "changed")] });
  assert.equal((await race.invoke()).reason, "entitlement_changed_review");
  assert.deepEqual(race.writes, []);
  const ambiguous = integration({ mode: "grant_only", snaps: [{ review: "conflicting_identity" }] });
  assert.equal((await ambiguous.invoke()).review_required, true);
  assert.deepEqual(ambiguous.writes, []);
});

test("HYPE queues independently verified Telegram invite but never reports it as delivered or removes room membership", async () => {
  const fx = integration({ mode: "grant_only", id: TG, layers: ["standard", "premium"], snaps: [subject(active("black_card"))] });
  const r = await fx.invoke();
  assert.equal(r.reason, "telegram_regrant_queued");
  assert.deepEqual(fx.writes, [["telegram", "schedule"]]);
  const wrongRoom = integration({ mode: "grant_only", id: TG, layers: ["standard", "premium"], rooms: ["svip"], snaps: [subject(active("black_card"))] });
  assert.equal((await wrongRoom.invoke()).reason, "telegram_owner_review");
  assert.deepEqual(wrongRoom.writes, []);
});

test("HYPE daily operations summary is aggregate, owner-only transport uses no member identities, status distinguishes confirmed and queued", async () => {
  const { shouldSendHypeMembershipDigest, buildHypeMembershipDigest } = await import("../src/my-mmd-runtime-index.js");
  assert.equal(shouldSendHypeMembershipDigest(Date.parse("2026-12-24T02:07:00Z")), true);
  assert.equal(shouldSendHypeMembershipDigest(Date.parse("2026-12-24T01:07:00Z")), false);
  assert.equal(shouldSendHypeMembershipDigest(Date.parse("2026-12-24T02:00:00Z")), false);
  const content = buildHypeMembershipDigest({ total_members: 2, review_required: 1, failed: 1,
    results: [{ identity: ID, lifecycle: { active: ["private_premium"] }, drive_regrant_verified: true },
      { identity: TG, lifecycle: { inactive: ["vip"] }, telegram_regrant_queued: true }] });
  assert.match(content, /คืนสิทธิ์ Drive ตรวจแล้ว: 1/);
  assert.match(content, /Telegram รอผลคำเชิญ: 1/);
  assert.match(content, /รอตรวจสอบโดยเจ้าของ: 1/);
  assert.doesNotMatch(content, /person@example.com|123456789/);
});

test("HYPE schedule uses existing authenticated providers, sends owner digest only under explicit gate, and public dry run stays read-only", async t => {
  const { default: worker } = await import("../src/my-mmd-line-identity-bridge.js");
  const activeRow = row("hype-active", { member_email: ID.member_email, capability: "private_premium", member_lifecycle_status: "active", expire_at: "2035-01-01" });
  const actions = [];
  let layers = ["standard"];
  const env = {
    LIFECYCLE_RECONCILIATION_ENABLED: "true", LIFECYCLE_HYPE_MEMBERSHIP_REGRANT_ENABLED: "true",
    LIFECYCLE_RECONCILIATION_APPLY_ENABLED: "false", LIFECYCLE_RECONCILIATION_REVOKE_ENABLED: "true",
    LIFECYCLE_HYPE_ALERT_ENABLED: "true", MY_MMD_ALERT_CHAT_ID: "-10000000001", MY_MMD_ALERT_THREAD_ID: "21",
    AUTH_RECONCILE_SECRET: "qa-auth", AUTH_SERVICE_AUTH_TO_MEMBER_PAGES: "qa-drive", AUTH_SERVICE_AUTH_TO_TELEGRAM: "qa-bot",
    AIRTABLE_API_KEY: "qa-key", AIRTABLE_BASE_ID: "app-test",
    AIRTABLE_HTTP: { fetch: async req => {
      if (req.method === "POST") {
        assert.match(new URL(req.url).pathname, /Access%20Log|Access%20Log/i);
        actions.push("audit");
        return Response.json({ records: [{ id: "qa-audit" }] });
      }
      assert.equal(req.method, "GET"); return Response.json({ records: [activeRow] });
    }},
    DRIVE_ACCESS_RECONCILER: { fetch: async req => {
      const body = await req.json();
      if (body.mode === "inspect") return Response.json({ ok: true, drive_layers: layers, permission_safety: { standard: "single_reader", premium: layers.includes("premium") ? "single_reader" : "absent" } });
      assert.deepEqual(body.actions, { grant: ["premium"], retain: [], revoke: [] });
      actions.push("drive_grant"); layers = ["standard", "premium"]; return Response.json({ ok: true });
    }},
    TELEGRAM_ACCESS_RECONCILER: { fetch: async req => {
      assert.equal(new URL(req.url).pathname, "/telegram/internal/send");
      const body = await req.json(); assert.equal(body.flow, "my_mmd_resolution_alert");
      assert.equal(body.chat_id, env.MY_MMD_ALERT_CHAT_ID);
      assert.equal(body.message_thread_id, 21);
      assert.match(body.text, /คืนสิทธิ์ Drive ตรวจแล้ว: 1/);
      assert.doesNotMatch(body.text, /person@example.com/);
      actions.push("owner_digest"); return Response.json({ telegram: { ok: true } });
    }},
  };
  t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected outbound network"); });
  const request = new Request("https://auth.internal/__internal/member-access/reconcile", { method: "POST", headers: { "content-type": "application/json", "x-mmd-access-reconcile-secret": "qa-auth" }, body: JSON.stringify({ mode: "dry_run", scope: "lifecycle_batch" }) });
  assert.equal((await worker.fetch(request, env, {})).status, 200);
  assert.deepEqual(actions, []);
  let task; await worker.scheduled({ scheduledTime: Date.parse("2026-12-24T02:07:00Z") }, env, { waitUntil(p) { task = p; } });
  const result = await task;
  assert.equal(result.mode, "grant_only"); assert.equal(result.results[0].drive_regrant_verified, true);
  assert.deepEqual(actions, ["drive_grant", "audit", "owner_digest"]);
});

import {previewSeparateDriveAccess} from "../src/member-lifecycle-reconciliation.js";
function driveEvidenceTrial(){
  const identity={member_email:"member@example.invalid",line_user_id:"U"+"1".repeat(32)};
  const source={identity,fingerprint:"qa-revision",snapshot:{...resolveMemberEntitlements([{id:"rec00000000000001",fields:{capability:"svip",member_lifecycle_status:"active",start_at:"2026-09-17",expire_at:"2028-07-31"}}],{now:Date.parse("2026-12-29T00:00:00Z")}),source_status:"verified"}};
  const alternate="drive@example.invalid";
  const evidence={subject_fingerprint:source.fingerprint,source:"line",client_id:"qa-client",canonical_client_id:"qa-client",registry_email:identity.member_email,line_user_id:identity.line_user_id,source_user_id:identity.line_user_id,message_email:alternate,unique_owner:true,registry_permissions:[],permissions:["standard","premium"].map(layer=>({layer,type:"user",role:"reader",emailAddress:alternate}))};
  const result=previewSeparateDriveAccess(source,evidence);
  if(result.state!=="already_covered" || result.layers.length!==2 || result.write_allowed || result.grant.length || result.revoke.length || JSON.stringify(result).includes("@"))throw Error("drive_review_"+result.reason);
  const mismatches=[{unique_owner:false},{source_user_id:"U"+"2".repeat(32)},{client_id:"other"},{subject_fingerprint:"changed"},{permissions:[]},{permissions:[evidence.permissions[0],evidence.permissions[0]]},{permissions:[evidence.permissions[0],{...evidence.permissions[1],role:"writer"}]},{registry_permissions:[{layer:"standard"}]},{message_email:identity.member_email},{message_email:"other@example.invalid"}];
  for(const change of mismatches){
    const x=previewSeparateDriveAccess(source,{...evidence,...change});
    if(x.state!=="review"||x.write_allowed!==false)throw Error("unsafe_drive_preview");
  }
  if(previewSeparateDriveAccess({...source,review:"hold"},evidence).state!=="review")throw Error("authority_hold");
  return {result,held:mismatches.length+1};
}
test("Drive preview keeps the registry unchanged and rejects ambiguous evidence",()=>{
  assert.equal(driveEvidenceTrial().held,11);
});
