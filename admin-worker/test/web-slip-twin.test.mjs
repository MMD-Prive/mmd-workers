import assert from "node:assert/strict";
import test from "node:test";
import { handlePaymentReviewRequest } from "../src/payment-review-runtime.js";
import { LINE_GROUP_INGRESS_INTERNALS } from "../../member-dashboard-chat-worker/src/line-group-ingress-front-gate.js";
import { findWebTwin, lineSlip } from "../../shared/web-slip-twin.mjs";

const PROOFS = "tblfJfM4Sqag9zrLi";
const line = (over = {}, extraction = {}) => ({ id: "recLine0000000001", createdTime: "2026-12-30T12:18:51.000Z", fields: {
  proof_id: "line_aaaaaaaaaaaaaaaaaaaaaaaa", channel: "line_ofc", status: "pending", amount_thb: 2999, payer_name: "Sample Oat", Client: ["recClient00000001"], created_at: "2026-12-30T12:18:51.000Z",
  note: JSON.stringify({ schema: "line_payment_evidence_v4", sender_display_name: "Sample Oat", r2_key: "line-ofc/payment-proofs/2026/12/line_aaaaaaaaaaaaaaaaaaaaaaaa/original.jpg", evidence_sha256: "a".repeat(64),
    extraction: { amount_thb: 2999, paid_at: "2026-12-30T12:17:00.000Z", method: "ocr", ...extraction } }), ...over } });
const web = (over = {}) => ({ id: "recWeb00000000001", createdTime: "2026-12-30T12:17:56.000Z", fields: {
  proof_id: "webproof_bbbbbbbbbbbbbbbbbbbbbbbb", channel: "web_pay", status: "pending", amount_thb: 2999, payer_name: "sample  oat", payment_ref: "pay_1", payment: ["recPay00000000001"],
  created_at: "2026-12-30T12:17:56.000Z", note: `schema=mmd_web_payment_proof_v1; evidence_sha256=${"b".repeat(64)}`, ...over } });

test("pairs one transfer sent on the website and in LINE", () => {
  assert.deepEqual(findWebTwin(lineSlip(line()), [web()]), { proof_id: "webproof_bbbbbbbbbbbbbbbbbbbbbbbb", payment_ref: "pay_1", verified: false });
  assert.equal(findWebTwin(lineSlip(line()), [web({ status: "verified" })]).verified, true);
  assert.ok(findWebTwin(lineSlip(line({}, { paid_at: null })), [web()]), "an unread time falls back to arrival");
  assert.ok(findWebTwin(lineSlip(line()), [web({ payer_name: "Typed Name", Client: ["recClient00000001"] })]), "same client");
});

test("spaces, emoji and punctuation in the LINE name do not hide the copy", () => {
  const pair = (inLine, onWeb) => findWebTwin(lineSlip(line({ Client: [], payer_name: inLine, note: JSON.stringify({ schema: "line_payment_evidence_v4", sender_display_name: inLine, extraction: { amount_thb: 2999, paid_at: "2026-12-30T12:17:00.000Z" } }) })), [web({ payer_name: onWeb })]);
  assert.ok(pair("Oat 59🗝", "Oat59🗝️")); assert.ok(pair("โอ๊ต.", "โอ๊ต")); assert.ok(pair("🔑", "🔑"));
  assert.equal(pair("Oat 59", "Oat 58"), null); assert.equal(pair("🔑", "💰"), null); assert.equal(pair("", ""), null);
});

test("does not guess", () => {
  const slip = lineSlip(line()), none = rows => assert.equal(findWebTwin(slip, rows), null);
  none([]); none([web({ amount_thb: 2500 })]); none([web({ payer_name: "Someone Else" })]); none([web({ status: "rejected" })]);
  none([web({ payment_ref: "", payment: [] })]); none([web(), { ...web({ proof_id: "webproof_2" }), id: "recWeb00000000002" }]);
  none([web({ created_at: "2026-12-30T14:00:00.000Z" })]);
  assert.equal(findWebTwin(lineSlip(line({}, { paid_at: "2026-12-30T12:25:00.000Z" })), [web()]), null, "transferred after the website slip was sent");
  assert.equal(lineSlip(line({ payment_ref: "pay_9" })), null); assert.equal(lineSlip(line({ session: ["recS"] })), null); assert.equal(lineSlip(web()), null);
});

function world(rows) {
  const writes = [], audits = [];
  const AIRTABLE_HTTP = { async fetch(request) {
    const url = new URL(request.url), [, , table, id] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (request.method === "GET") {
      if (table !== PROOFS) return Response.json({ records: [] });
      if (id) return Response.json(rows.find(row => row.id === id));
      const formula = url.searchParams.get("filterByFormula") || "", one = /\{proof_id\}='([^']+)'/.exec(formula)?.[1];
      return Response.json({ records: rows.filter(row => one ? row.fields.proof_id === one : formula.includes("'web_pay'") ? row.fields.channel === "web_pay" : ["pending"].includes(row.fields.status)) });
    }
    const body = await request.json();
    if (table === PROOFS) { writes.push([id, body.fields]); Object.assign(rows.find(row => row.id === id).fields, body.fields); return Response.json({ id }); }
    audits.push(body.fields || body.records); return Response.json({ id: "recAudit", records: [{ id: "recAudit" }] });
  } };
  const env = { AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP, AIRTABLE_TABLE_PAYMENT_PROOFS: PROOFS, AIRTABLE_TABLE_ACCESS_LOG: "AccessLog", AIRTABLE_TABLE_PAYOUT_EVIDENCE: "Payout Evidence",
    PAYMENTS_WORKER: { async fetch() { throw new Error("money must not move"); } } };
  const call = async (body, role = "owner") => {
    const response = await handlePaymentReviewRequest(new Request("https://mmdbkk.com/v1/admin/payments/review", body ? { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": "key-000001" }, body: JSON.stringify(body) } : undefined), env, { id: "per", role });
    return { status: response.status, body: await response.json() };
  };
  const queue = async () => (await (await handlePaymentReviewRequest(new Request("https://mmdbkk.com/v1/admin/payments/review-queue?limit=100"), env, { id: "per", role: "owner" })).json()).items;
  return { writes, audits, call, queue, rows };
}
const close = { action: "close_web_duplicate", proof_id: "line_aaaaaaaaaaaaaaaaaaaaaaaa", web_proof_id: "webproof_bbbbbbbbbbbbbbbbbbbbbbbb" };

test("the queue points a LINE copy to its website slip and leaves it out of the totals", async () => {
  const items = await world([line(), web()]).queue(), copy = items.find(item => item.channel === "line_ofc"), original = items.find(item => item.channel === "web_pay");
  assert.equal(copy.web_twin.proof_id, close.web_proof_id); assert.equal(copy.can_approve, false); assert.equal(copy.pending_cents, null);
  assert.equal(original.web_twin, undefined); assert.equal(original.pending_cents, 299900);
});

test("closing takes only the LINE copy out of the queue, once", async () => {
  const w = world([line(), web()]), first = await w.call(close);
  assert.equal(first.status, 200, JSON.stringify(first.body)); assert.equal(first.body.money_truth_changed, false);
  assert.deepEqual(w.writes.map(([id, fields]) => [id, fields.status]), [["recLine0000000001", "rejected"]]);
  const note = JSON.parse(w.rows[0].fields.note);
  assert.equal(note.web_slip_duplicate.proof_id, close.web_proof_id); assert.equal(note.evidence_sha256, "a".repeat(64), "evidence kept");
  assert.deepEqual((await w.queue()).map(item => item.channel), ["web_pay"]);
  assert.equal((await w.call(close)).body.already_closed, true); assert.equal(w.writes.length, 1); assert.equal(w.audits.length, 1);
});

test("closing and approving are refused when they should be", async () => {
  let w = world([line(), web({ amount_thb: 2500 })]), r = await w.call(close);
  assert.deepEqual([r.status, r.body.error, w.writes.length], [409, "web_slip_twin_changed", 0]);
  w = world([line(), web()]); r = await w.call(close, "staff"); assert.equal(r.status, 403); assert.equal(w.writes.length, 0);
  r = await w.call({ decision: "approve", proof_id: close.proof_id, admin_reason: "Owner checked the bank" });
  assert.deepEqual([r.status, r.body.error, w.writes.length], [409, "slip_already_on_web_bill", 0]);
});

test("the Telegram alert says it is the website slip and links to it", async () => {
  const messages = [], env = { AUTH_SERVICE_LINE_TO_TELEGRAM: "t", TELEGRAM_OPS_CHAT_ID: "-1", TELEGRAM_WORKER: { async fetch(request) { messages.push(await request.json()); return Response.json({ ok: true }); } } };
  const evidence = twin => ({ proofId: close.proof_id, sourceType: "user", paymentContextText: "", payerName: "Sample Oat",
    analysis: { classification: { image_class: "bank_transfer_slip" }, extraction: { amount_thb: 2999 }, customer: { status: "matched", display_name: "Sample Oat" }, links: { client: "recClient00000001" }, web_slip_twin: twin } });
  await LINE_GROUP_INGRESS_INTERNALS.notifyPaymentProofOps(env, evidence({ proof_id: close.web_proof_id, payment_ref: "pay_1", verified: false }), {});
  assert.match(messages[0].text, /สลิปเดียวกับที่ลูกค้าส่งบนเว็บ/); assert.match(messages[0].text, new RegExp(`proof_id=${close.web_proof_id}`));
  assert.doesNotMatch(messages[0].text, /ยังระบุลูกค้าหรืองานไม่ได้|explicit_session/);
  await LINE_GROUP_INGRESS_INTERNALS.notifyPaymentProofOps(env, evidence(undefined), {});
  assert.match(messages[1].text, /ยังระบุลูกค้าหรืองานไม่ได้/);
  await LINE_GROUP_INGRESS_INTERNALS.notifyPaymentProofOps(env, { ...evidence(undefined), sourceType: "group" }, {});
  assert.match(messages[2].text, /ยังไม่รู้ว่าเงินเข้าหรือจ่ายโมเดล/); assert.match(messages[2].text, /อย่ากดยืนยันเงินเข้า/);
});

test("Telegram distinguishes pending and verified web twins without requesting a second receipt", async () => {
  const messages = [];
  const env = {
    AUTH_SERVICE_LINE_TO_TELEGRAM: "t", TELEGRAM_OPS_CHAT_ID: "-1",
    TELEGRAM_WORKER: { async fetch(request) {
      messages.push((await request.json()).text);
      return Response.json({ ok: true });
    } },
  };
  for (const status of ["pending", "verified"]) {
    const twin = findWebTwin(lineSlip(line()), [web({ status })]);
    await LINE_GROUP_INGRESS_INTERNALS.notifyPaymentProofOps(env, {
      proofId: close.proof_id, sourceType: "user", payerName: "Sample Oat",
      analysis: {
        classification: { image_class: "bank_transfer_slip" },
        extraction: { amount_thb: 2999 }, web_slip_twin: twin,
        customer: { status: "matched", display_name: "Sample Oat" },
        links: { client: "recClient00000001" },
      },
    }, {});
  }
  assert.equal(messages.length, 2);
  for (const text of messages) {
    assert.match(text, /ยอด: 2,999 บาท · อย่านับซ้ำ/);
    assert.ok(text.includes("เลขอ้างอิงบิล: pay_1"));
    assert.match(text, new RegExp("เปิดใบเว็บ: .*proof_id=" + close.web_proof_id));
    assert.match(text, new RegExp("เปิดใบ LINE: .*proof_id=" + close.proof_id));
    assert.doesNotMatch(text, /evidence_sha256|r2_key/);
  }
  assert.match(messages[0], /รอยืนยันเงินเข้า[\s\S]*ยืนยันเงินเข้าที่ใบเว็บใบเดียว/);
  assert.match(messages[1], /ยืนยันเงินเข้าแล้ว[\s\S]*ขั้นต่อไป: ปิดใบ LINE นี้ว่าซ้ำ/);
  assert.doesNotMatch(messages[1], /ยืนยันเงินเข้าที่ใบเว็บใบเดียว/);
});
