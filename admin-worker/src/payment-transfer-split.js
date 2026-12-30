import { bindingNote } from "./payment-proof-session-binding.js";

export function evidenceNote(value) {
  const parsed = bindingNote(value);
  if (Object.keys(parsed).length) return parsed;
  // Web intake writes a bounded semicolon metadata envelope, LINE writes JSON.
  // Only consume the known envelope; never treat free-form customer text as keys.
  const raw = text(value);
  if (!/^schema=mmd_(?:web|shop)_payment_proof_v1(?:;|$)/.test(raw)) return {};
  const note = {};
  for (const part of raw.split(";")) {
    const match = /^\s*(schema|r2_key|evidence_sha256|payment_lane|telegram_delivered|customer_selected_method)\s*=\s*([^;]+?)\s*$/.exec(part);
    if (!match || Object.hasOwn(note, match[1])) continue;
    note[match[1]] = match[2];
  }
  return note;
}

// One transfer that paid for two things, such as 4,199 = 1,199 membership + 3,000 deposit.
// The slip is divided into one evidence row per part, adding up to the transfer exactly.
// Each part then goes through the normal queue and owner receipt. Nothing is received here.
const text = value => String(value ?? "").trim();
const links = value => Array.isArray(value) ? [...new Set(value.map(text).filter(Boolean))] : [];
const fail = (code, status = 409) => { throw Object.assign(new Error(code), { status }); };
const cents = value => { const n = Math.round(Number(value) * 100); return Number.isSafeInteger(n) && n > 0 && Math.abs(Number(value) * 100 - n) < 1e-6 ? n : 0; };
const quote = value => "'" + text(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
const LIFF = "MMD — LIFF Renewal Sessions";
const hex = async value => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), b => b.toString(16).padStart(2, "0")).join("");

// The one unpaid membership bill this same LINE account opened for this amount.
async function membershipLogin(amount, fields, note, deps) {
  const own = links(fields[LIFF]);
  if (own.length > 1) fail("transfer_split_membership_ambiguous");
  if (own.length) return { login: own[0] };
  const client = links(fields.Client || fields.client);
  const lines = client.length === 1 ? (await deps.list(deps.clientsTable, { filterByFormula: `RECORD_ID()=${quote(client[0])}`, maxRecords: 1 })).map(row => text(row.fields?.line_user_id)).filter(Boolean) : [];
  const bills = (await deps.list(deps.paymentsTable, { filterByFormula: `AND({payment_stage}='membership',{Amount}=${amount / 100})`, maxRecords: 100, requireComplete: true,
    sort: [{ field: "Created At", direction: "desc" }] })).filter(row => ["pending", ""].includes(text(row.fields?.["Payment Status"]).toLowerCase()) && text(row.fields?.session_id));
  if (!bills.length) fail("transfer_split_membership_bill_not_found");
  const rows = await deps.list(deps.liffTable, { filterByFormula: `OR(${bills.map(row => `{payment_intent_session_id}=${quote(row.fields.session_id)}`).join(",")})`, maxRecords: 100, requireComplete: true });
  const matches = [];
  for (const row of rows) {
    const line = text(row.fields?.line_user_id);
    if (line && (lines.includes(line) || (note.source_user_hash && note.source_user_hash === await hex(line)))) matches.push(row);
  }
  if (matches.length !== 1) fail(matches.length ? "transfer_split_membership_ambiguous" : "transfer_split_membership_bill_not_found");
  const [record] = matches;
  const login = record.id;
  if (!links(fields.payment || fields.Payment).length) return { login };
  const sid = text(record.fields?.payment_intent_session_id);
  if (!sid) fail("transfer_split_membership_bill_not_found");
  // Read the entire session, including bills of other amounts, before assigning a web child.
  const exact = await deps.list(deps.paymentsTable, { filterByFormula: `{session_id}=${quote(sid)}`, requireComplete: true, maxRecords: 2 });
  if (exact.length !== 1) fail(exact.length ? "transfer_split_membership_ambiguous" : "transfer_split_membership_bill_not_found");
  const [bill] = exact, b = bill.fields || {};
  const ref = text(b["Payment Reference"] || b.payment_ref);
  if (!bill.id || !ref || !bills.some(row => row.id === bill.id) || text(b.session_id) !== sid ||
      text(b.payment_stage).toLowerCase() !== "membership" || cents(b.Amount) !== amount ||
      !["pending", ""].includes(text(b["Payment Status"]).toLowerCase()) ||
      links(fields.payment || fields.Payment).includes(bill.id) || ref === text(fields.payment_ref))
    fail("transfer_split_membership_bill_not_found");
  return { login, payment: [bill.id], payment_ref: ref };
}

export async function splitTransfer(body, actor, deps) {
  if (!actor?.id || !["owner", "admin"].includes(actor.role)) fail("transfer_split_forbidden", 403);
  const proofId = text(body.proof_id), key = text(body.idempotency_key), reason = text(body.admin_reason);
  const total = cents(body.transfer_total_thb), membership = cents(body.membership_thb), job = cents(body.job_thb);
  if (!/^[A-Za-z0-9_-]{1,110}$/.test(proofId) || !/^[A-Za-z0-9_-]{8,180}$/.test(key) || body.evidence_checked !== true || reason.length < 10 || reason.length > 600)
    fail("transfer_split_confirmation_required", 400);
  if (!membership || !job || membership + job !== total) fail("transfer_split_total_mismatch", 400);
  const proof = await deps.loadProof(proofId);
  if (!proof) fail("payment_proof_not_found", 404);
  const f = proof.fields, note = evidenceNote(f.note), group = await hex("split:" + proofId);
  const reply = replay => ({ ok: true, action: "split_transfer", proof_id: proofId, part_proof_ids: [proofId, proofId + "_part2"],
    transfer_total_thb: total / 100, idempotent: replay, money_truth_changed: false, approval_performed: false });
  if (note.transfer_split) {
    if (note.transfer_split.key === key && note.transfer_split.total_thb === total / 100) return reply(true);
    fail("transfer_already_split");
  }
  if (!deps.reviewable(proof)) fail("payment_proof_not_reviewable");
  if (note.session_binding) fail("proof_binding_already_bound");
  if ((await deps.receiptStarted(proofId)) !== false) fail("owner_receipt_reconcile");
  // A slip sent on a bill's own page is recorded with that bill's amount and keeps it.
  // A slip sent in LINE is recorded with the amount read from the picture.
  const billed = links(f.payment || f.Payment).length > 0, first = !billed || links(f[LIFF]).length ? "membership" : "job";
  const amounts = { membership, job };
  if (cents(f.amount_thb) !== (billed ? amounts[first] : total)) fail("transfer_split_evidence_amount_mismatch");
  const { login, ...membershipBill } = await membershipLogin(membership, f, note, deps);
  const at = new Date().toISOString(), other = first === "membership" ? "job" : "membership";
  const base = Object.keys(note).length ? note : { original_note: f.note };
  const partNote = (part, purpose) => {
    const { payment_intelligence, job_correlation, review_summary, ...rest } = base;
    const { renewal, member, ...others } = rest.links || {};
    return JSON.stringify({ ...rest, ...(rest.links ? { links: purpose === "membership" ? rest.links : others } : {}),
      ...(rest.line_receipt_purpose ? { line_receipt_purpose: "" } : {}),
      transfer_split: { schema: "payment_transfer_split_v1", group, key, part, total_thb: total / 100, amount_thb: amounts[purpose] / 100, purpose, actor: actor.id, at } });
  };
  const evidence = note.schema === "line_payment_evidence_v4" ? { payment_ref: text(f.payment_ref) } : {};
  await deps.audit({ key, proof_id: proofId, total_thb: total / 100, membership_thb: membership / 100, job_thb: job / 100, reason, at });
  // The second part is written first: an interrupted split is repeated, never lost.
  const childId = proofId + "_part2", made = await deps.list(deps.proofsTable, { filterByFormula: `{proof_id}=${quote(childId)}`, maxRecords: 2 });
  if (made.some(row => bindingNote(row.fields?.note).transfer_split?.key !== key) || made.length > 1) fail("transfer_split_conflict");
  if (!made.length) await deps.create({ proof_id: childId, channel: f.channel, status: "pending", amount_thb: amounts[other] / 100,
    ...(f.paid_at ? { paid_at: f.paid_at } : {}), ...(f.payer_name ? { payer_name: f.payer_name } : {}), ...evidence,
    ...(links(f.Client).length ? { Client: links(f.Client) } : {}), ...(other === "membership" ? { [LIFF]: [login], ...membershipBill } : {}), note: partNote(2, other) });
  await deps.patch(proof.id, { amount_thb: amounts[first] / 100, note: partNote(1, first), ...(first === "membership" ? { [LIFF]: [login] } : {}) });
  return reply(false);
}
