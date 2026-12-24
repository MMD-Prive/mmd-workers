import { paymentProofIdentity } from "../../shared/payment-proof-precheck.mjs";

// A credit reported by the bank, matched to one slip and one bill. Both sources must
// name the same transaction and amount. Anything less waits for the owner.
// OFF unless BANK_CREDIT_AUTO_RECEIPT_ENABLED is "true". No route or bank feed calls this yet.
const text = value => String(value ?? "").trim();
const links = value => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const fail = (code, status = 409) => { throw Object.assign(new Error(code), { status }); };
const quote = value => "'" + text(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
const cents = value => Math.round(Number(value) * 100);
const PREFIX = "bank-credit/v1/";

export function bankCreditEnabled(env = {}) { return text(env.BANK_CREDIT_AUTO_RECEIPT_ENABLED).toLowerCase() === "true"; }

function readCredit(event = {}) {
  const credit = { transaction_ref: text(event.transaction_ref), amount_thb: Number(event.amount_thb), paid_at: text(event.paid_at), source: text(event.source) };
  if (event.verified !== true || event.recipient_verified !== true || !/^[A-Za-z0-9][A-Za-z0-9._/-]{5,179}$/.test(credit.transaction_ref) ||
      !(cents(credit.amount_thb) > 0) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(credit.paid_at) || !Number.isFinite(Date.parse(credit.paid_at)) || !/^[a-z0-9_-]{2,60}$/.test(credit.source))
    fail("bank_credit_unverified", 400);
  return credit;
}
const differences = (credit, slip) => [
  ...(slip.amount !== null && cents(slip.amount) !== cents(credit.amount_thb) ? [{ field: "amount_thb", bank: credit.amount_thb, slip: slip.amount }] : []),
  ...(slip.at !== null && Math.abs(slip.at - Date.parse(credit.paid_at)) > 600000 ? [{ field: "paid_at", bank: credit.paid_at, slip: new Date(slip.at).toISOString() }] : []),
];

export async function matchBankCredit(event, env, deps) {
  if (!bankCreditEnabled(env)) return { ok: true, status: "disabled", money_truth_changed: false };
  const credit = readCredit(event), key = PREFIX + await deps.digest("bank:" + credit.transaction_ref);
  const answer = (status, extra = {}) => ({ ok: true, status, transaction_ref: credit.transaction_ref, money_truth_changed: false, ...extra });
  // The bank's own record is kept before any matching, and never replaced by a different one.
  if (!env.LINE_SLIP_EVIDENCE?.put) fail("bank_credit_store_unavailable", 503);
  const saved = await env.LINE_SLIP_EVIDENCE.put(key, JSON.stringify({ ...credit, received_at: new Date().toISOString() }), { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
  if (!saved?.etag) {
    const old = await (await env.LINE_SLIP_EVIDENCE.get(key)).json();
    if (["transaction_ref", "amount_thb", "paid_at"].some(name => old[name] !== credit[name])) return answer("needs_review", { reason: "bank_records_disagree" });
  }
  const named = await deps.proofs(`FIND(${quote(credit.transaction_ref)},{note})`);
  const found = named.filter(row => paymentProofIdentity(row).bankRef === credit.transaction_ref).map(proof => ({ proof, slip: paymentProofIdentity(proof) }));
  // A slip sent on the payment page is not read when it arrives. Read the original picture now.
  for (const proof of await deps.proofs(`AND({channel}='web_pay',{amount_thb}=${Number(credit.amount_thb)})`)) {
    if (found.some(x => x.proof.id === proof.id)) continue;
    const read = await deps.read(proof).catch(() => null);
    if (text(read?.payment_ref) === credit.transaction_ref)
      found.push({ proof, slip: { amount: read.amount_thb > 0 ? Number(read.amount_thb) : null, at: Number.isFinite(Date.parse(read.paid_at)) ? Date.parse(read.paid_at) : null } });
  }
  // A copy of the same picture sent on another channel has no bank number of its own.
  for (const hash of new Set(found.map(({ proof }) => paymentProofIdentity(proof).hash).filter(Boolean)))
    for (const proof of await deps.proofs(`FIND(${quote(hash)},{note})`))
      if (!found.some(x => x.proof.id === proof.id) && paymentProofIdentity(proof).hash === hash) found.push({ proof, slip: found[0].slip });
  if (!found.length) return answer("waiting_for_slip");
  const done = found.find(({ proof }) => ["verified", "approved", "official_verified"].includes(text(proof.fields.status).toLowerCase()));
  if (done) return answer("already_received", { proof_id: done.proof.fields.proof_id, differences: differences(credit, done.slip) });
  // The same transfer sent on two channels: the copy that already names its bill is the one to receive.
  const billed = found.filter(({ proof }) => links(proof.fields.payment).length === 1);
  const chosen = found.length === 1 ? found[0] : billed.length === 1 ? billed[0] : null;
  if (!chosen) return answer("needs_review", { reason: "more_than_one_slip" });
  const { proof, slip } = chosen, id = proof.fields.proof_id, differs = differences(credit, slip);
  if (differs.length || slip.amount === null) return answer("needs_review", { proof_id: id, reason: "slip_and_bank_differ", differences: differs });
  let selection = null;
  if (!links(proof.fields.payment).length && !links(proof.fields["MMD — LIFF Renewal Sessions"]).length) {
    const client = links(proof.fields.Client);
    const bills = client.length === 1 ? await deps.openBills(credit.amount_thb, client[0]) : [];
    if (bills.length !== 1) return answer("needs_review", { proof_id: id, reason: bills.length ? "more_than_one_bill" : "no_matching_bill" });
    selection = { session_id: text(bills[0].fields.session_id), payment_stage: text(bills[0].fields.payment_stage) };
  }
  try {
    const receipt = await deps.receive({ proof_id: id, selection }, credit);
    return answer("received", { proof_id: id, evidence: ["slip", credit.source], payment_ref: receipt.payment_ref, money_truth_changed: receipt.money_truth_changed === true });
  } catch (error) {
    return answer("needs_review", { proof_id: id, reason: text(error?.message) });
  }
}
