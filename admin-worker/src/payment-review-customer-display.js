import { exactRows } from "./payment-review-display-context.js";

const unique = values => [...new Set(values.filter(Boolean))];
const links = (fields, ...keys) => unique(keys.flatMap(key => Array.isArray(fields[key]) ? fields[key] : []));
const line = value => /^U[A-Za-z0-9_-]{20,80}$/.test(value || "") ? value : "";
const label = value => typeof value === "string" ? value.trim().slice(0, 180) : "";

export function paymentCustomerEvidence(item, proof, payment = {}, login = null) {
  const linkedManual = Boolean(item.client_record_id && (item.recorded_purpose || /^OWNER-LINE-\d{8}-[A-F0-9]{12}$/.test(item.proof_id)));
  if (!linkedManual && !["line_ofc", "web_pay"].includes(item.channel)) return null;
  let note;
  try { note = JSON.parse(proof.note || "{}"); } catch { note = {}; }
  const fromLine = item.channel === "line_ofc" && note?.schema === "line_ofc_payment_proof_v1"
    ? line(note.pending_identity?.line_user_id) : "";
  return {
    clients: unique([...links(proof, "Client", "client"), ...links(payment, "Client", "client"), item.client_record_id]),
    members: unique([...links(proof, "Member", "member"), ...links(payment, "Member", "member")]),
    line: fromLine && login && fromLine !== login.line ? "" : fromLine || login?.line || "",
    // A first sign-up has no customer row until it is approved.
    login: Boolean(login),
    signup: Boolean(login && item.receipt_purpose === "signup"),
    signupName: login?.name || "",
    unavailable: item.context_issues?.includes("review_context_unavailable"),
    conflict: Boolean(fromLine && login && fromLine !== login.line) || item.context_issues?.some(issue => [
      "canonical_payment_ambiguous", "canonical_client_link_ambiguous", "payment_context_mismatch",
    ].includes(issue)),
  };
}

function display(item, state, name = null, status = null) {
  return { ...item, customer_display_state: state, verified_customer_display: name, verified_membership_status: status };
}

export async function enrichPaymentCustomerDisplay(items, evidence, { list, clientsTable, membersTable, indexTable }) {
  const matches = items.map(item => evidence.get(item.proof_record_id));
  const supported = matches.filter(Boolean);
  if (!supported.length) return items;
  try {
    const [linkedClients, linkedMembers] = await Promise.all([
      exactRows(list, clientsTable, "RECORD_ID()", supported.flatMap(x => x.clients)),
      exactRows(list, membersTable, "RECORD_ID()", supported.flatMap(x => x.members)),
    ]);
    const senderIds = unique([
      ...supported.map(x => x.line),
      ...linkedClients.map(x => line(x.fields?.line_user_id)),
      ...linkedMembers.map(x => line(x.fields?.line_id)),
    ]);
    const [clients, members, aliases] = await Promise.all([
      exactRows(list, clientsTable, "line_user_id", senderIds),
      exactRows(list, membersTable, "line_id", senderIds),
      exactRows(list, indexTable, "line_user_id", senderIds),
    ]);
    return items.map((item, index) => {
      const evidence = matches[index];
      if (!evidence) return item;
      if (evidence.unavailable) return display(item, "unavailable");
      const { clients: clientIds, members: memberIds } = evidence;
      if (evidence.conflict || clientIds.length > 1 || memberIds.length > 1) return display(item, "conflict");
      const linkedClient = linkedClients.find(row => row.id === clientIds[0]);
      const linkedMember = linkedMembers.find(row => row.id === memberIds[0]);
      if ((clientIds.length && !linkedClient) || (memberIds.length && !linkedMember)) return display(item, "missing");
      const lineIds = unique([evidence.line, line(linkedClient?.fields?.line_user_id), line(linkedMember?.fields?.line_id)]);
      if (lineIds.length > 1) return display(item, "conflict");
      const [sender] = lineIds;
      const lineClients = sender ? clients.filter(row => row.fields?.line_user_id === sender) : [];
      const lineMembers = sender ? members.filter(row => row.fields?.line_id === sender) : [];
      const resolvedClients = unique([...clientIds, ...lineClients.map(row => row.id)]);
      const resolvedMembers = unique([...memberIds, ...lineMembers.map(row => row.id)]);
      if (resolvedClients.length > 1 || resolvedMembers.length > 1) return display(item, "conflict");
      const client = linkedClient || lineClients[0];
      if (!client && evidence.signup && sender && !resolvedMembers.length) return display(item, "new_signup", label(evidence.signupName) || "สมัครใหม่ · ยืนยันบัญชี LINE แล้ว");
      if (!client) return display(item, "missing");

      const preferred = unique(aliases.filter(({ fields: f }) =>
        sender && f?.line_user_id === sender
        && label(f.identity_key).startsWith("line_ofc_per_rename:")
        && ["line_ofc_staging", "line ofc staging"].includes(label(f.source_type).toLowerCase())
        && label(f.resolution_status).toLowerCase() === "linked"
        && ["canonical_ready", "canonical ready"].includes(label(f.session_lookup_status).toLowerCase())
        && links(f, "linked_client").length === 1
        && links(f, "linked_client")[0] === client.id
      ).map(row => label(row.fields.preferred_name)));
      if (preferred.length > 1) return display(item, "conflict");
      const fields = client.fields || {};
      const name = preferred[0] || label(fields.mmd_client_name || fields["Client Name"] || fields.line_display_name);
      const member = line(client.fields?.line_user_id) === sender && sender ? linkedMember || lineMembers[0] : null;
      // The bill was opened from this customer's own LINE login, so a missing nickname is not a missing customer.
      if (evidence.login && !name) {
        const known = linkedMember || lineMembers[0];
        return display(item, "matched", label(known?.fields?.["Full Name"]) || "ลูกค้า LINE ที่ยืนยันแล้ว",
          label(known?.fields?.["Membership Status"]) || null);
      }
      const status = label(member?.fields?.["Membership Status"] || member?.fields?.membership_status);
      return display(item, "matched", name || null, status || null);
    });
  } catch {
    return items.map((item, index) => matches[index] ? display(item, "unavailable") : item);
  }
}
