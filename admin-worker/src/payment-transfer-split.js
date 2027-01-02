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
  if (own.length) fail("transfer_split_membership_ambiguous");
  const client = links(fields.Client || fields.client);
  const lines = client.length === 1 ? (await deps.list(deps.clientsTable, { filterByFormula: `RECORD_ID()=${quote(client[0])}`, maxRecords: 1 })).map(row => text(row.fields?.line_user_id)).filter(Boolean) : [];
  const bills = (await deps.list(deps.paymentsTable, { filterByFormula: `AND({payment_stage}='membership',{Amount}=${amount / 100})`, maxRecords: 100, requireComplete: true,
    sort: [{ field: "Created At", direction: "desc" }] })).filter(row => ["pending", ""].includes(text(row.fields?.["Payment Status"]).toLowerCase()) && text(row.fields?.session_id));
  if (!bills.length) fail("transfer_split_membership_bill_not_found");
  const rows = await deps.list(deps.liffTable, { filterByFormula: `OR(${bills.map(row => `{payment_intent_session_id}=${quote(row.fields.session_id)}`).join(",")})`, maxRecords: 100, requireComplete: true });
  const matches = [];
  for (const row of rows) {
    const line = text(row.fields?.line_user_id);
    if (line && lines.includes(line) && (!note.source_user_hash || note.source_user_hash === await hex(line))) matches.push(row);
  }
  if (matches.length !== 1) fail(matches.length ? "transfer_split_membership_ambiguous" : "transfer_split_membership_bill_not_found");
  const [record] = matches;
  const login = record.id;
  const sid = text(record.fields?.payment_intent_session_id);
  if (!sid) fail("transfer_split_membership_bill_not_found");
  // Read the entire session, including bills of other amounts, before assigning a web child.
  const exact = await deps.list(deps.paymentsTable, { filterByFormula: `{session_id}=${quote(sid)}`, requireComplete: true, maxRecords: 2 });
  if (exact.length !== 1) fail(exact.length ? "transfer_split_membership_ambiguous" : "transfer_split_membership_bill_not_found");
  const [bill] = exact, b = bill.fields || {};
  const ref = text(b["Payment Reference"] || b.payment_ref);
  if (!bill.id || !ref || (links(b.Client || b.client).length && (links(b.Client || b.client).length !== 1 || links(b.Client || b.client)[0] !== client[0])) || !bills.some(row => row.id === bill.id) || text(b.session_id) !== sid ||
      text(b.payment_stage).toLowerCase() !== "membership" || cents(b.Amount) !== amount ||
      !["pending", ""].includes(text(b["Payment Status"]).toLowerCase()) ||
      links(fields.payment || fields.Payment).includes(bill.id) || ref === text(fields.payment_ref))
    fail("transfer_split_membership_bill_not_found");
  const member = links(b.Member || b.member);
  const rf = record.fields;
  if (member.length !== 1 || !login || cents(rf.renewal_amount_thb) !== amount ||
      !text(rf.requested_package) || text(rf.requested_package).toLowerCase() !== text(b["Package Code"] || b.package_code).toLowerCase() ||
      ["cancelled","canceled","blocked","revoked","failed","rejected","suspended"].includes(text(rf.renewal_flow_status).toLowerCase()))
    fail("transfer_split_membership_context_required");
  const people = await deps.list(deps.membersTable, {filterByFormula: "{line_id}=" + quote(lines[0]), maxRecords: 2, requireComplete:true});
  const person = people[0]?.fields || {};
  const email = text(b.member_email || b["Member Email"]).toLowerCase();
  if (people.length !== 1 || people[0].id !== member[0] || text(person.line_id) !== lines[0] ||
      (email && email !== text(person["Contact Email"] || person.email || person.member_email).toLowerCase()) ||
      (links(person.Clients).length && (links(person.Clients).length !== 1 || links(person.Clients)[0] !== client[0])))
    fail("transfer_split_membership_context_required");
  const intent = text(rf.liff_intent).toLowerCase();
  if (!["signup","renew","renewal"].includes(intent)) fail("transfer_split_membership_context_required");
  return { login, intent: intent === "signup" ? intent : "renewal", payment: [bill.id], payment_ref: ref, member };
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
  const childId = proofId + "_part2";
  if (note.transfer_split) {
    if (note.transfer_split.key !== key || note.transfer_split.part !== 1 ||
        cents(note.transfer_split.total_thb) !== total || cents(f.amount_thb) !== job)
      fail("transfer_already_split");
    if (!await splitPair(proof, await deps.loadProof(childId))) fail("transfer_split_reconcile");
    return reply(true);
  }
  // Only the reviewed web job + pending LIFF bill case. Never guess the direction.
  if (!eligibleWebJob(proof) || !deps.reviewable(proof)) fail("payment_proof_not_reviewable");
  if (cents(f.amount_thb) !== job || (note.extraction?.amount_thb != null && cents(note.extraction.amount_thb) !== total))
    fail("transfer_split_evidence_amount_mismatch");
  const jobBill = await deps.payment(links(f.payment || f.Payment)[0]);
  const b = jobBill?.fields || {};
  if (jobBill?.id !== links(f.payment || f.Payment)[0] || !["deposit","final","full"].includes(text(b.payment_stage)) ||
      text(b["Payment Reference"] || b.payment_ref) !== text(f.payment_ref) ||
      !["pending",""].includes(text(b["Payment Status"]).toLowerCase()) || cents(b.Amount) !== job ||
      (links(b.Client || b.client).length && (links(b.Client || b.client).length !== 1 ||
        links(b.Client || b.client)[0] !== links(f.Client || f.client)[0]))) fail("transfer_split_job_bill_mismatch");
  const { login, intent, ...membershipBill } = await membershipLogin(membership, f, note, deps);
  if (await deps.loadProof(childId)) fail("transfer_split_conflict");
  await deps.verifyEvidence(proof, note);
  const at = new Date().toISOString();
  const partNote = (part, purpose, amount) => JSON.stringify({
    ...note, transfer_split: { schema: "payment_transfer_split_v1", group, key, part, intent, total_thb: total / 100,
      amount_thb: amount / 100, purpose, actor: actor.id, at }
  });
  // Share the existing owner receipt mutex. A lost write acknowledgement
  // requires reconciliation. Never create another child or release an uncertain lock.
  const release = await deps.reserve(proofId, group);
  const fresh = await deps.loadProof(proofId);
  const snapshot = r => JSON.stringify([r?.id, r?.fields?.note, r?.fields?.payment_ref, r?.fields?.amount_thb,
    r?.fields?.status, r?.fields?.paid_at, r?.fields?.payment || r?.fields?.Payment, r?.fields?.Client || r?.fields?.client]);
  if (snapshot(fresh) !== snapshot(proof) || await deps.loadProof(childId)) {
    await release();
    fail("transfer_split_reconcile");
  }
  await deps.audit({ key, proof_id: proofId, total_thb: total / 100, membership_thb: membership / 100, job_thb: job / 100, reason, at });
  await deps.create({ proof_id: childId, channel: f.channel, status: "pending", amount_thb: membership / 100,
    paid_at: f.paid_at, ...(f.payer_name ? { payer_name: f.payer_name } : {}), Client: links(f.Client || f.client),
    [LIFF]: [login], ...membershipBill, note: partNote(2, "membership", membership) });
  await deps.patch(proof.id, { note: partNote(1, "job", job) });
  if (!await splitPair(await deps.loadProof(proofId), await deps.loadProof(childId))) fail("transfer_split_reconcile");
  await release();
  return reply(false);
}

export function eligibleWebJob(row) {
  const f = row?.fields || {}, n = evidenceNote(f.note);
  return f.channel === "web_pay" && n.schema === "mmd_web_payment_proof_v1" && !!n.r2_key && /^[a-f0-9]{64}$/i.test(n.evidence_sha256) &&
    !n.transfer_split && !n.session_binding && !links(f[LIFF]).length && !!text(f.payment_ref) &&
    links(f.payment || f.Payment).length === 1 && links(f.Client || f.client).length === 1 &&
    !!cents(f.amount_thb) && Number.isFinite(Date.parse(f.paid_at)) && !text(f.proof_id).endsWith("_part2");
}

export async function splitPair(one, two) {
  if (!one?.id || !two?.id || one.id === two.id) return false;
  let a = one.fields, b = two.fields;
  if (evidenceNote(a.note).transfer_split?.part === 2) [a,b] = [b,a];
  const x = evidenceNote(a.note), y = evidenceNote(b.note), p = x.transfer_split, q = y.transfer_split;
  const single = value => links(value).length === 1 ? links(value)[0] : "";
  return !!(p && q && p.schema === "payment_transfer_split_v1" && q.schema === p.schema &&
    p.part === 1 && q.part === 2 && p.purpose === "job" && q.purpose === "membership" &&
    p.intent === q.intent && ["signup","renewal"].includes(p.intent) && p.key && p.key === q.key && p.group === q.group && p.group === await hex("split:" + a.proof_id) &&
    b.proof_id === a.proof_id + "_part2" && x.schema === "mmd_web_payment_proof_v1" && x.schema === y.schema &&
    x.r2_key && x.r2_key === y.r2_key && /^[a-f0-9]{64}$/i.test(x.evidence_sha256) && x.evidence_sha256 === y.evidence_sha256 &&
    a.payment_ref && b.payment_ref && a.payment_ref !== b.payment_ref &&
    single(a.payment || a.Payment) && single(b.payment) && single(a.payment || a.Payment) !== single(b.payment) &&
    single(a.Client || a.client) && single(a.Client || a.client) === single(b.Client) && single(b.member) && single(b[LIFF]) && !links(a[LIFF]).length &&
    cents(a.amount_thb) && cents(b.amount_thb) && cents(p.amount_thb) === cents(a.amount_thb) &&
    cents(q.amount_thb) === cents(b.amount_thb) && cents(p.total_thb) === cents(q.total_thb) &&
    cents(p.total_thb) === cents(a.amount_thb) + cents(b.amount_thb));
}
