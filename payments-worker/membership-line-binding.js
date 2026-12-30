// Membership approval for a LINE-verified customer who has no email, or no
// Members row yet. Off unless MEMBERSHIP_LINE_BINDING_ENABLED="true".
//
// The LIFF session that created the payment is the identity evidence. Every
// value sent by the caller is re-read from Airtable before anything is written.
// A Members row created here grants nothing: access still comes only from the
// entitlement written after the money is recorded.
import { isProtectedPrivateMembership } from "../shared/membership-promotion-policy.mjs";
import { isPublicRenewalPrice, publicRenewalPackage } from "../shared/public-renewal.mjs";
import { liffPaidPackage } from "../shared/liff-signup-package.mjs";
import { acceptedPrices } from "../shared/membership-promotions.mjs";
import { paymentPrices, paymentRenewalApproval } from "./membership-promotions-read.js";
import { ownerRenewalApprovalId } from "../shared/owner-renewal-approval.mjs";
import { formulaValue, httpError } from "./lib/payment-primitives.js";

export const LINE_BINDING_CONTEXT = "liff_line_member_binding";
export const KNOWN_CUSTOMER_ERROR = "line_binding_known_customer_review_required";
const AIRTABLE_API = "https://api.airtable.com/v0";
// Red Card is sold only to a member already on file, so it never binds by LINE at the signup price.
const SIGNUP_PACKAGES = new Set(["standard", "premium", "mmd_member", "elite"]);
export const isLineSignupPrice = (prices, code, amount) => SIGNUP_PACKAGES.has(code) && acceptedPrices(prices, "signup", code).has(amount);
const PUBLIC_LEVELS = new Set(["mmd_member", "elite"]);
const STOPPED = new Set(["rejected", "cancelled", "canceled", "blocked", "revoked", "failed", "suspended"]);

export const lineBindingEnabled = env => clean(env?.MEMBERSHIP_LINE_BINDING_ENABLED).toLowerCase() === "true";

export async function bindMemberByVerifiedLine(env, input) {
  const { proof, paymentRef, packageCode, amountThb, renewalRecordId, knownCustomerChecked } = input;
  if (!lineBindingEnabled(env)) throw httpError(400, "member_email_required_for_membership_payment");
  const prices = await paymentPrices(env), publicRenewal = isPublicRenewalPrice(packageCode, amountThb, prices);
  if (!SIGNUP_PACKAGES.has(packageCode) && !publicRenewal) throw httpError(409, "line_binding_package_not_supported");
  const isSignupPrice = isLineSignupPrice(prices, packageCode, amountThb);
  const priceAccepted = isSignupPrice || publicRenewal || acceptedPrices(prices, "renewal", packageCode).has(amountThb);

  // The term starts from the transfer date and web slips arrive without one.
  // Stop here: later the money would be recorded with no rights granted.
  if (!Number.isFinite(Date.parse(clean(proof.fields?.paid_at || proof.fields?.["Payment Date"])))) throw httpError(409, "payment_proof_datetime_missing");

  const linked = ids(proof.fields?.["MMD — LIFF Renewal Sessions"]);
  if (!renewalRecordId || linked.length !== 1 || linked[0] !== renewalRecordId) throw httpError(409, "line_binding_proof_session_mismatch");

  const [session, payments] = await Promise.all([
    request(env, tables(env).sessions, { record: renewalRecordId }),
    list(env, tables(env).payments, `{Payment Reference}='${formulaValue(paymentRef)}'`),
  ]);
  const sf = session.fields || {};
  const lineUserId = clean(sf.line_user_id);
  if (!/^U[0-9a-f]{32}$/i.test(lineUserId)) throw httpError(409, "line_binding_identity_missing");
  if (STOPPED.has(code(sf.renewal_flow_status)) || ["manual_review", "blocked"].includes(code(sf.hype_decision_status))) {
    throw httpError(409, "line_binding_session_not_approvable");
  }
  if (code(liffPaidPackage(sf)) !== packageCode) throw httpError(409, "line_binding_package_mismatch");
  if (Number(sf.renewal_amount_thb) !== amountThb) throw httpError(409, "line_binding_amount_mismatch");

  if (payments.length !== 1) throw httpError(409, payments.length ? "line_binding_payment_ambiguous" : "line_binding_payment_not_found");
  const pf = payments[0].fields || {};
  const paymentSession = clean(pf.session_id);
  if (!paymentSession || ![clean(sf.renewal_session_id), clean(sf.payment_intent_session_id)].includes(paymentSession)
    || code(pf.payment_stage) !== "membership" || code(pf["Package Code"]) !== packageCode || Number(pf.Amount) !== amountThb) {
    throw httpError(409, "line_binding_payment_context_mismatch");
  }
  // An owner-issued renewal link is valid only while its approval is current, and may carry
  // a price the public lists do not have.
  const renewalSessionId = clean(sf.renewal_session_id) || clean(sf.payment_intent_session_id);
  const ownerSession = Boolean(ownerRenewalApprovalId(renewalSessionId));
  const approval = ownerSession
    ? await paymentRenewalApproval(env, { sessionId: renewalSessionId, lineUserId, packageCode, amountThb }) : null;
  if (ownerSession && !approval) throw httpError(409, "owner_renewal_approval_required");
  if (!priceAccepted && !approval) throw httpError(409, "line_binding_amount_not_supported");

  const renews = publicRenewalPackage(paymentSession) === packageCode && code(sf.liff_intent) === "renew";
  if (publicRenewal !== renews) throw httpError(409, "line_binding_payment_context_mismatch");

  const members = await membersByLine(env, lineUserId);
  if (members.length > 1) throw httpError(409, "canonical_member_ambiguous");
  if (members.length === 1) {
    if (approval && (approval.member_id !== clean(members[0].fields?.member_id) || approval.line_user_id !== lineUserId)) {
      throw httpError(409, "line_binding_owner_approval_mismatch");
    }
    // A Public level is approved here only for the row createMember makes (a retry,
    // its next term, or MMD Member moving to Elite). Any other member keeps their level until a person looks.
    // A renewal keeps the same level, and is granted only when that level is found in the member's history.
    if (!renews && PUBLIC_LEVELS.has(packageCode) && (clean(members[0].fields?.member_id) !== await memberIdForLine(lineUserId)
      || !["", ...PUBLIC_LEVELS].includes(code(members[0].fields?.["Membership Tier"])))) throw httpError(409, "line_binding_existing_member_review_required");
    return existingMember(members[0], lineUserId);
  }
  if (approval) throw httpError(409, "canonical_member_not_found");

  // No member yet: only a real signup may create one.
  if (code(sf.liff_intent) !== "signup" || !isSignupPrice) throw httpError(409, "canonical_member_not_found");
  return createMember(env, lineUserId, knownCustomerChecked === true, input.preview === true);
}

async function createMember(env, lineUserId, knownCustomerChecked, preview) {
  const table = tables(env);
  const [entitlements, clients] = await Promise.all([
    list(env, table.entitlements, `{line_user_id}='${formulaValue(lineUserId)}'`),
    list(env, table.clients, `{line_user_id}='${formulaValue(lineUserId)}'`),
  ]);
  // Earlier rights without a Members row belong to somebody we already know.
  if (entitlements.length) throw httpError(409, "line_binding_prior_entitlement_review_required");
  if (clients.length > 1) throw httpError(409, "line_binding_client_ambiguous");
  const cf = clients[0]?.fields || {};
  if (["Members", "Member", "member", "MMD Members", "MMD Member ID"].some(name => ids(cf[name]).length)) throw httpError(409, "line_binding_client_already_linked_review_required");
  const contact = clean(cf["Contact Email"] || cf.email).toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : "";
  if (email && (await list(env, table.members, `LOWER({Contact Email})='${formulaValue(email)}'`)).length) {
    throw httpError(409, "line_binding_email_belongs_to_member_review_required");
  }

  await stopKnownCustomer(env, lineUserId, clients[0]?.id, knownCustomerChecked);

  const memberId = await memberIdForLine(lineUserId);
  // The reviewer is only looking at the term: nothing is written.
  if (preview) return { member_record_id: "", member_id: memberId, line_user_id: lineUserId, created: true };
  // Upsert on line_id: a retry or a double click lands on the same row.
  await request(env, table.members, { method: "PATCH", body: {
    performUpsert: { fieldsToMergeOn: ["line_id"] },
    typecast: false,
    records: [{ fields: {
      line_id: lineUserId,
      member_id: memberId,
      "Full Name": "สมาชิก MMD",
      "Date Joined": new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10),
      ...(email ? { "Contact Email": email } : {}),
      ...(clients.length ? { Clients: [clients[0].id] } : {}),
    } }],
  } });
  const saved = await membersByLine(env, lineUserId);
  if (saved.length !== 1 || clean(saved[0].fields?.member_id) !== memberId) throw httpError(409, "line_binding_member_create_unconfirmed");
  return { ...existingMember(saved[0], lineUserId), created: true };
}

// Most earlier members have a Clients row but no Members row, so a "signup" may
// really be one of them. Their traces are the name the owner gave them in LINE
// and the membership evidence table. A reviewer must look before a new member is
// created; owner-managed levels cannot be waved through at all.
async function stopKnownCustomer(env, lineUserId, clientId, checked) {
  const table = tables(env);
  const [renames, evidence] = await Promise.all([
    list(env, table.renames, `AND({LINE User ID}='${formulaValue(lineUserId)}',{Import ID}='line_ofc_per_rename_v1_${formulaValue(lineUserId.toLowerCase())}')`),
    clientId ? list(env, table.evidence, `{key}='memstart:${formulaValue(clientId)}'`) : [],
  ]);
  if (renames.some(row => /(?:^|\s)S?VIP(?=\s|$)|black\s*card/i.test(clean(row.fields?.["Current LINE Rename"])))) {
    throw httpError(409, "protected_membership_manual_review_required");
  }
  const known = renames.length > 0 || evidence.some(row => code(row.fields?.review_decision) !== "rejected");
  if (known && !checked) throw httpError(409, KNOWN_CUSTOMER_ERROR);
}

function existingMember(record, lineUserId) {
  const f = record.fields || {};
  if (isProtectedPrivateMembership(f["Membership Tier"] || f.tier)) throw httpError(409, "protected_membership_manual_review_required");
  if (["blocked", "suspended", "revoked"].includes(code(f["Membership Status"]))) throw httpError(409, "canonical_member_blocked");
  const memberId = clean(f.member_id);
  if (!memberId) throw httpError(409, "canonical_member_id_required");
  return { member_record_id: record.id, member_id: memberId, line_user_id: lineUserId, created: false };
}

export async function activateBoundMember(env, binding, packageCode) {
  // Airtable has no Public level among the Membership Tier choices, and naming one would
  // refuse the whole update. The entitlement already carries the level.
  const tier = { premium: "Premium", standard: "Standard" }[packageCode];
  await request(env, tables(env).members, { method: "PATCH", record: binding.member_record_id, body: { typecast: false, fields: {
    ...(tier ? { "Membership Tier": tier } : {}),
    "Membership Status": "Active",
  } } });
}

export async function memberIdForLine(lineUserId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`line:${lineUserId}`));
  return `mmd_line_${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16)}`;
}

async function membersByLine(env, lineUserId) {
  const rows = await list(env, tables(env).members, `{line_id}='${formulaValue(lineUserId)}'`);
  return rows.filter(row => clean(row.fields?.line_id) === lineUserId);
}

function tables(env) {
  const pick = (name, fallback) => clean(env[`AIRTABLE_TABLE_${name}_ID`] || env[`AIRTABLE_TABLE_${name}`] || fallback);
  return {
    members: pick("MEMBERS", "tblgWc5VRon5o8Mhk"),
    clients: pick("CLIENTS", "tblVv58TCbwh5j1fS"),
    entitlements: pick("MEMBER_ENTITLEMENTS", "tblNImdF9PKAxhXGi"),
    sessions: pick("LIFF_RENEWAL_SESSIONS", "tblXjQFwo0A2cHseh"),
    payments: pick("PAYMENTS", "tblWGGJJOx5eBvBZJ"),
    renames: pick("PRIVATE_CUSTOMERS_STAGING", "tblOs8yyLK09SKrCt"),
    evidence: clean(env.AIRTABLE_MEMBERSHIP_EVIDENCE_REVIEW_TABLE) || "tblWoodj1nWEzazCi",
  };
}

async function list(env, table, formula) {
  const data = await request(env, table, { formula });
  if (!Array.isArray(data.records)) throw httpError(502, "airtable_malformed");
  return data.records;
}

async function request(env, table, { method = "GET", record = "", formula = "", body } = {}) {
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) throw httpError(503, "airtable_not_ready");
  const url = new URL([AIRTABLE_API, clean(env.AIRTABLE_BASE_ID), table, record].filter(Boolean).map((p, i) => i ? encodeURIComponent(p) : p).join("/"));
  if (formula) { url.searchParams.set("filterByFormula", formula); url.searchParams.set("maxRecords", "3"); }
  const req = new Request(url, {
    method,
    headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw httpError(response.status >= 400 ? response.status : 502, `airtable_${response.status}`);
  return data;
}

const clean = value => String(value ?? "").trim();
const code = value => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const ids = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => clean(v?.id || v)).filter(Boolean);
