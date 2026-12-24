import { exactRows } from "./payment-review-display-context.js";

// A sign-up or renewal opened from LINE login. The slip points to that LIFF record,
// and the record names the verified LINE account and the one bill it opened.
const text = value => String(value ?? "").trim();
const links = value => Array.isArray(value) ? [...new Set(value.map(text).filter(Boolean))] : [];
const field = "MMD — LIFF Renewal Sessions";

export async function liffMembershipBills(proofs, { list, paymentsTable, liffTable }) {
  const linked = proofs.map(proof => [proof, links(proof.fields?.[field])]).filter(([, ids]) => ids.length === 1);
  const found = new Map();
  if (!linked.length || !liffTable) return found;
  const records = await exactRows(list, liffTable, "RECORD_ID()", linked.map(([, ids]) => ids[0]));
  const session = record => text(record?.fields?.payment_intent_session_id);
  const bills = await exactRows(list, paymentsTable, "session_id", records.map(session));
  for (const [proof, [id]] of linked) {
    const record = records.find(row => row.id === id), sid = session(record);
    const line = text(record?.fields?.line_user_id);
    if (!sid || !/^U[A-Za-z0-9_-]{20,80}$/.test(line)) continue;
    const own = bills.filter(row => text(row.fields?.session_id) === sid);
    if (own.length !== 1 || text(own[0].fields?.payment_stage || own[0].fields?.payment_type).toLowerCase() !== "membership") continue;
    found.set(proof.id, { bill: own[0], line, name: text(record.fields?.line_display_name) });
  }
  return found;
}

// Only LINE intake keeps the bank's number in payment_ref until a bill is known.
export function awaitsBill(fields = {}) {
  let note;
  try { note = JSON.parse(fields.note || "{}"); } catch { return false; }
  return fields.channel === "line_ofc" && note?.schema === "line_payment_evidence_v4" && note.evidence_only === true &&
    note.canonical_payment?.status === "unresolved" && !links(fields.payment || fields.Payment).length;
}
