import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import chat from "../member-dashboard-chat-worker/src/index.js";
import { handleKenjiControlAction, membershipReaders } from "./src/kenji-control-actions.js";
import { handleMembershipNotice, MEMBERSHIP_REVIEW, MEMBERSHIP_SEND } from "./src/kenji-membership-notice.mjs";
import { membershipNoticePanel } from "./src/kenji-membership-panel.mjs";
import { NOTICE_RPC } from "../shared/owner-membership-line.mjs";
import { notificationDigest as digest, drainPaymentNotifications } from "../shared/payment-notification-outbox.mjs";

// Synthetic, payment-backed QA only. Never import the real tester or their entitlement.
const ref = "pay_" + "a".repeat(24);
const to = "U" + "b".repeat(32);
const owner = { id: "qa-owner", role: "owner" };
const origin = "https://console.example.invalid";
const record = (c) => "rec" + c.repeat(14);
const reply = (data, status = 200) => Response.json(data, { status });
function fixture(t, tier = "premium") {
  const stamp = (days) => new Date(Date.now() + days * 86400000).toISOString();
  const f = {
    entitlement_id: "synthetic-1", member: [record("m")], client: [record("c")],
    package_code: tier, capability: "private_" + tier, payment_ref: ref, source_ref: "payment:" + ref,
    line_user_id: to, member_status: "active", access_status: "active", member_lifecycle_status: "active",
    start_at: stamp(-5), expire_at: "2099-12-31T17:00:00.000Z", updated_at: stamp(-1),
  };
  const recipient = {
    oa: "@mmdprive", provider: "qa", line_user_id: to, member: f.member[0], client: f.client[0],
  };
  const contact = {
    ...recipient, identity_source: "messaging_api_user_id",
    tags: [], tags_complete: true, tag_count: 0, next_cursor: null,
  };
  const history = {
    ...recipient, payment_ref: ref, scope: "membership_result_all_attempts",
    complete: true, includes_manual: true, unresolved_count: 0, next_cursor: null, attempts: [], total: 0,
  };
  const proof = {
    ...recipient, source: "line_oa_live", sender_oa: recipient.oa, sender_provider: recipient.provider,
    identity_verified: true, payment_ref: ref, owner_hold: false,
    contacts: [contact], contacts_complete: true, next_cursor: null, history,
  };
  const state = { proof, contact, history, reads: [], f, calls: [], model: 0, unexpected: [], http: 200, controls: "disabled" };
  state.payment = { "Payment Reference":ref, "Payment Status":"Paid", "Verification Status":"Verified",
    "Package Code":tier, Member:[record("m")], Client:[record("c")] };
  const data = new Map();
  let rev = 0;
  const bucket = {
    async get(k) { state.ledgerReads = (state.ledgerReads || 0) + 1; return data.get(k) || null; },
    async list({prefix}) {
      return { objects: [...data.keys()].filter(key => key.startsWith(prefix)).map(key => ({key})) };
    },
    async put(k, value, { onlyIf } = {}) {
      if (state.failStore) throw Error("storage");
      if (!k.endsWith("/cursor.json") && (onlyIf.etagDoesNotMatch === "*" ? data.has(k) : onlyIf.etagMatches !== data.get(k)?.etag)) return null;
      if (state.failReceipt && JSON.parse(value).completed_at) throw Error("lost");
      const row = { etag: String(++rev), text: async () => value };
      data.set(k, row);
      return row;
    },
  };
  state.rows = async () => Promise.all([...data.values()].map(async r => JSON.parse(await r.text())));
  state.receipt = async () => (await state.rows()).find(r => r.approved_at);
  const service = {
    INTERNAL_TOKEN: "internal-fixture", LINE_CHANNEL_ACCESS_TOKEN: "synthetic-token",
    LINE_SLIP_EVIDENCE: bucket, LINE_KENJI_MODEL_ENABLED: "false",
    KENJI_AI_WORKER: { fetch() { state.model++; throw Error("model disabled"); } },
  };
  const env = state.env = {
    AIRTABLE_API_KEY: "offline", INTERNAL_TOKEN: service.INTERNAL_TOKEN, LINE_SLIP_EVIDENCE: bucket,
    MEMBERSHIP_OA_EVIDENCE: { async read(scope) {
      state.reads.push(scope);
      const checked_at = Date.now();
      const result = structuredClone({ read_id: scope.read_id, checked_at, ...proof });
      for (const row of result.contacts) row.checked_at ??= checked_at;
      if (result.history) result.history.checked_at ??= checked_at;
      return result;
    } },
    MEMBER_DASHBOARD_CHAT_WORKER: { async fetch(req) {
      state.rpc = req.clone();
      if (state.parallelRpc) {
        const results = await Promise.all([chat.fetch(req.clone(), service), chat.fetch(req, service)]);
        return results.find(r => r.ok) || results[0];
      }
      return chat.fetch(req, service);
    } },
  };
  state.service = service;
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (url === "https://api.line.me/v2/bot/message/push") {
      state.calls.push({ ...init, json: JSON.parse(init.body) });
      if (state.timeout) throw new DOMException("timeout", "TimeoutError");
      return new Response(state.badBody ? "{}" : JSON.stringify({ sentMessages: [{ id: "fake" }] }),
        { status: state.http, headers: { "x-line-request-id": "req-test-1" } });
    }
    const u = new URL(url);
    if ((init.method || "GET") === "GET" && u.hostname === "api.airtable.com") {
      state.airtableReads = (state.airtableReads || 0) + 1;
      const expr = u.searchParams.get("filterByFormula");
      if (u.pathname.endsWith("/tblFHmfpB2TTrzO2e") && state.inbox) {
        (state.inboxReads ??= []).push(u.searchParams);
        if (expr.startsWith("AND(")) {
          if (init.method !== "GET" || init.redirect !== "error") throw Error("read only");
          const kind = expr.includes('"source_type":"group"') ? "group" :
            expr.includes('"source_type":"user"') ? "direct" : "generic";
          return reply(state.contexts?.[kind] || {records:[]});
        }
        return reply({ records:state.inbox });
      }
      if (u.pathname.endsWith("/tblNImdF9PKAxhXGi")) {
        const rows = [{ id: record("e"), fields: f }];
        if (state.missing) return reply({ records: [] });
        if (state.duplicateEntitlement) rows.push(rows[0]);
        return reply({ records: rows });
      }
      if (u.pathname.endsWith("/tblVv58TCbwh5j1fS")) {
        return reply({ records: [{ id: record("c"), fields: { line_user_id: state.clientId || to } }] });
      }
      if (u.pathname.endsWith("/tblWGGJJOx5eBvBZJ")) {
        return reply({ records: [{ id: record("p"), fields: state.payment }] });
      }
      if (u.pathname.endsWith("/tblPRUGp6AxWMM5gQ")) {
        const scope = expr.split('"')[1];
        const row = { fields: { scope, version: 5, enabled_state: state.controls } };
        return reply({ records: state.ambiguousScope ? [row,row] : [row] });
      }
    }
    state.unexpected.push(u.hostname);
    throw Error("network disabled");
  });
  t.after(() => {
    assert.equal(state.model, 0);
    assert.deepEqual(state.unexpected, []);
    assert.equal(service.LINE_KENJI_MODEL_ENABLED, "false");
  });
  const post = async (path, body, actor = owner, changes = {}, isolated = false) => {
    const req = new Request(origin + path, {
      method: "POST", headers: { origin, "Idempotency-Key": crypto.randomUUID(),
        "Content-Type": "application/json", ...changes }, body: JSON.stringify({ payment_ref: ref, ...body }),
    });
    const { list, controls } = membershipReaders(env);
    const result = isolated ? await handleMembershipNotice(req, env, actor, list, controls)
      : await handleKenjiControlAction(req, env, actor);
    return { status: result.status, ...await result.json() };
  };
  // Only this isolated, offline harness exercises the disconnected delivery code.
  state.post = (body, actor, changes) => post(MEMBERSHIP_SEND, body, actor, changes, true);
  state.console = (body, actor, changes) => post(MEMBERSHIP_REVIEW, body, actor, changes);
  state.oldRoute = (body, changes) => post(MEMBERSHIP_SEND, body, owner, changes);
  state.inspect = () => state.console({ action: "inspect" });
  state.report = async (outcome = "MANUAL_UNKNOWN") => {
    const review = await state.inspect();
    assert.ok(review.review, review.error);
    return { action:"record_manual", confirm:true, outcome, review:review.review, until:review.until };
  };
  state.tags = (...tags) => Object.assign(contact, { tags, tag_count: tags.length });
  state.manual = result => {
    history.attempts.push({ channel: "manual", result });
    history.total = history.attempts.length;
  };
  state.preview = () => state.post({ action: "preview" });
  state.approval = async () => {
    const p = await state.preview();
    assert.equal(p.status, 200, p.error);
    assert.ok(!JSON.stringify(p).includes(to));
    state.previewText = p.text;
    return { action: "send", approve: true, nonce: p.nonce };
  };
  return state;
}

for (const tier of ["premium", "standard"]) test(tier + " preview → exact approved sender; no PII in receipt", async t => {
  const s = fixture(t,tier);
  const body = await s.approval();
  assert.equal(s.calls.length, 0);
  assert.equal((await s.post(body)).result, "LINE_API_ACCEPTED");
  assert.equal(s.calls.length, 1);
  assert.equal(s.reads.length, 2);
  assert.notEqual(s.reads[0].read_id, s.reads[1].read_id);
  for (const { read_id, ...scope } of s.reads) {
    assert.ok(read_id);
    assert.deepEqual(scope, { oa: "@mmdprive", member: record("m"), client: record("c"),
      line_user_id: to, payment_ref: s.payment["Payment Reference"] });
  }
  assert.deepEqual(s.calls[0].json, { to, messages: [{ type: "text", text: s.previewText }] });
  assert.equal(s.calls[0].redirect, "manual");
  assert.equal(s.calls[0].headers["X-Line-Retry-Key"], body.nonce);
  assert.match(s.previewText, tier === "premium" ? /Premium/ : /Standard/);
  assert.match(s.previewText, /1 มกราคม 2643.*\n.*MY STATUS/);
  const saved = JSON.stringify(await s.rows());
  for (const secret of [to, ref, owner.id, "synthetic-token", "MY STATUS", body.nonce, ...s.reads.map(r => r.read_id)]) {
    assert.ok(!saved.includes(secret));
  }
  assert.equal((await s.receipt()).request_id, "req-test-1");
});

for (const [name, mutate] of Object.entries({
  "#block": s => s.tags("#block"),
  "#ban": s => s.tags("#BAN"),
  both: s => s.tags("#block","#ban"),
  malformed: s => s.tags(null),
  missing_tags: s => delete s.contact.tags,
  stale: s => s.proof.checked_at = Date.now() - 60000,
  imported: s => s.proof.source = "legacy_tags",
  partial: s => s.contact.tags_complete = false,
  unverified: s => s.proof.identity_verified = false,
  user_mismatch: s => s.proof.line_user_id = "U" + "c".repeat(32),
  room: s => s.f.line_user_id = "R" + "c".repeat(32),
  client_mismatch: s => s.clientId = "U" + "c".repeat(32),
  wrong_provider: s => s.proof.sender_provider = "another",
  wrong_OA: s => s.proof.oa = "@other",
  no_payment_evidence: s => s.payment["Verification Status"] = "Pending",
  unpaid: s => s.payment["Payment Status"] = "Unpaid",
  wrong_link: s => s.payment.Member = [record("z")],
  wrong_tier: s => s.payment["Package Code"] = "Standard",
  wrong_source: s => s.f.source_ref = "other",
  missing_entitlement: s => s.missing = true,
  ambiguous: s => s.duplicateEntitlement = true,
  revoked: s => s.f.access_status = "revoked",
  expired: s => s.f.expire_at = "2001-02-01",
  expiry_changed: s => s.f.expire_at = "2099-02-01T00:00:00Z",
  unknown_history: s => delete s.history.complete,
  manual_attempt: s => s.manual("sent"),
  takeover: s => s.proof.owner_hold = true,
  pause: s => s.controls = "enabled",
  unknown_scope: s => s.controls = "bogus",
  duplicate_controls: s => s.ambiguousScope = true,
  missing_store: s => delete s.env.LINE_SLIP_EVIDENCE,
  store_down: s => s.failStore = true,
  no_feed: s => delete s.env.MEMBERSHIP_OA_EVIDENCE,
})) test("holds before send: " + name, async t => {
  const s = fixture(t);
  const body = await s.approval();
  mutate(s);
  const r = await s.post(body);
  assert.ok(r.status >= 400);
  if (name === "expiry_changed") assert.equal(r.error, "review_again_or_duplicate");
  assert.equal(s.calls.length, 0);
});

// Each case must block BOTH a first preview and a fresh read after Owner approval.
for (const [reason, cases] of Object.entries({
  oa_identity_unverified: {
    no_contact: s => s.proof.contacts = [],
    ambiguous_contact: s => s.proof.contacts.push({ ...s.contact }),
    partial_search: s => s.proof.contacts_complete = false,
    another_page: s => s.proof.next_cursor = "more",
    name_only: s => s.contact.identity_source = "display_name",
    room_only: s => s.contact.identity_source = "chat_room",
    other_contact: s => s.contact.line_user_id = "U" + "f".repeat(32),
    other_member: s => s.contact.member = record("w"),
    other_client: s => s.contact.client = record("x"),
    other_provider: s => s.contact.provider = "foreign",
    other_oa: s => s.contact.oa = "@other",
    other_payment: s => s.proof.payment_ref = "pay_" + "d".repeat(24),
  },
  tags_unverified: {
    cursor: s => s.contact.next_cursor = "page2",
    blank_tag: s => s.tags("\u200b"),
    stale_tags: s => s.contact.checked_at = Date.now() - 30000,
    cached_tags_in_fresh_response: s => s.contact.checked_at = Date.now() - 1,
    count_mismatch: s => s.contact.tag_count = 1,
    conflicting_tags: s => s.proof.tags = ["#block"],
  },
  recipient_excluded: {
    plain_block: s => s.tags("member", "block"),
    fullwidth_ban: s => s.tags("＃ＢＡＮ"),
    hidden_block: s => s.tags("#bl\u200bock"),
    both_banned: s => s.tags("#ban", "#block"),
  },
  prior_delivery_unresolved: {
    outbox_only: s => s.history.includes_manual = false,
    wrong_history_scope: s => s.history.scope = "last_day",
    history_not_complete: s => s.history.complete = false,
    history_not_found: s => delete s.proof.history,
    history_of_other_payment: s => s.history.payment_ref = "pay_" + "e".repeat(24),
    history_of_other_user: s => s.history.line_user_id = "U" + "f".repeat(32),
    history_of_other_provider: s => s.history.provider = "other",
    history_of_other_oa: s => s.history.oa = "@other",
    expired_history: s => s.history.checked_at = Date.now() - 30000,
    cached_history_in_fresh_response: s => s.history.checked_at = Date.now() - 1,
    future_history: s => s.history.checked_at = Date.now() + 60000,
    missing_attempts: s => delete s.history.attempts,
    truncated_history: s => s.history.next_cursor = "next",
    unknown_payment_for_attempt: s => s.history.unresolved_count = 1,
    missing_total: s => delete s.history.total,
    nonempty_total: s => s.history.total = 1,
    inconsistent_count: s => s.history.attempts.push({ channel: "manual" }),
    conflicting_summary: s => s.proof.prior_attempts = 1,
    manual_sent: s => s.manual("sent"),
    manual_pending: s => s.manual("pending"),
    manual_rejected: s => s.manual("rejected"),
    manual_unknown: s => s.manual("unknown"),
  },
  live_oa_evidence_unavailable: {
    replay_of_preview: s => s.proof.read_id = s.reads[0].read_id,
    missing_reader: s => delete s.env.MEMBERSHIP_OA_EVIDENCE,
    summary_only: s => s.env.MEMBERSHIP_OA_EVIDENCE.read = async () => ({
      tags: [], tags_complete: true, history_complete: true, prior_attempts: 0,
    }),
  },
  evidence_unavailable: {
    disconnected: s => s.env.MEMBERSHIP_OA_EVIDENCE.read = async () => { throw Error("offline"); },
  },
})) {
  for (const [name, change] of Object.entries(cases)) test("OA hold: " + name, async t => {
    const s = fixture(t);
    const approval = await s.approval();
    change(s);
    assert.equal((await s.post(approval)).error, reason);
    assert.equal((await s.preview()).error, reason);
    assert.equal(s.rpc, undefined);
    assert.equal(s.calls.length, 0);
    assert.equal(await s.receipt(), undefined);
  });
}

test("a QA entitlement without a payment reference cannot be used as proof", async t => {
  const s = fixture(t);
  const approval = await s.approval();
  delete s.f.payment_ref;
  delete s.f.source_ref;
  assert.equal((await s.post(approval)).error, "entitlement_invalid");
  assert.equal((await s.post({ action: "preview", payment_ref: "" })).status, 400);
  assert.equal(s.reads.length, 1);
  assert.equal(s.rpc, undefined);
  assert.equal(s.calls.length, 0);
});

test("unrelated verified tags are not receipts or sender payload", async t => {
  const s = fixture(t);
  s.tags("QA-allowed", "unblocked");
  const body = await s.approval();
  assert.equal((await s.post(body)).result, "LINE_API_ACCEPTED");
  assert.equal(s.calls.length, 1);
  assert.ok(!JSON.stringify([await s.rows(), await s.rpc.json(), s.calls[0].json]).includes("QA-allowed"));
});

test("approval is mandatory, actor-bound, same origin, no free-form recipient/copy", async t => {
  const s = fixture(t);
  const body = await s.approval();
  for (const altered of [{approve:false},{approve:"true"},{nonce:crypto.randomUUID()},{to},{text:"replace"},{tags:[]},
      { history: s.history }, { contacts: [s.contact] }, { prior_attempts: 0 }, { identity_verified: true }]) {
    assert.ok((await s.post({...body,...altered})).status >= 400);
  }
  assert.equal((await s.post(body, { ...owner, role:"delegate" })).status, 403);
  assert.equal((await s.post(body, { ...owner, id:"other-owner" })).status, 409);
  assert.equal((await s.post(body, owner, { origin:"https://other.invalid" })).status, 403);
  assert.equal((await s.oldRoute(body, { "Idempotency-Key":"" })).status, 400);
  assert.equal((await s.console({action:"inspect"}, owner, { "Idempotency-Key":"" })).status, 400);
  assert.equal((await s.post(body, owner, { "Idempotency-Key":"" })).status, 403);
  assert.equal(s.calls.length, 0);
});
test("two approvals, changed request keys, concurrent service calls and replay: one attempt in total", async t => {
  const s = fixture(t);
  const a = await s.approval(), b = await s.approval();
  s.parallelRpc = true;
  const results = await Promise.all([s.post(a), s.post(b), s.post(a)]);
  assert.equal(results.filter(r => r.result === "LINE_API_ACCEPTED").length, 1);
  assert.equal((await s.post(a)).status, 409);
  assert.equal((await s.preview()).status, 409);
  assert.equal((await chat.fetch(s.rpc, s.service)).status, 409);
  assert.equal(s.calls.length, 1);
});
for (const code of [401,403,429,500,503,307,409,"timeout","unclear","save_failure"]) {
  test("no retry: " + code, async t => {
    const s = fixture(t);
    if (typeof code === "number") s.http = code;
    s.timeout = code === "timeout";
    s.badBody = code === "unclear";
    s.failReceipt = code === "save_failure";
    const body = await s.approval();
    const expected = [401,403,429].includes(code) ? "LINE_API_REJECTED" : "DELIVERY_UNKNOWN";
    assert.equal((await s.post(body)).result, expected);
    const saved = await s.receipt();
    assert.equal(saved.result, expected);
    if (typeof code === "number") assert.equal(saved.http_status, code);
    assert.equal((await s.post(body)).status,409);
    assert.equal(s.calls.length,1);
  });
}

test("server resolves UID with verified payment when the entitlement omits the client link", async t => {
  const s = fixture(t);
  delete s.f.client;
  const body = await s.approval();
  assert.equal((await s.post(body)).result, "LINE_API_ACCEPTED");
  assert.equal(s.calls.length, 1);
});

test("expired preview requires a new Owner review", async t => {
  const s = fixture(t);
  const body = await s.approval();
  const future = Date.now() + 121000;
  t.mock.method(Date, "now", () => future);
  s.proof.checked_at = s.contact.checked_at = s.history.checked_at = future;
  assert.equal((await s.post(body)).error, "review_again_or_duplicate");
  assert.equal(s.calls.length, 0);
});

test("old manual attempts and missing live feed cannot even create a preview", async t => {
  const s = fixture(t);
  s.manual("sent");
  s.manual("unknown");
  assert.equal((await s.preview()).error, "prior_delivery_unresolved");
  delete s.env.MEMBERSHIP_OA_EVIDENCE;
  assert.equal((await s.preview()).error, "live_oa_evidence_unavailable");
  assert.deepEqual(await s.rows(), []);
  assert.equal(s.calls.length, 0);
});

test("external host, no internal auth, forged payload and no reservation cannot send", async t => {
  const s = fixture(t);
  const headers = {
    "x-mmd-service-binding":"admin-worker", "x-mmd-internal-call":"true", authorization:"Bearer internal-fixture",
  };
  const post = (host, h) => chat.fetch(new Request("https://" + host + NOTICE_RPC, {
    method:"POST", headers:h, body:JSON.stringify({ to, text:"fake", id:"1".repeat(64),
      revision:"f".repeat(64), nonce:crypto.randomUUID() }),
  }), s.service);
  assert.equal((await post("public.invalid",headers)).status,401);
  assert.equal((await post("member-dashboard-chat-worker.local",{})).status,401);
  assert.equal((await post("member-dashboard-chat-worker.local",headers)).status,409);
  s.env.MEMBER_DASHBOARD_CHAT_WORKER.fetch = async req => {
    const data = await req.json();
    return chat.fetch(new Request(req.url, { method:"POST", headers:req.headers,
      body:JSON.stringify({...data, text:"different"}) }), s.service);
  };
  const body = await s.approval();
  assert.equal((await s.post(body)).result, "DELIVERY_UNKNOWN");
  assert.equal((await s.post(body)).status,409);
  assert.equal(s.calls.length,0);
});
test("uncertain receipt cannot be picked up by the outbox retry scan", async t => {
  const s = fixture(t);
  s.timeout = true;
  await s.post(await s.approval());
  const result = await drainPaymentNotifications({ bucket:s.env.LINE_SLIP_EVIDENCE,
    lane:"owner-membership-line", deliver:assert.fail, now:Date.now()+86400000 });
  assert.equal(result.scanned,0);
  assert.equal(s.calls.length,1);
});
test("Inbox metadata is read only for inspection, never as OA clearance or a manual receipt", async t => {
  const s = fixture(t);
  const report = await s.report();
  delete s.env.MEMBERSHIP_OA_EVIDENCE;
  s.inbox = [{fields:{source:"line", line_user_id:to, line_id:"123", inbox_id:"line_123",
    linked_payment:[record("p")], "Canonical Client":[record("c")], linked_member:[record("m")]}}];
  const data = await s.inspect();
  assert.deepEqual(data.inbox, {state:"unverified", direct:0, groups:0, unknown:1, combined:0,
    payment_link_observed:false, legacy_exclusion_hint:false});
  assert.equal(data.send_enabled,false);
  assert.equal(data.identity,"unverified");
  assert.equal(data.history,"unverified");
  assert.equal(data.tags,"unverified");
  assert.equal(data.review,undefined);
  assert.equal(data.recipient,null);
  assert.equal((await s.console(report)).status,409);
  assert.equal((await s.preview()).status,409);
  assert.equal(s.inboxReads.length,1);
  const query = s.inboxReads[0];
  assert.equal(query.get("filterByFormula"), '{line_user_id}="' + to + '"');
  assert.deepEqual(query.getAll("fields[]"), ["line_user_id","source","inbox_id","line_id","linked_member",
    "Canonical Client","linked_payment","legacy_tags"]);
  for (const raw of [to,ref,record("m"),record("c"),record("p"),"line_123"]) assert.ok(!JSON.stringify(data).includes(raw));
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});

const qaRef = "pay_qaonly_" + "a".repeat(16);
async function qaFixture(t) {
  const s = fixture(t);
  const client = "isolated-qa-client";
  const accountKey = await digest("kenji-cta/checkout/v2:" + await digest(to));
  const link = await digest(JSON.stringify(["kenji-oa-qa/v1", to, client]));
  const key = "qa/membership-oa-review/v1/" + accountKey + "/" + qaRef + ".json";
  const fields = { ...s.f, payment_ref:qaRef, entitlement_id:"qa-only-"+qaRef, source_ref:"payment:"+qaRef };
  delete fields.line_user_id;
  s.qa = {
    schema:"mmd.kenji.qa.membership-oa-review.v1", environment:"isolated-qa", synthetic:true,
    scope:"membership_review_only", accountKey, qa_link_sha256:link, payment_ref:qaRef,
    payment:{id:record("p"), fields:{...s.payment,"Payment Reference":qaRef,payment_ref:qaRef}},
    entitlement:{id:record("e"), fields},
    model_enabled:false, send_enabled:false, apply_entitlement:false, settle_payment:false,
    manual_history_verified:false, tags_verified:false,
  };
  s.qaGets = [];
  Object.assign(s.env, {
    QA_ENABLED:"true", PRIVATE_HANDOFF_QA:"true", PRIVATE_QA_CLIENT_BY_SUBJECT:{[to]:client},
    QA_STORAGE:{async get(k) {
      s.qaGets.push(k);
      if (k !== key || s.missingQa) return null;
      const raw = s.raw ?? JSON.stringify(s.qa);
      return {key, size:new TextEncoder().encode(raw).length, text:async()=>raw, ...s.object};
    }},
  });
  s.inspectQa = (body={}, actor=owner) => s.console({action:"inspect_qa", payment_ref:qaRef, ...body}, actor);
  t.after(async () => {
    assert.equal(s.airtableReads || 0,0);
    assert.equal(s.ledgerReads || 0,0);
    assert.equal(s.reads.length,0);
    assert.equal(s.rpc,undefined);
    assert.equal(s.calls.length,0);
    assert.deepEqual(await s.rows(),[]);
  });
  return s;
}

test("isolated QA reads exactly one scoped R2 key and cannot authorize a notice", async t => {
  const s = await qaFixture(t);
  const v = await s.inspectQa();
  assert.deepEqual(v,{status:200,mode:"isolated-qa",qa_fixture:"matched",identity:"unverified",
    manual_ledger:{history:"incomplete",hold:true,reason:"incomplete"},
    tags:"unverified",history:"unverified",send_enabled:false,lock:"SEND_LOCKED",reason:"live_oa_evidence_unavailable"});
  assert.deepEqual(s.qaGets,["qa/membership-oa-review/v1/"+s.qa.accountKey+"/"+qaRef+".json"]);
  for (const action of ["inspect","inspect_oa","record_manual"]) {
    assert.equal((await s.console({action,payment_ref:qaRef})).status,400);
  }
  assert.equal((await s.post({action:"preview",payment_ref:qaRef})).status,400);
  assert.equal((await s.oldRoute({action:"send",payment_ref:qaRef})).status,403);
  assert.equal(s.qaGets.length,1);
});

test("QA accepts only Owner + exact server-selected scope", async t => {
  const s = await qaFixture(t);
  for (const extra of [{payment_ref:ref},{payment_ref:qaRef+"/x"},{key:"unsafe"},{approve:true},
    {line_user_id:to},{tags:[]},{history:[]},{qa_link_sha256:s.qa.qa_link_sha256}]) {
    assert.equal((await s.inspectQa(extra)).status,400);
  }
  assert.equal((await s.inspectQa({}, {role:"staff",id:"staff"})).status,403);
  assert.equal(s.qaGets.length,0);
});

for (const [name, change] of Object.entries({
  disabled: s => s.env.QA_ENABLED = "false",
  not_qa: s => delete s.env.PRIVATE_HANDOFF_QA,
  wrong_store: s => s.env.QA_STORAGE = s.env.LINE_SLIP_EVIDENCE,
  no_store: s => delete s.env.QA_STORAGE,
  model_on: s => s.env.LINE_KENJI_MODEL_ENABLED = "true",
  no_map: s => delete s.env.PRIVATE_QA_CLIENT_BY_SUBJECT,
  ambiguous: s => s.env.PRIVATE_QA_CLIENT_BY_SUBJECT["U"+"d".repeat(32)] = "other",
  changed_subject: s => s.env.PRIVATE_QA_CLIENT_BY_SUBJECT = {["U"+"a".repeat(32)]:"other"},
  changed_client: s => s.env.PRIVATE_QA_CLIENT_BY_SUBJECT[to] = "wrong",
  missing: s => s.missingQa = true,
  partial: s => s.object = {range:{offset:1}},
  too_large: s => s.object = {size:8193},
  wrong_key: s => s.object = {key:"wrong"},
  bad_json: s => s.raw = "{",
  throwing: s => s.object = {text:async()=>{throw Error(to)}},
  wrong_environment: s => s.qa.environment = "production",
  not_synthetic: s => s.qa.synthetic = false,
  altered_link: s => s.qa.qa_link_sha256 = "x",
  forged_recipient: s => s.qa.entitlement.fields.line_user_id = to,
  payment_mismatch: s => s.qa.payment.fields["Payment Reference"] = ref,
  pending: s => s.qa.payment.fields["Verification Status"] = "Pending",
  expired: s => s.qa.entitlement.fields.expire_at = "2000-01-01T00:00:00.000Z",
  other_member: s => s.qa.payment.fields.Member = [record("x")],
  stale_approval: s => s.qa.tags_verified = true,
  false_history: s => s.qa.manual_history_verified = true,
  mutating: s => s.qa.apply_entitlement = true,
  payment_write: s => s.qa.settle_payment = true,
  send_requested: s => s.qa.send_enabled = true,
  missing_flag: s => delete s.qa.model_enabled,
})) test("QA stops before OA or fallback: "+name, async t=>{
  const s = await qaFixture(t);
  let calls = 0;
  s.env.QA_MEMBERSHIP_OA_EVIDENCE = {readContact(){calls++;}};
  change(s);
  const v = await s.inspectQa();
  assert.equal(v.status,409);
  assert.equal(v.lock,"SEND_LOCKED");
  assert.equal(v.send_enabled,false);
  assert.equal(v.review,undefined);
  assert.ok(!JSON.stringify(v).includes(to));
  assert.equal(calls,0);
});

function attachQaFeed(s) {
  const scope = {payment_ref:qaRef, qa_link_sha256:s.qa.qa_link_sha256};
  const live = () => ({...scope,source:"line_oa_live",checked_at:Date.now(),...s.qaLive});
  s.qaHistoryReads = 0;
  s.env.QA_MEMBERSHIP_OA_EVIDENCE = {
    async readContact(q) {
      s.contactRead = q;
      const evidence = {...s.proof,...live(),read_id:q.read_id, contacts:[{...s.contact,...live(),...s.qaContact}]};
      delete evidence.history;
      return evidence;
    },
    async readManualHistory(q) {
      s.qaHistoryReads++;
      s.historyRead = q;
      return {...s.history,...live(),read_id:q.read_id,...s.qaHistory};
    },
  };
}

test("Owner QA read-only proof requires both authorized readers, same subject, payment and read", async t => {
  const s = await qaFixture(t);
  attachQaFeed(s);
  const v = await s.inspectQa();
  assert.equal(v.identity,"verified");
  assert.equal(v.tags,"clear");
  assert.equal(v.history,"clear");
  assert.deepEqual(s.historyRead,{...s.contactRead,provider:"qa"});
  assert.equal(s.contactRead.payment_ref,qaRef);
  assert.equal(s.contactRead.line_user_id,to);
  assert.equal(v.send_enabled,false);
  assert.equal(v.lock,"SEND_LOCKED");
  assert.equal(v.review,undefined);
  for (const raw of [to,qaRef,record("m"),record("c"),s.qa.qa_link_sha256,s.contactRead.read_id]) {
    assert.ok(!JSON.stringify(v).includes(raw));
  }
  s.tags("#block","#ban");
  s.manual("unknown");
  const next = await s.inspectQa();
  assert.equal(next.tags,"excluded");
  assert.equal(next.history,"prior_attempt");
  assert.equal(next.send_enabled,false);
  assert.equal(next.review,undefined);
});

test("QA never accepts partial, cross-account, old or outbox-only evidence", async t => {
  const s = await qaFixture(t);
  attachQaFeed(s);
  s.qaContact = {qa_link_sha256:"other"};
  assert.equal((await s.inspectQa()).identity,"unverified");
  assert.equal(s.qaHistoryReads,0);
  s.qaContact = {tags_complete:false};
  for (const change of [{qa_link_sha256:"other"},{read_id:"old"},{payment_ref:ref},{includes_manual:false},
      {checked_at:1},{unresolved_count:1},{next_cursor:"more"},{provider:"other"}]) {
    s.qaHistory = change;
    const v = await s.inspectQa();
    assert.equal(v.tags,"unverified");
    assert.equal(v.history,"unverified");
    assert.equal(v.review,undefined);
    assert.equal(v.send_enabled,false);
  }
  delete s.env.QA_MEMBERSHIP_OA_EVIDENCE.readManualHistory;
  assert.equal((await s.inspectQa()).history,"unverified");
});

// Same shape as the Owner's QA observation, never its actual IDs or messages.
function attachObservedThread(s, feed = s.env.QA_MEMBERSHIP_OA_EVIDENCE = {}) {
  const incoming_ids = Array.from({length:25}, (_,i) => String(900000000000000001n + BigInt(i)));
  const seen = s.observation = { oa:"@mmdprive", chat_type:"direct", chat_key:"qa-thread",
    observed_at:Date.now()-60000, incoming_ids,
    tags:{chat_key:"qa-thread",values:["#Test"],total:1,complete:true,next_cursor:null} };
  const subject = {oa:seen.oa,provider:"qa",line_user_id:to};
  const inbound = id => ({ ...subject,source:"line",line_id:id,inbox_id:"line_"+id,
    metadata:{source_channel:"line",source_message_id:id,source_user_id:to} });
  const command = incoming_ids[24];
  s.indexRows = [1,4,12].map(i=>inbound(incoming_ids[i]));
  s.indexRows.push({...subject,source:"line_oa",status:"done",line_id:"outbound_"+command,
    inbox_id:"line_outbound_"+command,metadata:{schema:"mmd.kenji_line_conversation_history.v1",
      source_event_id:command,direction:"outbound",actual_sent:true,delivery_status:"sent"}});
  feed.readOwnerObservation = async q => ({...q,source:"owner_oa_manager",owner_verified:true,
    sender_oa:seen.oa,provider:"qa",sender_provider:"qa",checked_at:Date.now(),observation:seen,...s.viewOverride});
  feed.readMessageIndex = async q => {
    s.indexRead = q;
    return {...q,source:"console_inbox",scope:"oa_message_ids",complete:true,next_cursor:null,
      checked_at:Date.now(),queried_ids:q.incoming_ids,rows:s.indexRows,total:s.indexRows.length,...s.indexOverride};
  };
}

test("Owner QA: three exact inbound matches, one automatic response, no manual coverage", async t => {
  const s = await qaFixture(t);
  attachObservedThread(s);
  const v = await s.inspectQa();
  const seen = s.observation;
  assert.equal(s.indexRead.qa_link_sha256,s.qa.qa_link_sha256);
  assert.equal(s.indexRead.line_user_id,to);
  assert.equal(s.indexRead.payment_ref,qaRef);
  assert.equal(v.lock,"SEND_LOCKED");
  assert.equal(v.send_enabled,false);
  assert.equal(v.review,undefined);
  assert.equal(v.identity,"unverified");
  assert.equal(v.tags,"unverified");
  assert.deepEqual(v.message_link,{state:"matched",matched:3,kenji_replies:1,observed_at:seen.observed_at,
    references:await Promise.all([1,4,12].map(async i=>(await digest(seen.incoming_ids[i])).slice(0,12))),
    owner_tags:{seen:["#Test"],complete:true,exclusion:false}});
  assert.deepEqual(v.manual_ledger,{history:"incomplete",hold:true,reason:"incomplete"});
  for (const raw of [...seen.incoming_ids,seen.chat_key,qaRef,to,s.qa.qa_link_sha256,s.indexRead.read_id]) {
    assert.ok(!JSON.stringify(v).includes(raw));
  }
  assert.equal((await s.inspectQa({observation:seen})).status,400);
  assert.equal((await s.inspectQa({incoming_ids:seen.incoming_ids})).status,400);
  s.indexRows = s.indexRows.slice(-1);
  const bot = await s.inspectQa();
  assert.deepEqual(bot.message_link,{state:"unverified",kenji_replies:1});
  assert.equal(bot.manual_ledger.hold,true);
});

for (const [name, mutate] of Object.entries({
  owner_unverified:s=>s.viewOverride={owner_verified:false},
  wrong_oa:s=>s.observation.oa="@other",
  group_thread:s=>s.observation.chat_type="group",
  repeated_id:s=>s.observation.incoming_ids.push(s.observation.incoming_ids[0]),
  numeric_id:s=>s.observation.incoming_ids[0]=Number(s.observation.incoming_ids[0]),
  provider:s=>s.viewOverride={sender_provider:"other"},
  wrong_scope:s=>s.indexOverride={qa_link_sha256:"other"},
  wrong_ref:s=>s.indexOverride={payment_ref:ref},
  replay:s=>s.indexOverride={read_id:"cached"},
  partial:s=>s.indexOverride={next_cursor:"more"},
  omitted_id:s=>s.indexOverride={queried_ids:s.observation.incoming_ids.slice(1)},
  duplicate:s=>s.indexRows.push(s.indexRows[0]),
  wrong_user:s=>s.indexRows[0].line_user_id="U"+"d".repeat(32),
  wrong_source_user:s=>s.indexRows[0].metadata.source_user_id="U"+"e".repeat(32),
  wrong_message:s=>s.indexRows[0].metadata.source_message_id=s.observation.incoming_ids[2],
  wrong_inbox:s=>s.indexRows[0].inbox_id=s.indexRows[1].inbox_id,
  group:s=>s.indexRows[0].metadata.source_type="group",
  room:s=>s.indexRows[0].metadata.source_room_id="group",
  unconfirmed_auto:s=>s.indexRows[3].metadata.actual_sent=false,
  wrong_command:s=>s.indexRows[3].metadata.source_event_id=s.observation.incoming_ids[4],
  unrelated_response:s=>s.indexRows[3].metadata.schema="other",
  index_offline:s=>s.env.QA_MEMBERSHIP_OA_EVIDENCE.readMessageIndex=async()=>{throw Error("offline");},
})) {
  test("Owner QA refuses ambiguous message evidence: "+name, async t => {
    const s = await qaFixture(t);
    attachObservedThread(s);
    mutate(s);
    const v = await s.inspectQa();
    assert.deepEqual(v.message_link,{state:"unverified"});
    assert.equal(v.manual_ledger.hold,true);
    assert.equal(v.lock,"SEND_LOCKED");
    assert.equal(v.send_enabled,false);
  });
}

test("Owner observations cannot clear current tags or disclose other labels", async t => {
  const s = await qaFixture(t);
  attachQaFeed(s);
  attachObservedThread(s,s.env.QA_MEMBERSHIP_OA_EVIDENCE);
  for (const tag of ["#ban","#BLOCK","#b\u200ban"]) {
    Object.assign(s.observation.tags,{values:["#Test",tag,"private label"],total:3,complete:false});
    const v = await s.inspectQa();
    assert.equal(v.tags,"clear"); // independent live reader
    assert.equal(v.reason,"owner_exclusion_observed");
    assert.equal(v.message_link.owner_tags.exclusion,true);
    assert.equal(v.message_link.owner_tags.complete,false);
    assert.ok(!JSON.stringify(v).includes("private label"));
    assert.equal(v.send_enabled,false);
  }
  s.observation.tags.chat_key="another-room";
  const bad = await s.inspectQa();
  assert.equal(bad.message_link.owner_tags,undefined);
  assert.equal(bad.manual_ledger.reason,"qa_only");
  assert.equal(bad.lock,"SEND_LOCKED");
});

test("QA ledger: automatic replies never prove manual delivery or absence", async t => {
  const s = await qaFixture(t);
  attachQaFeed(s);
  attachObservedThread(s,s.env.QA_MEMBERSHIP_OA_EVIDENCE);
  for (const [change, expected] of [
    [{complete:false},"incomplete"],[{next_cursor:"more"},"incomplete"],[{unresolved_count:1},"incomplete"],
    [{attempts:[{channel:"kenji",result:"sent"}],total:1},"incomplete"],
    [{attempts:[{channel:"manual",result:"sent",payment_ref:ref}],total:1},"incomplete"],
    [{attempts:[{channel:"manual",result:"pending"}],total:1},"unknown"],
    [{attempts:[{channel:"manual",result:"unknown"}],total:1},"unknown"],
    [{attempts:[{channel:"manual",result:"failed"}],total:1},"prior_attempt"],
    [{attempts:[{channel:"manual",result:"sent"}],total:1},"prior_attempt"],
  ]) {
    s.qaHistory = change;
    const v = await s.inspectQa();
    assert.equal(v.message_link.kenji_replies,1);
    assert.deepEqual(v.manual_ledger,{history:expected,hold:true,reason:expected});
    assert.equal(v.lock,"SEND_LOCKED");
    assert.equal(v.send_enabled,false);
  }
});

test("Owner review holds on partial or mixed history even with empty ledger; unknown report sticks", async t => {
  const s = fixture(t);
  attachObservedThread(s,s.env.MEMBERSHIP_OA_EVIDENCE);
  for (const bad of [{complete:false},{attempts:[{channel:"kenji",result:"sent"}],total:1}]) {
    const old = structuredClone(s.history);
    Object.assign(s.history,bad);
    const view = await s.inspect();
    assert.equal(view.message_link.matched,3);
    assert.equal(view.ledger.state,"empty");
    assert.equal(view.manual_ledger.reason,"incomplete");
    assert.equal(view.send_enabled,false);
    assert.equal((await s.preview()).error,"prior_delivery_unresolved");
    Object.assign(s.history,old);
  }
  assert.equal((await s.console(await s.report())).result,"MANUAL_HOLD_RECORDED");
  const v = await s.inspect();
  assert.deepEqual(v.manual_ledger,{history:"clear",hold:true,reason:"unknown"});
  assert.equal(v.review,undefined);
  assert.equal((await s.preview()).status,409);
  assert.equal(s.calls.length,0);
});

test("an Owner exclusion or conflict can veto but cannot replace the live checks", async t => {
  const s = fixture(t);
  attachObservedThread(s,s.env.MEMBERSHIP_OA_EVIDENCE);
  const body = await s.approval();
  for (const tag of ["#ban","#block"]) {
    s.observation.tags.values = [tag];
    assert.equal((await s.preview()).error,"owner_exclusion_observed");
    assert.equal((await s.post(body)).error,"owner_exclusion_observed");
  }
  s.observation.tags.values = ["#Test"];
  s.observation.tags.complete = false;
  assert.equal((await s.post(body)).error,"owner_evidence_incomplete");
  s.observation.tags.complete = true;
  s.proof.provider = s.proof.sender_provider = s.contact.provider = s.history.provider = "another";
  assert.deepEqual((await s.inspect()).message_link,{state:"unverified"});
  assert.equal((await s.post(body)).error,"owner_evidence_incomplete");
  delete s.env.MEMBERSHIP_OA_EVIDENCE.read;
  assert.equal((await s.post(body)).error,"live_oa_evidence_unavailable");
  assert.equal(s.calls.length,0);
  assert.equal(s.rpc,undefined);
});

test("QA pane cannot show a real entitlement, payment or manual hold control", async t => {
  const s = await qaFixture(t);
  attachObservedThread(s);
  const refInput = {value:qaRef}, consent = {}, inspect = {}, live = {}, save = {}, summary = {}, status = {}, form = {};
  const root = {
    querySelectorAll: name => name === "input" ? [refInput, consent] : [inspect,live,save],
    querySelector: name => ({fieldset:form,select:{}, "[data-summary]":summary,"[role=status]":status})[name],
  };
  const requests = [];
  vm.runInNewContext(membershipNoticePanel().split("<script>")[1].split("</script>")[0], {
    crypto, document:{getElementById:()=>root},
    fetch:async(url,init)=>{
      const body = JSON.parse(init.body);
      requests.push([url,body]);
      const out = await s.console(body,owner,init.headers);
      return reply(out,out.status);
    },
  });
  refInput.oninput();
  assert.equal(live.hidden,true);
  await inspect.onclick();
  assert.match(summary.textContent,/QA เท่านั้น/);
  assert.match(summary.textContent,/รหัสข้อความเข้า 3 รายการ/);
  assert.match(summary.textContent,/ไม่ใช่ผลสด.*#Test/);
  assert.match(summary.textContent,/Kenji อัตโนมัติ: พบ 1 คำตอบ/);
  assert.match(summary.textContent,/ระงับการส่งซ้ำ: ประวัติไม่ครบ/);
  assert.doesNotMatch(summary.textContent,/ยอดและสิทธิ์สมาชิก: ตรวจตรงกัน/);
  assert.match(status.textContent,/SEND_LOCKED/);
  assert.equal(form.hidden,true);
  assert.equal(save.disabled,true);
  await save.onclick();
  assert.deepEqual(requests,[[MEMBERSHIP_REVIEW,{action:"inspect_qa",payment_ref:qaRef}]]);
  refInput.value=ref;
  refInput.oninput();
  assert.equal(live.hidden,false);
  assert.equal(summary.textContent,"");
});

test("legacy tags warn only; a duplicate inbound ID is not a second send", async t => {
  const s = fixture(t);
  delete s.env.MEMBERSHIP_OA_EVIDENCE;
  const f = {source:"line",line_user_id:to,line_id:"123",inbox_id:"line_123"};
  for (const tag of ["#block","＃ＢＡＮ","#block #ban"]) {
    s.inbox = [{fields:{...f, legacy_tags:tag,linked_payment:[record("x")]}}];
    const data = await s.inspect();
    assert.equal(data.tags,"unverified");
    assert.equal(data.inbox.legacy_exclusion_hint,true);
    assert.equal(data.inbox.payment_link_observed,false);
    assert.ok(!JSON.stringify(data).includes(tag));
  }
  s.inbox = [{fields:f},{fields:{...f}}];
  const view = await s.inspect();
  assert.equal(view.inbox.reason,"duplicate_inbox_id");
  assert.equal(view.inbox.state,"unverified");
  assert.equal(view.history,"unverified");
  assert.equal(view.review,undefined);
  assert.equal(view.send_enabled,false);
  assert.deepEqual(await s.rows(),[]);
  assert.equal(s.calls.length,0);
});

test("empty, truncated, outbound only and mismatched Inbox never identify a live contact", async t => {
  const s = fixture(t);
  delete s.env.MEMBERSHIP_OA_EVIDENCE;
  const f = {source:"line",line_user_id:to,line_id:"123",inbox_id:"line_123"};
  for (const rows of [[],Array(100).fill(f),[{...f,source:"line_oa"}],[{...f,line_user_id:"U"+"c".repeat(32)}],
    [{...f,linked_member:[record("q")]}],[{...f,"Canonical Client":[record("q")]}],[{...f,inbox_id:"wrong"}]]) {
    s.inbox = rows.map(fields => ({fields}));
    const data = await s.inspect();
    assert.equal(data.inbox.state,"unverified");
    assert.equal(data.review,undefined);
    assert.equal(data.send_enabled,false);
  }
  assert.deepEqual(await s.rows(),[]);
  assert.equal(s.calls.length,0);
});

test("Owner inspection: same payment, masked evidence, no writes or LINE credentials needed", async t => {
  const s = fixture(t);
  delete s.env.INTERNAL_TOKEN;
  delete s.env.MEMBER_DASHBOARD_CHAT_WORKER;
  s.tags("qa-private-label");
  const view = await s.inspect();
  assert.equal(view.status, 200);
  assert.equal(view.send_enabled, false);
  assert.equal(view.identity, "verified");
  assert.equal(view.recipient, "…" + to.slice(-6));
  assert.equal(view.tags, "clear");
  assert.equal(view.history, "clear");
  assert.deepEqual(view.ledger, {state:"empty"});
  assert.equal(view.nonce, undefined);
  for (const raw of [to, ref, owner.id, "qa-private-label", record("c"), record("m"), "MY STATUS"]) {
    assert.ok(!JSON.stringify(view).includes(raw));
  }
  assert.deepEqual(await s.rows(), []);
  assert.equal(s.calls.length, 0);
});

test("Console: legacy send and preview are disconnected, even for an Owner with a valid approval", async t => {
  const s = fixture(t);
  const approval = await s.approval();
  for (const body of [{ action:"preview" }, approval]) {
    assert.equal((await s.oldRoute(body)).error, "membership_send_disabled");
    assert.equal((await s.console(body)).status, 400);
  }
  assert.equal(s.rpc, undefined);
  assert.equal(s.calls.length, 0);
  assert.equal(await s.receipt(), undefined);
});

for (const outcome of ["MANUAL_SENT", "MANUAL_FAILED", "MANUAL_UNKNOWN"]) {
  test("owner-only terminal manual hold, outside retry scans: " + outcome, async t => {
    const s = fixture(t);
    const approval = await s.approval();
    const body = await s.report(outcome);
    const results = await Promise.all([s.console(body), s.console(body), s.console(body)]);
    assert.equal(results.filter(r => r.result === "MANUAL_HOLD_RECORDED").length, 1);
    assert.equal(results.filter(r => r.status === 409).length, 2);
    const view = await s.inspect();
    assert.equal(view.send_enabled, false);
    assert.equal(view.review, undefined);
    assert.equal(view.ledger.state, "owner_report");
    assert.equal(view.ledger.result, outcome);
    assert.ok(view.ledger.recorded_at > 0);
    assert.equal((await s.console({...body, outcome:"MANUAL_FAILED"})).status, 409);
    assert.equal((await s.post(approval)).status, 409);
    assert.equal((await s.preview()).status, 409);
    assert.equal((await s.inspect()).ledger.result, outcome);
    const rows = await s.rows();
    assert.equal(rows.filter(r => r.source === "owner_report").length, 1);
    for (const raw of [to, ref, owner.id, record("c"), record("m"), body.review, "MY STATUS"]) {
      assert.ok(!JSON.stringify(rows).includes(raw));
    }
    const scan = await drainPaymentNotifications({bucket:s.env.LINE_SLIP_EVIDENCE,
      lane:"owner-membership-line", deliver:assert.fail});
    assert.equal(scan.scanned, 0);
    assert.equal(s.rpc, undefined);
    assert.equal(s.calls.length, 0);
  });
}

test("manual observation cannot replace or reinterpret a previously accepted system request", async t => {
  const s = fixture(t);
  const report = await s.report();
  await s.post(await s.approval());
  assert.equal((await s.console(report)).status, 409);
  const view = await s.inspect();
  assert.equal(view.ledger.state, "outbox");
  assert.equal(view.ledger.result, "LINE_API_ACCEPTED");
  assert.equal(view.review, undefined);
  assert.equal(s.calls.length, 1);
});

test("Owner review cannot turn conflicting tags, incomplete history or manual sends into clearance", async t => {
  const s = fixture(t);
  s.tags("#ban", "#block");
  s.history.includes_manual = false;
  let view = await s.inspect();
  assert.equal(view.tags, "excluded");
  assert.equal(view.history, "unverified");
  s.history.includes_manual = true;
  s.manual("unknown");
  view = await s.inspect();
  assert.equal(view.history, "prior_attempt");
  assert.equal((await s.console(await s.report())).result, "MANUAL_HOLD_RECORDED");
  assert.equal((await s.inspect()).tags, "excluded");
  assert.equal((await s.inspect()).history, "prior_attempt");
  assert.equal((await s.preview()).status, 409);
  assert.equal(s.calls.length, 0);
});
for (const [name, mutate] of Object.entries({
  no_live_source: s => {
    delete s.env.MEMBERSHIP_OA_EVIDENCE;
    s.inbox = [];
  },
  wrong_user: s => s.contact.line_user_id = "U" + "c".repeat(32),
  wrong_payment: s => s.proof.payment_ref = "pay_" + "d".repeat(24),
  missing_payment: s => delete s.f.payment_ref,
  changed_entitlement: s => s.f.expire_at = "2098-01-01T00:00:00Z",
  changed_tags: s => s.tags("#BLOCK"),
  changed_history: s => s.manual("failed"),
  failed_ledger_write: s => s.failStore = true,
  unreadable_ledger: s => s.env.LINE_SLIP_EVIDENCE.get = async () => { throw Error(to); },
  missing_storage: s => delete s.env.LINE_SLIP_EVIDENCE,
  invalid_read: s => s.env.LINE_SLIP_EVIDENCE.get = async () => undefined,
  corrupt_ledger: s => s.env.LINE_SLIP_EVIDENCE.get = async () => ({text: async () => "{}"}),
  invalid_live_source: s => s.env.MEMBERSHIP_OA_EVIDENCE.read = async () => { throw Error(ref); },
  takeover: s => s.proof.owner_hold = true,
  paused: s => s.controls = "enabled",
})) test("ledger fail-closed: " + name, async t => {
  const s = fixture(t);
  const report = await s.report();
  mutate(s);
  const result = await s.console(report);
  assert.ok(result.status >= 400);
  assert.ok(!JSON.stringify(result).includes(to));
  const view = await s.inspect();
  assert.ok(!view.send_enabled);
  if (["no_live_source", "wrong_user", "wrong_payment", "invalid_live_source", "takeover"].includes(name)) {
    assert.equal(view.identity, "unverified");
    assert.equal(view.recipient, null);
    assert.equal(view.review, undefined);
  }
  if (["unreadable_ledger", "corrupt_ledger", "missing_storage", "invalid_read"].includes(name)) {
    assert.equal(view.ledger.state, "unverified");
    assert.equal(view.review, undefined);
  }
  assert.deepEqual(await s.rows(), []);
  assert.equal(s.calls.length, 0);
});

test("review is bound to Owner, origin, deadline and fixed outcomes; no browser evidence or override", async t => {
  const s = fixture(t);
  const report = await s.report();
  for (const role of ["delegate", "service", "reviewer", "unknown"]) {
    assert.equal((await s.console({action:"inspect"}, {...owner,role})).status, 403);
    assert.equal((await s.console(report, {...owner,role})).status, 403);
  }
  assert.equal((await s.console(report, {...owner, id:"other"})).status, 409);
  assert.equal((await s.console(report, owner, {origin:"https://other.invalid"})).status, 403);
  for (const patch of [{confirm:false}, {confirm:"true"}, {action:"clear"}, {outcome:"NONE"}, {tags:[]},
    {history_complete:true}, {line_user_id:to}, {note:"text"}, {review:"f".repeat(64)}, {until:report.until+1}]) {
    assert.ok((await s.console({...report, ...patch})).status >= 400);
  }
  t.mock.method(Date, "now", () => report.until);
  assert.equal((await s.console(report)).error, "review_again");
  assert.deepEqual(await s.rows(), []);
  assert.equal(s.calls.length, 0);
});

test("lost acknowledgement never permits another ledger write or another notice", async t => {
  const s = fixture(t);
  const report = await s.report();
  const bucket = s.env.LINE_SLIP_EVIDENCE;
  const put = bucket.put;
  let writes = 0;
  bucket.put = async (...args) => {
    writes++;
    await put(...args);
    throw Error("lost acknowledgement");
  };
  assert.equal((await s.console(report)).status, 503);
  assert.equal((await s.console(report)).status, 409);
  assert.equal((await s.inspect()).ledger.result, "MANUAL_UNKNOWN");
  assert.equal((await s.preview()).status, 409);
  assert.equal(writes, 1);
  assert.equal(s.calls.length, 0);
});

test("an Owner report and an isolated Kenji reservation compete for one payment lock", async t => {
  const s = fixture(t);
  const approval = await s.approval();
  const report = await s.report();
  const [manual, system] = await Promise.all([s.console(report), s.post(approval)]);
  assert.deepEqual([manual.status, system.status].sort(), [200, 409]);
  assert.equal(s.calls.length, manual.status === 200 ? 0 : 1);
  assert.equal((await s.inspect()).ledger.state, manual.status === 200 ? "owner_report" : "outbox");
  assert.equal((await s.rows()).filter(row => row.status === "manual_review").length, 1);
});

test("Owner panel only inspects and records a hold with explicit confirmation; never sends", async t => {
  const s = fixture(t);
  const refInput = {value:ref}, consent = {}, inspect = {}, live = {}, save = {}, summary = {}, status = {}, form = {}, option = {};
  const root = {
    querySelectorAll: name => name === "input" ? [refInput, consent] : [inspect, live, save],
    querySelector: name => ({fieldset:form, select:option, "[data-summary]":summary, "[role=status]":status})[name],
  };
  const markup = membershipNoticePanel();
  assert.ok(!markup.includes(MEMBERSHIP_SEND));
  const requests = [];
  vm.runInNewContext(markup.split("<script>")[1].split("</script>")[0], {
    crypto, document: { getElementById: () => root },
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push([url, body.action]);
      const result = await s.console(body, owner, init.headers);
      return reply(result, result.status);
    },
  });
  await live.onclick();
  assert.match(summary.textContent, /ตรวจครบ ไม่พบ/);
  assert.match(summary.textContent, /น. ไทย/);
  assert.equal(form.hidden, true);
  assert.equal(save.disabled, true);
  await inspect.onclick();
  assert.match(summary.textContent,/ไม่ยืนยันว่าไม่เคยส่ง/);
  assert.equal(form.hidden, false);
  assert.equal(save.disabled, true);
  option.value = "MANUAL_FAILED";
  option.onchange();
  assert.equal(save.disabled, true);
  consent.checked = true;
  consent.onchange();
  assert.equal(save.disabled, false);
  refInput.oninput();
  assert.equal(save.disabled, true);
  assert.equal(form.hidden, true);
  assert.equal(consent.checked, false);
  await inspect.onclick();
  option.value = "MANUAL_UNKNOWN";
  option.onchange();
  consent.checked = true;
  consent.onchange();
  const pending = save.onclick();
  assert.equal(save.disabled, true);
  await Promise.all([pending, save.onclick()]);
  assert.match(status.textContent, /บันทึกและกันส่งซ้ำแล้ว/);
  await inspect.onclick();
  assert.match(summary.textContent, /ผู้ดูแลไม่ทราบผล/);
  assert.equal(form.hidden, true);
  assert.deepEqual(requests, ["inspect_oa", "inspect", "inspect", "record_manual", "inspect"].map(a => [MEMBERSHIP_REVIEW, a]));
  assert.equal(s.calls.length, 0);
  assert.equal(s.rpc, undefined);
});

function mirroredGroup(t) {
  const s = fixture(t);
  delete s.env.MEMBERSHIP_OA_EVIDENCE;
  const row = (id, line_id) => ({ id:record(id), fields:{line_id, source:"line", line_user_id:to,
    inbox_id:"line_" + line_id, "Canonical Client":[record("c")]} });
  s.inbox = [row("a","101"), row("b","101"), row("d","102"), row("f","103")];
  const context = i => ({ id:s.inbox[i].id, fields:{line_id:s.inbox[i].fields.line_id} });
  s.contexts = { group:{records:[context(0)]}, generic:{records:[context(1)]}, direct:{records:[context(2)]} };
  return s;
}

test("group ingress with generic mirror counts once; never transfer its payment to a direct chat", async t => {
  const s = mirroredGroup(t);
  for (const r of s.inbox.slice(0,2)) r.fields.linked_payment = [record("p")];
  s.inbox[1].fields.legacy_tags = "#block";
  const view = await s.inspect();
  assert.deepEqual(view.inbox, {state:"uid_observed", direct:1, groups:1, unknown:1, combined:1,
    payment_link_observed:false, legacy_exclusion_hint:true});
  assert.equal(view.identity,"unverified");
  assert.equal(view.history,"unverified");
  assert.equal(view.tags,"unverified");
  assert.equal(view.send_enabled,false);
  assert.equal(view.review,undefined);
  assert.equal(s.inboxReads.length,4);
  for (const params of s.inboxReads.slice(1)) {
    assert.deepEqual(params.getAll("fields[]"),["line_id"]);
    const filter = params.get("filterByFormula");
    assert.ok(filter.includes('{line_user_id}="' + to + '"'));
    assert.ok(filter.includes('"source_user_id":"' + to + '"'));
    assert.ok(filter.includes('"source_message_id":"' + "'&{line_id}&'"));
    assert.ok(!filter.includes("raw_text"));
  }
  s.inbox[2].fields.linked_payment = [record("p")];
  s.inbox.reverse();
  assert.equal((await s.inspect()).inbox.payment_link_observed,true);
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});

test("no one-to-one evidence from a group alone", async t => {
  const s = mirroredGroup(t);
  s.inbox.length = 2;
  s.contexts.direct.records = [];
  const v = await s.inspect();
  assert.equal(v.inbox.groups,1);
  assert.equal(v.inbox.combined,1);
  assert.equal(v.inbox.state,"unverified");
  assert.equal(v.send_enabled,false);
});

for (const [name, change] of Object.entries({
  group_and_direct: s => s.contexts.direct.records.push(s.contexts.generic.records.pop()),
  missing_context: s => s.contexts.generic.records = [],
  wrong_message: s => s.contexts.group.records[0].fields.line_id = "102",
  unrelated_record: s => s.contexts.group.records[0].id = record("z"),
  conflicting_payment: s => s.inbox[1].fields.linked_payment = [record("p")],
  missing_client: s => delete s.inbox[0].fields["Canonical Client"],
  third_copy: s => s.inbox.push({...s.inbox[1], id:record("g")}),
  partial_page: s => s.contexts.direct.offset = "more",
  ambiguous: s => s.contexts.direct.records.push(s.contexts.group.records[0]),
  outgoing_copy: s => s.inbox[1].fields.source = "line_oa",
})) test("Inbox stays unresolved: " + name, async t => {
  const s = mirroredGroup(t);
  change(s);
  const v = await s.inspect();
  assert.equal(v.inbox.state,"unverified");
  assert.equal(v.inbox.combined,undefined);
  assert.equal(v.review,undefined);
  assert.equal(v.send_enabled,false);
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});

function separateSources(t) {
  const s = fixture(t);
  s.inbox = [];
  const current = s.env.MEMBERSHIP_OA_EVIDENCE;
  s.env.MEMBERSHIP_OA_EVIDENCE = {
    async readContact(scope) {
      const result = await current.read(scope);
      delete result.history;
      return result;
    },
    async readManualHistory(scope) {
      s.manualReads = (s.manualReads || 0) + 1;
      s.historyScope = scope;
      return { ...s.history, source:"line_oa_live", read_id:scope.read_id, checked_at:Date.now(), ...s.override };
    },
  };
  s.live = () => s.console({action:"inspect_oa"});
  return s;
}

test("read-only OA checks bind both reads; no review token or sender capability", async t => {
  const s = separateSources(t);
  const v = await s.live();
  assert.equal(v.identity,"verified");
  assert.equal(v.tags,"clear");
  assert.equal(v.history,"clear");
  assert.equal(v.review,undefined);
  assert.equal(v.send_enabled,false);
  assert.deepEqual(s.historyScope,{...s.reads[0], provider:"qa"});
  assert.ok(v.checks.tags_at && v.checks.history_at);
  assert.equal((await s.preview()).status,409);
  assert.equal((await s.inspect()).review,undefined);
  s.tags("secret_other_tag", "#block", "#ban");
  s.manual("unknown");
  const held = await s.live();
  assert.equal(held.tags,"excluded");
  assert.equal(held.history,"prior_attempt");
  assert.notEqual(s.reads[0].read_id,s.reads[1].read_id);
  for (const raw of [to,ref,record("m"),record("c"),s.reads[1].read_id,"secret_other_tag","MANUAL_UNKNOWN"]) {
    assert.ok(!JSON.stringify(held).includes(raw));
  }
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});

test("unverified payer, wrong recipient or non-owner cannot start a manual history read", async t => {
  const s = separateSources(t);
  assert.equal((await s.console({action:"inspect_oa"},{role:"staff",id:"qa"})).status,403);
  assert.equal((await s.console({action:"inspect_oa",tags:[],includes_manual:true})).status,400);
  s.payment["Verification Status"] = "pending";
  assert.equal((await s.live()).status,409);
  assert.equal(s.reads.length,0);
  s.payment["Verification Status"] = "Verified";
  s.contact.line_user_id = "U" + "c".repeat(32);
  assert.equal((await s.live()).identity,"unverified");
  assert.equal(s.manualReads,undefined);
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});

for (const [name, change] of Object.entries({
  no_source: s => delete s.env.MEMBERSHIP_OA_EVIDENCE.readManualHistory,
  timeout: s => s.env.MEMBERSHIP_OA_EVIDENCE.readManualHistory = async () => { throw Error(to); },
  replay: s => s.override = {read_id:"stale"},
  stale: s => s.override = {checked_at:Date.now()-60000},
  other_oa: s => s.override = {oa:"other"},
  outbox: s => s.override = {source:"outbox"},
  incomplete: s => s.history.next_cursor = "second",
  no_manual: s => s.history.includes_manual = false,
  other_payment: s => s.history.payment_ref = "pay_"+"1".repeat(24),
  unresolved: s => s.history.unresolved_count = 1,
})) test("independent OA history not proven: " + name, async t => {
  const s = separateSources(t);
  change(s);
  const v = await s.live();
  assert.equal(v.tags,"clear");
  assert.equal(v.history,"unverified");
  assert.equal(v.checks.history_at,null);
  assert.equal(v.send_enabled,false);
  assert.equal(v.review,undefined);
  assert.equal(s.calls.length,0);
  assert.deepEqual(await s.rows(),[]);
});
