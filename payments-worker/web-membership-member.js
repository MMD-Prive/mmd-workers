// First-time customer who paid for a membership on the website, without LINE.
// Only a signup bill written by this Worker's own gate may create a member, and only after the
// owner approved the slip. The row created here grants nothing: rights still come from the
// entitlement written once the money is recorded.
import { webMembershipContactFromNote, webMembershipOrder } from "../shared/web-membership-order.mjs";
import { KNOWN_CUSTOMER_ERROR, lineBindingEnabled } from "./membership-line-binding.js";
import { airtableRows, airtableUpsert, clean, code, ids, tables } from "./lib/membership-airtable.js";
import { formulaValue, httpError } from "./lib/payment-primitives.js";

export const WEB_SIGNUP_CONTEXT = "web_signup_new_member";
const PROTECTED = /(?:^|\s)S?VIP(?=\s|$)|black\s*card/i;

export async function createWebMember(env, { proof, paymentRef, packageCode, amountThb, knownCustomerChecked }) {
  if (!lineBindingEnabled(env)) throw httpError(409, "canonical_member_not_found");
  if (!Number.isFinite(Date.parse(clean(proof.fields?.paid_at)))) throw httpError(409, "payment_proof_datetime_missing");
  const table = tables(env);
  const payments = await airtableRows(env, table.payments, `{Payment Reference}='${formulaValue(paymentRef)}'`);
  if (payments.length !== 1) throw httpError(409, payments.length ? "web_signup_payment_ambiguous" : "web_signup_payment_not_found");
  const pf = payments[0].fields || {}, session = clean(pf.session_id), order = webMembershipOrder(session);
  const contact = webMembershipContactFromNote(session, pf.Notes);
  if (order?.audience !== "signup" || order.package_code !== packageCode || !contact || code(pf.payment_stage) !== "membership"
    || code(pf["Package Code"]) !== packageCode || Number(pf.Amount) !== amountThb) throw httpError(409, "web_signup_payment_context_mismatch");

  const { email, phones, name } = contact, marker = `web_membership:${session}`;
  const anyOf = (mail, phone) => `OR(${[`LOWER({${mail}})='${formulaValue(email)}'`, ...phones.map(p => `{${phone}}='${formulaValue(p)}'`)].join(",")})`;
  const [members, clients, renames, notes] = await Promise.all([
    airtableRows(env, table.members, anyOf("Contact Email", "Phone Number")),
    airtableRows(env, table.clients, anyOf("Contact Email", "Phone Number")),
    airtableRows(env, table.renames, anyOf("Email", "Phone")),
    airtableRows(env, table.contacts, anyOf("email_candidate", "phone_candidate")),
  ]);
  const memberId = await webMemberId(email);
  const own = members.find(row => clean(row.fields?.member_id) === memberId);
  // A retry after a lost answer lands on the rows the first try made.
  if (own && members.length === 1) return { member_record_id: own.id, member_id: memberId, email, created: false };
  if (members.length) throw httpError(409, "web_signup_member_exists_review_required");

  const earlier = clients.filter(row => clean(row.fields?.source) !== marker);
  if ([...renames.map(row => row.fields?.["Current LINE Rename"]), ...notes.map(row => row.fields?.line_renamed_name)].some(v => PROTECTED.test(clean(v)))) {
    throw httpError(409, "protected_membership_manual_review_required");
  }
  if (earlier.length > 1 || earlier.some(row => ids(row.fields?.["Assigned Member Host"]).length)) throw httpError(409, "web_signup_client_review_required");
  // An earlier customer may have a client or a LINE note but no member. A person has to say so.
  if ((earlier.length || renames.length || notes.length) && knownCustomerChecked !== true) throw httpError(409, KNOWN_CUSTOMER_ERROR);

  const client = earlier[0] || await airtableUpsert(env, table.clients, "source", {
    source: marker, "Client Name": name, nickname: name, "Contact Email": email, ...(phones[0] ? { "Phone Number": phones[0] } : {}),
  });
  const member = await airtableUpsert(env, table.members, "member_id", {
    member_id: memberId, "Full Name": name, "Contact Email": email, ...(phones[0] ? { "Phone Number": phones[0] } : {}),
    "Date Joined": new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), Clients: [client.id],
  });
  if (clean(member.fields?.member_id) !== memberId) throw httpError(409, "web_signup_member_create_unconfirmed");
  return { member_record_id: member.id, member_id: memberId, email, created: true };
}

export async function webMemberId(email) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`web:${email}`));
  return `mmd_web_${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16)}`;
}
