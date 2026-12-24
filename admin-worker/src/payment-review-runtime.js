import { jobDepositStandard } from "../../shared/job-deposit-standard.mjs";
import { calculateVerifiedSessionBalance } from "../../payments-worker/verified-session-balance.js";
import { dispatchPaymentNotification, drainPaymentNotifications } from "../../shared/payment-notification-outbox.mjs";
import { queuePurpose, receiptCents, slipLabels } from "../../shared/payment-proof-ops-summary.mjs";
import { dispatchCareBackRenewal } from "./care-back-renewal-dispatch.mjs";
import { enrichPaymentCustomerDisplay, paymentCustomerEvidence } from "./payment-review-customer-display.js";
import { AIRTABLE_RECORD, RED_CARD_CHECKOUT_MARKER, RED_CARD_SESSION } from "../../shared/red-card-purchase-contract.mjs";
import { previewProofSessionBinding, bindProofSession, bindingNote, openJobBill } from "./payment-proof-session-binding.js";
import { paymentSessionProofs } from "./payment-session-proofs.js";
import { paymentJobSlipSummary } from "./payment-job-slip-summary.js";
import { internalEvidenceReference, slipTransferAt, transferTimestamp } from "./slip-transfer-evidence.js";
import { correctPaymentEvidence } from "./payment-evidence-correction.js";
import { extractSlip } from "./historical-slip-backfill-runtime.js";
import { inferMembershipPayment, membershipInferenceLabel } from "../../shared/payment-intelligence.mjs";
import { publicRenewalPackage } from "../../shared/public-renewal.mjs";
import { liffPaidPackage } from "../../shared/liff-signup-package.mjs";
import {
  hasOperatorPaymentContext,
  mergeOperatorPaymentContext,
  operatorPaymentContextForAudit,
  parseOperatorPaymentContext,
  resolveOperatorPaymentContext,
} from "./payment-review-owner-context.js";
import { dispatchApprovedJobLinks, sendPendingSlipAlert } from "./payment-approved-job-link-dispatch.js";
import { notifyMembershipApproved } from "./membership-line-notice.js";
import { exactRows, enrichPaymentReviewContext } from "./payment-review-display-context.js";
import { matchBankCredit } from "./bank-credit-receipt.js";
import { splitTransfer } from "./payment-transfer-split.js";
import { previewTerm, reviewedTerm } from "./membership-review-term.js";
import { awaitsBill, liffMembershipBills } from "./liff-membership-bill.js";
import { discoveryTables, enrichDiscoveryNames, recentPaymentJobs } from "./payment-review-discovery.js";
import { paymentConfirmationFollowthrough } from "./payment-confirmation-followthrough.js";
import { previewCustomerChange, resolveCustomerChange } from "./customer-change-resolution.js";
import { inspectPaymentProof, paymentProofIdentity } from "../../shared/payment-proof-precheck.mjs";

const QUEUE_PATH = "/v1/admin/payments/review-queue";
const REVIEW_PATH = "/v1/admin/payments/review";
const EVIDENCE_PATH = "/v1/admin/payments/evidence";
const ACCESS_LOG_TABLE = "System — Access Log";
const PAYMENT_REVIEW_ACTION = "payment_review_decision";
const PAYMENT_STAGES = new Set(["deposit", "final", "tips", "full", "membership", "shop"]);
const REVIEWABLE_STATES = new Set(["pending", "pending_review", "under_review", "review", "review_required", "needs_review", "unmatched", "new", "submitted"]);
const HISTORICAL_SCHEMA = "mmd_historical_slip_backfill_v1";
const AIRTABLE_API = "https://api.airtable.com/v0";
const CANONICAL_PAYMENTS_TABLE_ID = "tblWGGJJOx5eBvBZJ";
const CANONICAL_MEMBERS_TABLE_ID = "tblgWc5VRon5o8Mhk";
const CANONICAL_CLIENTS_TABLE_ID = "tblVv58TCbwh5j1fS";
const CANONICAL_ENTITLEMENTS_TABLE_ID = "tblNImdF9PKAxhXGi";
const CANONICAL_LIFF_RENEWAL_TABLE_ID = "tblXjQFwo0A2cHseh";
const RECOVERY_APPROVER_ROLES = new Set(["owner", "admin"]);
const RECOVERY_CHANNELS = new Set(["line_ofc", "line_oa", "line"]);
const RECOVERY_BLOCKED_STATES = new Set(["rejected", "cancelled", "canceled", "blocked", "revoked", "failed"]);

export const PAYMENT_REVIEW_ROUTES = Object.freeze({
  queue: QUEUE_PATH,
  review: REVIEW_PATH,
  evidence: EVIDENCE_PATH,
});

export function isPaymentReviewRequest(path, method = "GET") {
  const normalized = normalizePath(path);
  const verb = String(method || "GET").toUpperCase();
  if (normalized === QUEUE_PATH) return verb === "GET" || verb === "OPTIONS";
  if (normalized === EVIDENCE_PATH) return verb === "GET" || verb === "HEAD" || verb === "OPTIONS";
  if (normalized === REVIEW_PATH) return verb === "POST" || verb === "OPTIONS";
  return false;
}

export async function handlePaymentReviewRequest(request, env = {}, actor = null) {
  const path = normalizePath(new URL(request.url).pathname);
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: responseHeaders() });
  if (!isPaymentReviewRequest(path, method)) return json({ ok: false, error: "not_found" }, 404);

  const actorId = safeActor(actor?.id);
  const actorRole = safeCode(actor?.role);
  if (!actorId || !actorRole) return json({ ok: false, error: "authenticated_admin_required" }, 401);

  try {
    requireAirtable(env);
    if (path === QUEUE_PATH) return await listReviewQueue(request, env, { id: actorId, role: actorRole });
    if (path === EVIDENCE_PATH) return await getPaymentEvidence(request, env);
    return await commitReview(request, env, { id: actorId, role: actorRole });
  } catch (error) {
    return json({
      ok: false,
      error: safeCode(error?.message || error || "payment_review_unavailable"),
      authority: "payments-worker",
    }, Number(error?.status || 500));
  }
}

async function getPaymentEvidence(request, env) {
  const proofId = safeText(new URL(request.url).searchParams.get("proof_id"), 120);
  if (!proofId) throw httpError(400, "proof_id_required");
  const proof = await loadProof(env, proofId);
  if (!proof) throw httpError(404, "payment_proof_not_found");
  const note = parseNote(proof.fields?.note);
  const key = safeEvidenceKey(note.r2_key);
  if (!key) throw httpError(404, "payment_evidence_not_available");
  if (!env.LINE_SLIP_EVIDENCE || typeof env.LINE_SLIP_EVIDENCE.get !== "function") {
    throw httpError(503, "payment_evidence_storage_unavailable");
  }
  const object = await env.LINE_SLIP_EVIDENCE.get(key);
  if (!object) throw httpError(404, "payment_evidence_not_found");
  const contentType = safeImageContentType(object.httpMetadata?.contentType || note.mime_type);
  if (!contentType) throw httpError(415, "payment_evidence_mime_unsupported");
  const headers = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "no-store, private",
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "sandbox; default-src 'none'",
  });
  return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
}

// Read-only OCR retry of the original private image. This fills a review draft;
// it does not patch evidence, certify the reading, settle money or notify anyone.
async function previewSlipExtraction(env, actor, body, loadedProof = null, received = false) {
  if (!["owner", "admin"].includes(actor.role)) throw httpError(403, "evidence_extraction_forbidden");
  const proofId = safeText(body.proof_id, 120);
  if (!proofId) throw httpError(400, "proof_id_required");
  const proof = loadedProof || await loadProof(env, proofId);
  if (!proof) throw httpError(404, "payment_proof_not_found");
  const item = safeQueueItem(proof);
  if (!item || (!item.reviewable && !received) || item.historical_backfill) throw httpError(409, "payment_proof_not_reviewable");
  const note = parseNote(proof.fields?.note);
  const key = safeEvidenceKey(note.r2_key);
  // A web slip keeps the picture hash in its first note.
  const pictureHash = note.evidence_sha256 || paymentProofIdentity(proof).hash;
  if (!key || !/^[a-f0-9]{64}$/.test(pictureHash || "")) throw httpError(409, "payment_evidence_integrity_unavailable");
  if (typeof env.LINE_SLIP_EVIDENCE?.get !== "function") throw httpError(503, "payment_evidence_storage_unavailable");
  const object = await env.LINE_SLIP_EVIDENCE.get(key);
  if (!object) throw httpError(404, "payment_evidence_not_found");
  const mimeType = safeImageContentType(object.httpMetadata?.contentType || note.mime_type);
  if (!mimeType) throw httpError(415, "payment_evidence_mime_unsupported");
  const maxBytes = 10 * 1024 * 1024;
  if (object.size > maxBytes) throw httpError(413, "payment_evidence_too_large");
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) throw httpError(413, "payment_evidence_size_invalid");
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(x => x.toString(16).padStart(2, "0")).join("");
  if (digest !== pictureHash) throw httpError(409, "payment_evidence_sha_mismatch");
  const extraction = await extractSlip(env, { bytes, mimeType });
  return { ok: true, action: "extract_evidence", proof_id: proofId, result: {
    amount_thb: extraction.amount_thb, paid_at: extraction.paid_at, payment_ref: extraction.payment_ref,
  }, extraction_error: extraction.extraction_error || "", money_truth_changed: false, evidence_changed: false };
}

// Web and automatic LINE receipts have their own delivery paths.
export async function drainAdminSlipAlerts(env, now = Date.now()) {
  const bucket = env.LINE_SLIP_EVIDENCE;
  if (!bucket?.put || !bucket?.get || !bucket?.list || !env.TELEGRAM_CHAT_ID) return;
  const lane = "admin-slip-received";
  const deliver = async ({payload}) => {
    const id = payload.proofId;
    const request = new Request("https://admin.internal/v1/admin/payments/review-queue?include_context=1&proof_id=" + encodeURIComponent(id));
    const data = await (await listReviewQueue(request, env, {role:"admin",id:"admin-slip-alert"})).json();
    if (!data.ok) return {ok:false};
    const [row] = data.items;
    if (data.items.length !== 1 || row.proof_id !== id || row.status !== "pending" || row.session_binding?.duplicate_of_proof_id ||
        row.context_issues?.some(code => /duplicate/.test(code))) return {ok:true,result:{skipped:true}};
    return sendPendingSlipAlert(env, row, slipLabels[row.slip_category]);
  };
  await drainPaymentNotifications({bucket,lane,deliver,now,limit:5});
  const since = new Date(now-30*60000).toISOString();
  const proofs = await airtableList(env,paymentProofTable(env),{
    filterByFormula: `AND({status}='pending',OR(LEFT({proof_id},11)='OWNER-LINE-',LEFT({proof_id},7)='upload_'),IS_AFTER(CREATED_TIME(),DATETIME_PARSE('${since}')))`,
    maxRecords:100,sort:[{field:"created_at",direction:"desc"}]
  });
  for (const proof of proofs) {
    const id=proof.fields?.proof_id;
    const note=parseNote(proof.fields?.note);
    if (note.telegram_delivered || proof.fields?.status!=="pending" || !(Date.parse(proof.createdTime)>now-30*60000)) continue;
    if (!/^OWNER-LINE-\d{8}-[A-F0-9]{12}$/.test(id) && !(/^upload_[a-f0-9]{24}$/.test(id) && note.schema==="mmd_admin_slip_upload_v1")) continue;
    await dispatchPaymentNotification({bucket,lane,eventKey:id,payload:{proofId:id},deliver,now});
  }
}

// Direction is independent of settlement. Never infer a payout from a
// customer's name, a group sender or a coincident amount and time.
async function separatePayoutProofs(env, proofs) {
  const separated = new Map();
  if (!proofs.length) return separated;
  const table = clean(env.AIRTABLE_TABLE_PAYOUT_EVIDENCE_ID || env.AIRTABLE_TABLE_PAYOUT_EVIDENCE) || "Payout Evidence";
  const keys = new Map(), payoutGroups = new Map();
  const add = (key, row) => {
    if (!keys.has(key)) keys.set(key, new Map());
    keys.get(key).set(row.id, row.fields);
  };
  let unavailable = false;
  try {
    const payouts = await airtableList(env, table, {
      fields: ["notes", "amount", "model_name", "payout_datetime", "payout_status", "verification_status"],
      filterByFormula: "OR(FIND('proof',LOWER({notes}&'')),FIND('sha256',LOWER({notes}&'')))",
      maxRecords: 1000, requireComplete: true,
    });
    for (const row of payouts) {
      const notes = String(row.fields?.notes || "");
      for (const m of notes.matchAll(/\b(?:original proof_id|historical slip backfill proof_id|proof_id|second proof)(?:\s*[:=]\s*|\s+)([A-Za-z0-9_-]{1,120})(?![A-Za-z0-9_-])/gi))
        add("id:" + m[1], row);
      for (const m of notes.matchAll(/\bevidence SHA256\s*[:=]?\s*([a-f0-9]{64})\b/gi))
        add("hash:" + m[1].toLowerCase(), row);
    }
  } catch {
    unavailable = true;
  }
  for (const proof of proofs) {
    const f = proof.fields || {}, note = parseNote(f.note);
    const id = safeText(f.proof_id, 120);
    const hash = safeText(note.evidence_sha256 || f.evidence_sha256 || f.image_sha256, 65).toLowerCase();
    const hits = new Map([...(keys.get("id:" + id) || []), ...(keys.get("hash:" + hash) || [])]);
    const group = note.source_type === "group" || note.source_context === "allowlisted_payment_group";
    if (!unavailable && !hits.size && !group) continue;
    const [entry] = hits.values();
    const amount = positiveAmount(f.amount_thb ?? note.extraction?.amount_thb);
    const payout = positiveAmount(entry?.amount);
    const conflict = hits.size !== 1 || !payout || (amount && payout !== amount) ||
      /cancel|reject|void|revers|refund/i.test([entry?.payout_status, entry?.verification_status].join(" ")) ||
      linkedRecordIds(f.payment || f.Payment).length || linkedRecordIds(f.session || f.Session).length;
    const payoutId = hits.keys().next().value;
    if (!conflict && !payoutGroups.has(payoutId)) payoutGroups.set(payoutId, payoutGroups.size + 1);
    separated.set(proof.id, {
      payout_group: conflict ? null : payoutGroups.get(payoutId),
      proof_id: id,
      direction: unavailable ? "unavailable" : conflict ? "review" : "outgoing",
      model_name: conflict ? "" : safeText(entry.model_name, 100),
      amount_thb: conflict ? amount : payout,
      occurred_at: conflict ? safeText(f.created_at || proof.createdTime, 40) : safeText(entry.payout_datetime, 40),
      has_image: Boolean(safeEvidenceKey(note.r2_key)),
    });
  }
  return separated;
}

async function requireReceiptProof(env, proofId) {
  const proof = await loadProof(env, proofId);
  if (!proof) return null;
  const withheld = (await separatePayoutProofs(env, [proof])).get(proof.id);
  if (withheld?.direction === "unavailable") throw httpError(503, "payment_direction_unavailable");
  if (withheld) throw httpError(409, withheld.direction === "outgoing" ? "outgoing_payout_evidence" : "payment_direction_review_required");
  return proof;
}

async function listReviewQueue(request, env, actor) {
  const url = new URL(request.url);
  if (url.searchParams.get("view") === "change_request") {
    return json(await previewCustomerChange(env, Object.fromEntries(url.searchParams), changeDependencies(env, actor)));
  }
  if (url.searchParams.get("view") === "confirmation") {
    return json(await followthrough(env, Object.fromEntries(url.searchParams)));
  }
  if (url.searchParams.get("view") === "job_slip_summary") {
    const summary = await paymentJobSlipSummary(url.searchParams.get("session_id") || "", {
      page: (table, params) => airtablePage(env, table, params),
      sessionsTable: discoveryTables(env).sessions, paymentsTable: paymentsTable(env), proofsTable: paymentProofTable(env), env, separate: proofs => separatePayoutProofs(env, proofs),
    });
    return json({ ok: true, summary });
  }
  if (url.searchParams.get("view") === "bind_session") return json(await previewProofSessionBinding(Object.fromEntries(url.searchParams), actor, proofBindingDependencies(env, actor)));
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 30, 1), 100);
  const discovery = {
    list: (table, params) => airtableList(env, table, params),
    page: (table, params) => airtablePage(env, table, params),
    tables: discoveryTables(env),
  };
  if (url.searchParams.get("view") === "recent_jobs") {
    const jobs = await recentPaymentJobs({ ...discovery, separate: proofs => separatePayoutProofs(env, proofs), paymentsTable: paymentsTable(env), proofsTable: paymentProofTable(env), limit });
    return json({ ok: true, authority: "payments-worker", source: "sessions", ordering: "created_at_desc", limit, items: [], jobs });
  }
  const proofId = safeText(url.searchParams.get("proof_id"), 120);
  const sessionId = url.searchParams.get("session_id") || "";
  const records = sessionId ? await paymentSessionProofs(sessionId, { page: discovery.page, sessionsTable: discovery.tables.sessions, paymentsTable: paymentsTable(env), proofsTable: paymentProofTable(env) }) : await airtableList(env, paymentProofTable(env), {
    filterByFormula: proofId ? `AND(${reviewablePaymentProofFormula()},{proof_id}='${formulaValue(proofId)}')` : reviewablePaymentProofFormula(),
    maxRecords: Math.min(Math.max(limit * 4, limit), 100),
    sort: [{ field: "created_at", direction: "desc" }],
  });
  let items = records
    .map(safeQueueItem)
    .filter(Boolean)
    .filter((item) => item.reviewable)
    .filter((item) => !proofId || item.proof_id === proofId)
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, sessionId ? records.length : limit);

  const selected = new Set(items.map(item => item.proof_record_id));
  const separated = await separatePayoutProofs(env, records.filter(row => selected.has(row.id)));
  items = items.filter(item => !separated.has(item.proof_record_id));
  if (url.searchParams.get("include_context") === "1") {
    const customerEvidence = new Map();
    items = await enrichPaymentReviewContext(items, records, {
      collectCustomerEvidence(item, proof, payment, login) {
        customerEvidence.set(item.proof_record_id, paymentCustomerEvidence(item, proof, payment, login));
      },
      list: (table, params) => airtableList(env, table, params),
      paymentsTable: paymentsTable(env),
      sessionsTable: clean(env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX"),
      liffTable: liffRenewalTable(env),
    });
    items = await enrichDiscoveryNames(items, discovery);
    items = await enrichPaymentCustomerDisplay(items, customerEvidence, {
      list: discovery.list,
      clientsTable: clientsTable(env),
      membersTable: membersTable(env),
      indexTable: discovery.tables.index,
    });
  }

  items = items.map(item => ({ ...item, slip_category: queuePurpose(item), pending_cents: receiptCents(item) }));
  if (sessionId) items = items.map(item => ({ ...item, session_id: sessionId }));
  return json({
    ok: true,
    session_id: sessionId || null,
    scope: sessionId ? "session" : "recent",
    authority: "payments-worker",
    source: "payment_proofs",
    separated_proofs: [...separated.values()],
    ordering: "created_at_desc",
    items,
    guardrails: {
      browser_can_mark_paid: false,
      browser_can_award_points: false,
      browser_can_mutate_membership: false,
      browser_can_mutate_entitlement: false,
      historical_backfill_separate: true,
      manual_recovery_requires_owner_admin: true,
      manual_recovery_requires_canonical_member: true,
      owner_context_match_requires_exact_session_or_member: true,
      owner_context_names_are_audit_only: true,
    },
  });
}

async function saveEvidenceCorrection(request, env, actor, body, internalReference = null) {
  return correctPaymentEvidence({ ...body, idempotency_key: request.headers.get("Idempotency-Key") || body.idempotency_key }, actor, {
    internalReference,
    load: id => requireReceiptProof(env, id), parseNote,
    reviewable: proof => Boolean(safeQueueItem(proof)?.reviewable),
    audit: entry => airtableCreate(env, accessLogTable(env), {
      Action: "payment_evidence_correction", Target: "payment_proof", Result: "success", Reason: "correct_evidence",
      "Event ID": `evidence_${entry.key}`, "Created At (ISO)": entry.corrected_at,
      "Source Ref": `payment-evidence:${entry.key}`, Actor: actor.id,
      "Before JSON": JSON.stringify({ proof_id: entry.proof_id, proof_record_id: entry.proof_record_id, ...entry.before }),
      "After JSON": JSON.stringify({ ...entry, phase: "correction_prepared", settlement_performed: false }),
    }),
    patch: async (recordId, fields) => {
      const response = await airtableFetch(env, new Request(`${airtableUrl(env, paymentProofTable(env))}/${encodeURIComponent(recordId)}`, {
        method: "PATCH", headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ fields, typecast: false }),
      }));
      if (!response.ok) throw httpError(503, "evidence_correction_write_unconfirmed");
    },
  });
}

function proofBindingDependencies(env, actor) {
  return {
    referenceUnused: async ref => {
      const value = formulaValue(ref);
      const rows = await airtableList(env, paymentsTable(env), {
        filterByFormula: `OR({payment_ref}='${value}',{Payment Reference}='${value}')`, maxRecords: 1,
      });
      return rows.length === 0;
    },
    loadLinkedProofs: ids => exactRows((table,params) => airtableList(env,table,params), paymentProofTable(env), "RECORD_ID()", ids),
    receiptStarted: async id => Boolean(await env.LINE_SLIP_EVIDENCE?.head?.("owner-receive/v1/" + await internalEvidenceReference("proof:" + id))),
    env, loadProof: id => requireReceiptProof(env, id), loadSession: id => findSessionBySessionId(env, id),
    loadPayments: id => airtableList(env, paymentsTable(env), {filterByFormula: `{session_id}='${formulaValue(id)}'`, requireComplete: true}),
    audit: entry => airtableCreate(env, accessLogTable(env), {
      Action: "payment_proof_session_binding", Target: "payment_proof", Result: "success", Reason: "bind_session_only",
      "Event ID": `proof_binding_${entry.key}`, "Created At (ISO)": entry.bound_at,
      "Source Ref": `proof-binding:${entry.key}`, Actor: actor.id,
      "After JSON": JSON.stringify(entry),
    }),
    patch: async (id, fields) => {
      const response = await airtableFetch(env, new Request(`${airtableUrl(env, paymentProofTable(env))}/${encodeURIComponent(id)}`, {
        method: "PATCH", headers: {Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json"},
        body: JSON.stringify({fields, typecast: false}),
      }));
      if (!response.ok) throw httpError(503, "proof_binding_write_unconfirmed");
    },
  };
}

// The owner attests to actual receipt. Neither OCR nor a job suggestion can settle.
async function ownerReviewPlan(env, actor, proof, item, selection) {
  if (actor.role !== "owner") throw httpError(403, "owner_required");
  if (!env.LINE_SLIP_EVIDENCE?.head || !env.LINE_SLIP_EVIDENCE?.put)
    throw httpError(503, "owner_receipt_store_unavailable");
  const receiptKey = "owner-receive/v1/" + await internalEvidenceReference("proof:" + item.proof_id);
  if (await env.LINE_SLIP_EVIDENCE.head(receiptKey)) throw httpError(409, "owner_receipt_reconcile");
  const amount = item.evidence_amount_thb;
  if (!item.reviewable || item.historical_backfill || item.session_binding?.duplicate_of_proof_id ||
      !item.evidence_preview_url || !(amount > 0) || !transferTimestamp(item.paid_at))
    throw httpError(409, "owner_evidence_incomplete");
  const check = await inspectPaymentProof(env, proof);
  if (!check.complete || (check.matches?.length ? !await onlyWaitingCopies(env, proof, check) : !["clear", "insufficient_evidence"].includes(check.status)))
    throw httpError(409, "owner_duplicate_review");
  const deps = proofBindingDependencies(env, actor);
  let binding = null, customer, context = {}, remaining = null, target = null;
  if (selection) {
    if (!["deposit","final","full"].includes(selection.payment_stage) ||
        item.pending_member_profile || item.match_flags?.linked_member_present || item.match_flags?.linked_renewal_present ||
        (item.line_receipt_purpose && item.line_receipt_purpose !== selection.payment_stage) ||
        (item.payment_stage && !["unknown", selection.payment_stage].includes(item.payment_stage)) ||
        (item.recorded_purpose && item.recorded_purpose !== selection.payment_stage))
      throw httpError(409, "owner_selection_conflict");
    context = parseOperatorPaymentContext({session_id: selection.session_id, payment_stage: selection.payment_stage});
    binding = await previewProofSessionBinding({proof_id:item.proof_id,...context}, actor, deps);
    customer = binding.client_name;
    remaining = binding.remaining_amount_thb;
  } else {
    const url = new URL(QUEUE_PATH, "https://admin.invalid");
    url.searchParams.set("proof_id", item.proof_id);
    url.searchParams.set("include_context", "1");
    const {items} = await (await listReviewQueue(new Request(url), env, actor)).json();
    const row = items[0];
    const newSignup = row?.customer_display_state === "new_signup" && row.payment_stage === "membership";
    if (items.length !== 1 || row.proof_record_id !== proof.id || row.payment_ref !== item.payment_ref ||
        !(row.customer_display_state === "matched" || newSignup) || !row.can_approve || row.owner_attention_required ||
        row.settlement_recovery || (row.pending_member_profile && !["signup", "renewal"].includes(row.receipt_purpose)) || row.expected_amount_thb !== amount ||
        row.evidence_amount_thb !== amount || row.slip_category === "unresolved")
      throw httpError(409, "owner_context_incomplete");
    customer = row.verified_customer_display;
    target = [row.client_record_id,row.payment_stage,row.session_id,row.package_code,row.slip_category];
    if (row.payment_stage !== "membership") {
      const session = await deps.loadSession(row.session_id);
      const f = session?.fields;
      if (!f || !row.client_record_id || f.Client?.length !== 1 || f.Client[0] !== row.client_record_id)
        throw httpError(409, "owner_client_mismatch");
      remaining = calculateVerifiedSessionBalance({...session,fields:{...f,amount_thb:f.amount_thb ?? f["Total Amount"]}},
        await deps.loadPayments(row.session_id),env).remaining_amount_thb;
    }
  }
  const approval = await buildApprovalContext(env, proof, item, actor, context);
  const stage = approval.payment_stage;
  if (!customer || !["deposit","full","final","membership"].includes(stage) ||
      (stage === "membership" ? remaining !== null : !(remaining >= amount) || (stage !== "deposit" && remaining !== amount)) ||
      (binding && (approval.session_id !== binding.session_id || stage !== binding.payment_stage)))
    throw httpError(409, "owner_amount_or_target_changed");
  const data = JSON.stringify([actor.id,proof.id,proof.fields.note,item.paid_at,target,customer,approval,binding?.snapshot,remaining]);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  const snapshot = Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
  return {approval,binding,summary:{snapshot,customer,amount,stage,remaining,session_id:approval.session_id,
    package_code:approval.package_code,payment_ref:approval.payment_ref,paid_at:item.paid_at,
    model:binding?.model_name, job_date:binding?.job_date, limited_check:check.status === "insufficient_evidence"}};
}

// The customer sent one transfer on the payment page and in LINE. Neither copy is received yet,
// so one of them may be. The reservation on its picture and bank number then closes the other.
async function onlyWaitingCopies(env, proof, check) {
  const mine = paymentProofIdentity(proof), login = linkedRecordIds(proof.fields["MMD — LIFF Renewal Sessions"]);
  for (const match of check.matches) {
    if (!["same_image_sha256", "same_bank_transaction"].includes(match.basis) || match.conflict) return false;
    const other = await loadProof(env, match.proof_id), theirs = other && paymentProofIdentity(other);
    if (!theirs || !safeQueueItem(other)?.reviewable || !(mine.hash && mine.hash === theirs.hash || mine.bankRef && mine.bankRef === theirs.bankRef)) return false;
    const otherLogin = linkedRecordIds(other.fields["MMD — LIFF Renewal Sessions"]);
    if (!match.same_customer && !(login.length === 1 && otherLogin.length === 1 && login[0] === otherLogin[0])) return false;
    // Two copies that already name two different bills need a person.
    const bills = [proof, other].map(row => awaitsBill(row.fields) ? "" : safeText(row.fields.payment_ref, 180)).filter(Boolean);
    if (bills.length === 2 && bills[0] !== bills[1]) return false;
  }
  return true;
}

// The existing private evidence bucket coordinates separate Worker isolates.
// A lost response is not evidence that settlement failed. Never expire or
// release an uncertain operation automatically. Audit replay runs first.
// Payments stopped before writing anything and asked for one more check, so the reservation is undone.
const PAYMENT_CHECKS = new Set(["membership_last_day_confirmation_required", "membership_rights_not_ready", "membership_rights_already_granted", "membership_last_day_before_start", "membership_last_day_out_of_range", "line_binding_known_customer_review_required", "membership_price_ended_review_required", "payment_proof_datetime_missing", "protected_membership_manual_review_required"]);
async function releaseOwnerReceipt(env, keys, snapshot) {
  for (const key of keys) {
    const held = await env.LINE_SLIP_EVIDENCE.get(key).catch(() => null);
    if (held && (await held.json().catch(() => null))?.snapshot === snapshot) await env.LINE_SLIP_EVIDENCE.delete(key);
  }
}
async function reserveOwnerReceipt(env, proof, approval, snapshot) {
  const reserved = [];
  const bucket = env.LINE_SLIP_EVIDENCE;
  if (!bucket?.put) throw httpError(503, "owner_receipt_store_unavailable");
  const identity = paymentProofIdentity(proof);
  const keys = [["proof", proof.fields.proof_id], ["order", approval.payment_ref]];
  if (identity.bankRef) keys.push(["bank", identity.bankRef]);
  if (identity.hash) keys.push(["image", identity.hash]);
  // Parts of one combined transfer share its picture and bank number. Each part still has its own proof and bill.
  const split = parseNote(proof.fields.note).transfer_split?.group || null;
  for (const [kind, value] of keys) {
    const digest = await internalEvidenceReference(kind + ":" + value);
    const result = await bucket.put("owner-receive/v1/" + digest, JSON.stringify({
      snapshot, ...(split ? { split_group: split } : {}), created_at: new Date().toISOString()
    }), {onlyIf:{etagDoesNotMatch:"*"}, httpMetadata:{contentType:"application/json"}});
    if (result?.etag) { reserved.push("owner-receive/v1/" + digest); continue; }
    if (split && ["bank", "image"].includes(kind)) {
      const held = await bucket.get("owner-receive/v1/" + digest);
      if (held && (await held.json().catch(() => null))?.split_group === split) continue;
    }
    throw httpError(409, "owner_receipt_reconcile");
  }
  return reserved;
}

// The stand-in for the owner's press when the bank itself reports the money. Off by default.
export async function receiveBankCredit(event, env = {}) {
  const actor = { id: "bank-credit-match", role: "owner" };
  const review = (body, credit) => commitReview(new Request("https://admin.internal" + REVIEW_PATH, { method: "POST", body: JSON.stringify(body) }), env, actor, credit).then(r => r.json());
  return matchBankCredit(event, env, {
    digest: internalEvidenceReference,
    proofs: formula => airtableList(env, paymentProofTable(env), { filterByFormula: formula, maxRecords: 10, sort: [{ field: "created_at", direction: "desc" }] }),
    read: async proof => (await previewSlipExtraction(env, actor, { proof_id: proof.fields.proof_id }, proof, true)).result,
    openBills: async (amount, client) => {
      const bills = await airtableList(env, paymentsTable(env), { filterByFormula: `AND({Amount}=${Number(amount)},OR({payment_stage}='deposit',{payment_stage}='final',{payment_stage}='full'))`, maxRecords: 100, sort: [{ field: "Created At", direction: "desc" }] })
        .then(rows => rows.filter(row => ["pending", ""].includes(safeCode(row.fields?.["Payment Status"]))));
      // The job, not the bill, says whose money this is.
      const jobs = await exactRows((table, params) => airtableList(env, table, params), discoveryTables(env).sessions, "session_id", bills.map(row => safeText(row.fields.session_id, 180)));
      return bills.filter(row => jobs.some(job => job.fields?.session_id === row.fields.session_id && linkedRecordIds(job.fields.Client).length === 1 && linkedRecordIds(job.fields.Client)[0] === client));
    },
    receive: async (body, credit) => {
      const { summary } = await review({ action: "owner_preview", ...body });
      return review({ action: "owner_receive", ...body, snapshot: summary.snapshot }, credit);
    },
  });
}

async function commitReview(request, env, actor, bankCredit = null) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw httpError(400, "invalid_review_request");
  if (body.action === "precheck_evidence") {
    if (!["owner", "admin"].includes(actor.role)) throw httpError(403, "evidence_extraction_forbidden");
    const proofId = safeText(body.proof_id, 120);
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(proofId)) throw httpError(400, "proof_id_required");
    const proof = await requireReceiptProof(env, proofId);
    if (!proof) throw httpError(404, "payment_proof_not_found");
    let extraction = null, extractionError = "";
    try { extraction = await previewSlipExtraction(env, actor, body, proof); }
    catch (error) { extractionError = safeCode(error.message); }
    const note = parseNote(proof.fields?.note);
    const read = extraction?.result;
    const inspect = read ? { ...proof, fields: { ...proof.fields, note: JSON.stringify({ ...note, extraction: {
      ...note.extraction, bank_transaction_ref: read.payment_ref || note.extraction?.bank_transaction_ref,
      amount_thb: read.amount_thb, paid_at: read.paid_at,
    } }) } } : proof;
    const { canonical, ...precheck } = await inspectPaymentProof(env, inspect);
    const expected = Number(proof.fields?.amount_thb);
    const mismatch = read?.amount_thb > 0 && expected > 0 && Math.abs(read.amount_thb - expected) > .009;
    return json({ ok: true, action: "precheck_evidence", proof_id: proofId, precheck,
      extraction: read || null, extraction_error: extractionError || extraction?.extraction_error || "",
      amount_matches_record: read?.amount_thb > 0 && expected > 0 ? !mismatch : null,
      money_truth_changed: false, evidence_changed: false });
  }
  if (body.action === "bind_session") return json(await bindProofSession({...body, idempotency_key: request.headers.get("Idempotency-Key") || body.idempotency_key}, actor, proofBindingDependencies(env, actor)));
  if (body.action === "split_transfer") return json(await splitTransfer({...body, idempotency_key: request.headers.get("Idempotency-Key") || body.idempotency_key}, actor, {
    ...proofBindingDependencies(env, actor), reviewable: proof => Boolean(safeQueueItem(proof)?.reviewable),
    list: (table, params) => airtableList(env, table, params), proofsTable: paymentProofTable(env), paymentsTable: paymentsTable(env),
    clientsTable: clientsTable(env), liffTable: liffRenewalTable(env),
    create: fields => airtableCreate(env, paymentProofTable(env), fields),
    audit: entry => airtableCreate(env, accessLogTable(env), {
      Action: "payment_transfer_split", Target: "payment_proof", Result: "success", Reason: "split_combined_transfer",
      "Event ID": `transfer_split_${entry.key}`, "Created At (ISO)": entry.at, "Source Ref": `transfer-split:${entry.key}`, Actor: actor.id,
      "After JSON": JSON.stringify({ ...entry, settlement_performed: false }),
    }),
  }));
  if (body.action === "correct_evidence") return json(await saveEvidenceCorrection(request, env, actor, body));
  if (body.action === "extract_evidence") return json(await previewSlipExtraction(env, actor, body));
  if (body.action === "membership_preview") {
    if (!RECOVERY_APPROVER_ROLES.has(actor.role)) throw httpError(403, "owner_or_admin_required");
    const proof = await requireReceiptProof(env, safeText(body.proof_id, 120));
    const row = proof && safeQueueItem(proof);
    if (!row) throw httpError(404, "payment_proof_not_found");
    const approval = await buildApprovalContext(env, proof, row, actor, parseOperatorPaymentContext(body));
    return json({ ok: true, proof_id: row.proof_id, money_truth_changed: false,
      membership: await previewTerm(input => sendReviewedProofToPayments(env, { ...input, proof_id: row.proof_id, evidence_record_id: proof.id }), approval) });
  }
  if (body.action === "retry_confirmation") return json(await followthrough(env, body, { retry: true, actor }));
  if (body.action === "resolve_customer_change") return json(await resolveCustomerChange(env, body, changeDependencies(env, actor)));

  const quick = body.action === "owner_receive";
  if (quick || body.action === "owner_preview") {
    if (actor.role !== "owner") throw httpError(403, "owner_required");
    if (typeof body.proof_id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(body.proof_id)) throw httpError(400, "proof_id_required");
    if (!quick) {
      const proof = await requireReceiptProof(env, body.proof_id);
      const row = proof && safeQueueItem(proof);
      if (!row) throw httpError(409, "owner_context_incomplete");
      const {summary, approval} = await ownerReviewPlan(env, actor, proof, row, body.selection);
      const membership = await previewTerm(input => sendReviewedProofToPayments(env, { ...input, proof_id: body.proof_id, evidence_record_id: proof.id }), approval);
      return json({ok:true, summary: membership ? {...summary, membership} : summary, money_truth_changed:false});
    }
    if (typeof body.snapshot !== "string" || !/^[a-f0-9]{64}$/.test(body.snapshot)) throw httpError(400, "owner_snapshot_required");
  }
  const decision = quick ? "approve" : safeCode(body.decision);
  const proofId = safeText(body.proof_id, 120);
  const reason = quick ? (bankCredit ? `Bank credit ${bankCredit.transaction_ref} from ${bankCredit.source} matched the slip · ` : "Owner confirmed funds received · ")+body.snapshot : safeText(body.admin_reason || body.review_reason || body.reason, 600);
  const idempotencyKey = quick ? "owner_"+body.snapshot : safeText(request.headers.get("Idempotency-Key") || body.idempotency_key, 180);
  const operatorContext = parseOperatorPaymentContext(body);
  if (!new Set(["approve", "issue", "reject"]).has(decision)) throw httpError(400, "invalid_review_decision");
  if (!proofId) throw httpError(400, "proof_id_required");
  if (reason.length < 5) throw httpError(400, "admin_reason_required");
  if (!idempotencyKey) throw httpError(400, "idempotency_key_required");

  const previous = await findReviewAudit(env, idempotencyKey);
  if (previous) {
    if (previous.proof_id !== proofId || previous.decision !== decision) throw httpError(409, "payment_review_idempotency_conflict");
    if (previous.ok && previous.decision === "approve" && previous.money_truth_changed && previous.session_id) {
      previous.job_link_dispatch = await dispatchApprovedJobLinks(env, previous)
        .catch(() => ({ status: "failed", dispatched: false, retry_queued: false }));
    }
    if (previous.ok && previous.decision === "approve" && previous.money_truth_changed) {
      previous.membership_line_notice = await notifyMembershipApproved(env, previous);
    }
    // The money is recorded but the rights were not written. Payments repeats only the missing part.
    if (previous.ok && previous.decision === "approve" && previous.money_truth_changed && previous.payment_stage === "membership"
      && previous.membership_write_through?.status === "failed") {
      const proof = await requireReceiptProof(env, proofId);
      const approval = await buildApprovalContext(env, proof, safeQueueItem(proof), actor, {}, { rightsRetry: true });
      const response = await sendReviewedProofToPayments(env, { ...approval, known_customer_checked: true, ended_price_checked: true, ...(previous.membership_last_day ? { membership_last_day: previous.membership_last_day } : {}),
        proof_id: proofId, evidence_record_id: proof.id, review_reason: "Retry membership rights for a recorded payment", review_actor: actor.id });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result?.ok === true) Object.assign(previous, { rights_retried: true, entitlement_materialized: result.entitlement_materialized === true,
        membership_write_through: safeMembershipWriteThrough(result.membership_write_through), manual_membership_review_required: result.manual_membership_review_required === true });
    }
    // Otherwise replaying a review recovers notification delivery only, never settlement.
    previous.money_truth_already_changed = previous.money_truth_changed;
    previous.money_truth_changed = false;
    return json(previous, 200);
  }

  const proof = await requireReceiptProof(env, proofId);
  if (!proof) throw httpError(404, "payment_proof_not_found");
  const item = safeQueueItem(proof);
  if (!item || item.historical_backfill) throw httpError(409, "historical_proof_requires_historical_backfill_review");
  if (!item.reviewable) throw httpError(409, "payment_proof_not_reviewable");
  if (decision === "approve" && bindingNote(proof.fields?.note).session_binding?.duplicate_of) throw httpError(409, "proof_already_received_duplicate_evidence");

  if (decision === "issue" || decision === "reject") {
    const audit = await writeAudit(env, {
      actor,
      decision,
      proof_id: proofId,
      proof_record_id: proof.id,
      idempotency_key: idempotencyKey,
      reason,
      result: "success",
      authority: "admin-worker",
      operator_context: hasOperatorPaymentContext(operatorContext) ? operatorPaymentContextForAudit(operatorContext) : null,
    });
    return json({
      ok: true,
      decision,
      proof_id: proofId,
      audit_event_id: audit.event_id,
      authority: "admin-worker",
      money_truth_changed: false,
    });
  }

  let approval, term = {};
  let repeatedSlipChecked = false, reserved = [];
  if (quick) {
    const plan = await ownerReviewPlan(env, actor, proof, item, body.selection);
    if (plan.summary.snapshot !== body.snapshot) throw httpError(409, "owner_snapshot_changed");
    approval = plan.approval;
    // A bank credit has no person at the screen, so it keeps the calculated day.
    if (!bankCredit) term = reviewedTerm(body, approval);
    reserved = await reserveOwnerReceipt(env, proof, approval, body.snapshot);
    if (plan.binding) {
      await bindProofSession({proof_id:proofId, session_id:approval.session_id, payment_stage:approval.payment_stage,
        expected_snapshot:plan.binding.snapshot, idempotency_key:"bind_"+body.snapshot,
        admin_reason:reason, evidence_checked:true}, actor, proofBindingDependencies(env, actor));
    }
  } else {
    approval = await buildApprovalContext(env, proof, item, actor, operatorContext);
    term = reviewedTerm(body, approval);
    // The one-tap owner path refuses every possible repeat in ownerReviewPlan.
    repeatedSlipChecked = body.repeated_slip_checked === true;
    if (!repeatedSlipChecked && await slipUsedForAnotherPayment(env, proof, approval.payment_ref)) {
      throw httpError(409, "slip_used_for_another_payment_review_required");
    }
  }
  if (approval.complete_manual_evidence && !approval.settles_bill) {
    await saveEvidenceCorrection(new Request(request.url, { method: "POST", headers: { "Idempotency-Key": await internalEvidenceReference(`review:${proofId}:${idempotencyKey}`) } }), env, actor, {
      proof_id: proofId, payment_ref: "", amount_thb: approval.amount_thb,
      paid_at: approval.manual_paid_at, evidence_checked: true,
      admin_reason: reason.length >= 10 ? reason : `Owner reviewed original slip: ${reason}`,
      expected: { payment_ref: "", amount_thb: approval.amount_thb, paid_at: slipTransferAt(proof.fields, parseNote(proof.fields?.note)) },
    }, approval.payment_ref);
  }
  if (approval.settles_bill && !(quick && body.selection)) {
    const note = parseNote(proof.fields?.note);
    await proofBindingDependencies(env, actor).patch(proof.id, { payment: [approval.settles_bill.payment_record_id], payment_ref: approval.payment_ref,
      note: JSON.stringify({ ...note, ...(Object.keys(note).length ? {} : { original_note: proof.fields?.note }), settles_bill: approval.settles_bill }) });
  }
  // The reviewer saw the "may be an earlier member" stop and chose to continue.
  const knownCustomerChecked = body.known_customer_checked === true && approval.context_source === "liff_line_member_binding";
  // Same for the "transferred after this price ended" stop.
  const endedPriceChecked = body.ended_price_checked === true && approval.payment_stage === "membership";
  const paymentsResponse = await sendReviewedProofToPayments(env, {
    ...approval,
    ...(knownCustomerChecked ? { known_customer_checked: true } : {}),
    ...(endedPriceChecked ? { ended_price_checked: true } : {}),
    ...term,
    proof_id: proofId,
    evidence_record_id: proof.id,
    review_reason: reason,
    review_actor: actor.id,
  });
  const payload = await paymentsResponse.json().catch(() => ({}));
  if (!paymentsResponse.ok || payload?.ok !== true) {
    if (quick && paymentsResponse.status === 409 && PAYMENT_CHECKS.has(payload?.error)) await releaseOwnerReceipt(env, reserved, body.snapshot);
    throw httpError(paymentsResponse.status >= 400 ? paymentsResponse.status : 502, safeCode(payload?.error || "payments_worker_review_failed"));
  }

  const audit = await writeAudit(env, {
    actor,
    decision,
    proof_id: proofId,
    proof_record_id: proof.id,
    idempotency_key: idempotencyKey,
    reason: [reason, knownCustomerChecked && "known_customer_checked", endedPriceChecked && "ended_price_checked", repeatedSlipChecked && "repeated_slip_checked", term.membership_last_day && `membership_last_day=${term.membership_last_day}`, term.membership_no_rights_checked && "membership_no_rights_checked"].filter(Boolean).join(" · "),
    result: "success",
    authority: "payments-worker",
    payment_ref: approval.payment_ref,
    session_id: approval.session_id,
    amount_thb: approval.amount_thb,
    payment_stage: approval.payment_stage,
    context_source: approval.context_source,
    renewal_session_id: approval.renewal_session_id,
    operator_context: approval.operator_context || null,
    membership_write_through: safeMembershipWriteThrough(payload.membership_write_through),
    membership_last_day: term.membership_last_day,
    manual_membership_review_required: payload.manual_membership_review_required === true,
    deposit_review: approval.deposit_review,
  }).then((value) => ({ ...value, ok: true })).catch((error) => ({
    ok: false,
    event_id: "",
    error: safeCode(error?.message || error || "payment_review_audit_write_failed"),
  }));

  // A day the reviewer set is final; the calculated one may still receive its scheduled bonus.
  const careBack = payload.membership_write_through?.calculated_expire_at ? {} : await dispatchCareBackRenewal(env.PREMIUM90_RENEWALS, approval, payload, audit);
  let jobLinkDispatch = { status: "not_applicable", dispatched: false };
  try {
    jobLinkDispatch = await dispatchApprovedJobLinks(env, {
      session_id: approval.session_id,
      payment_stage: approval.payment_stage,
      payment_ref: approval.payment_ref,
    });
  } catch (error) {
    jobLinkDispatch = {
      status: "failed",
      dispatched: false,
      error: safeCode(error?.message || error || "job_link_dispatch_failed"),
    };
  }

  const membershipLineNotice = await notifyMembershipApproved(env, approval);

  return json({
    ok: true,
    decision: "approve",
    proof_id: proofId,
    audit_event_id: audit.event_id || null,
    ...careBack,
    audit_write_failed: audit.ok === false,
    manual_audit_required: audit.ok === false,
    authority: "payments-worker",
    payment_ref: safeText(payload.payment_ref || approval.payment_ref, 180),
    payment_stage: safeCode(payload.payment_stage || payload.stage || approval.payment_stage),
    context_source: approval.context_source || "canonical_payment",
    operator_context_applied: approval.context_source === "owner_context_match" || approval.context_source === "canonical_payment_owner_enriched",
    recovery_context: approval.context_source === "liff_renewal_recovery",
    duplicate: payload.duplicate === true,
    entitlement_materialized: payload.entitlement_materialized === true,
    manual_membership_review_required: payload.manual_membership_review_required === true,
    membership_expire_at: isoOrText(payload.membership_expire_at) || null,
    membership_write_through: safeMembershipWriteThrough(payload.membership_write_through),
    money_truth_changed: true,
    deposit_review: approval.deposit_review,
    job_link_dispatch: jobLinkDispatch,
    membership_line_notice: membershipLineNotice,
  });
}

// One transfer can pay one bill. The same picture or bank transaction on another
// bill needs a person. A failed check does not block; the reviewer still compares
// the slip with the bank, as before.
async function slipUsedForAnotherPayment(env, proof, paymentRef) {
  const check = await inspectPaymentProof(env, proof);
  const repeats = (check.matches || []).filter((match) =>
    match.basis === "same_image_sha256" || (match.basis === "same_bank_transaction" && !match.conflict));
  for (const match of repeats) {
    const other = await loadProof(env, match.proof_id);
    const otherRef = safeText(other?.fields?.payment_ref || other?.fields?.transaction_ref, 180);
    if (otherRef && otherRef !== paymentRef) return true;
  }
  return false;
}

const CLOSED_BILL = new Set(["cancelled", "canceled", "rejected", "void", "refunded", "reversed"]);

async function buildApprovalContext(env, proof, item, actor, operatorContext = {}, { rightsRetry = false } = {}) {
  const fields = proof.fields || {};
  let paymentRef = safeText(fields.payment_ref || fields.transaction_ref, 180);
  const amountThb = positiveAmount(fields.amount_thb ?? fields.amount ?? fields.total_thb);
  const completeManualEvidence = !paymentRef;
  const manualPaidAt = transferTimestamp(slipTransferAt(fields, parseNote(fields.note)));
  if (completeManualEvidence) {
    if (!RECOVERY_APPROVER_ROLES.has(actor.role)) throw httpError(403, "evidence_correction_forbidden");
    if (!manualPaidAt) throw httpError(409, "payment_proof_datetime_missing");
    if (!operatorContext.payment_stage) throw httpError(409, "operator_context_payment_stage_required");
    paymentRef = await internalEvidenceReference(item.proof_id);
  }
  if (amountThb == null) throw httpError(409, "payment_proof_amount_missing");

  const linkedPayment = linkedRecordId(fields.payment || fields.Payment || fields["Payment"]);
  let paymentRecord = null;
  if (linkedPayment) paymentRecord = await airtableGet(env, paymentsTable(env), linkedPayment).catch(() => null);
  if (!paymentRecord) paymentRecord = await findPaymentByRef(env, paymentRef);

  let settlesBill = null;
  // The reviewer named the job. A transfer that arrived in LINE settles the bill that job was sent.
  if (!paymentRecord && operatorContext.session_id && ["deposit", "final", "full"].includes(operatorContext.payment_stage)) {
    const deps = proofBindingDependencies(env, actor);
    const session = await deps.loadSession(operatorContext.session_id), f = session?.fields;
    const owners = linkedRecordIds(fields.Client || fields.client), jobOwners = linkedRecordIds(f?.Client);
    if (f && jobOwners.length === 1 && owners.every(id => id === jobOwners[0])) {
      const bill = openJobBill(calculateVerifiedSessionBalance({ ...session, fields: { ...f, amount_thb: f.amount_thb ?? f["Total Amount"] } },
        await deps.loadPayments(operatorContext.session_id), env), operatorContext.payment_stage, amountThb, jobOwners[0]);
      if (bill) {
        settlesBill = { payment_record_id: bill.id, payment_ref: bill.ref, bank_reference: safeText(fields.payment_ref, 180) || null };
        paymentRef = bill.ref;
        paymentRecord = { ...bill.record, fields: { ...bill.record.fields, payment_stage: operatorContext.payment_stage, payment_type: operatorContext.payment_stage,
          ...(bill.stage === operatorContext.payment_stage ? {} : { Amount: amountThb, amount_thb: amountThb }) } };
      }
    }
  }

  // A sign-up or renewal transfer that arrived in LINE settles the bill that LINE login opened.
  // The amount, package, record and account are checked below like any other bill.
  if (!paymentRecord && awaitsBill(fields)) {
    const membership = (await liffMembershipBills([proof], { list: (table, params) => airtableList(env, table, params),
      paymentsTable: paymentsTable(env), liffTable: liffRenewalTable(env) })).get(proof.id);
    if (membership) {
      const b = membership.bill.fields, ref = safeText(b["Payment Reference"] || b.payment_ref, 180);
      if (!["pending", ""].includes(safeCode(b["Payment Status"]))) throw httpError(409, "payment_not_pending");
      settlesBill = { payment_record_id: membership.bill.id, payment_ref: ref, bank_reference: safeText(fields.payment_ref, 180) || null };
      paymentRef = ref;
      paymentRecord = membership.bill;
    }
  }

  let paymentFields = paymentRecord?.fields || null;
  if (completeManualEvidence && paymentFields) paymentRef = safeText(paymentFields.payment_ref || paymentFields["Payment Reference"], 180) || paymentRef;
  let contextSource = "canonical_payment";
  let renewalSessionId = "";
  let operatorContextAudit = hasOperatorPaymentContext(operatorContext) ? operatorPaymentContextForAudit(operatorContext) : null;

  if (paymentFields && hasOperatorPaymentContext(operatorContext)) {
    paymentFields = mergeOperatorPaymentContext(paymentFields, operatorContext);
    contextSource = "canonical_payment_owner_enriched";
  }

  if (!paymentFields) {
    const recovery = await buildLinkedRenewalRecoveryContext(env, proof, item, actor, { paymentRef, amountThb });
    if (recovery) {
      paymentFields = hasOperatorPaymentContext(operatorContext)
        ? mergeOperatorPaymentContext(recovery.payment_fields, operatorContext)
        : recovery.payment_fields;
      contextSource = recovery.context_source;
      renewalSessionId = recovery.renewal_session_id;
    } else {
      const ownerContext = await resolveOperatorPaymentContext(env, operatorContext, {
        payment_ref: paymentRef,
        amount_thb: amountThb,
      });
      if (!ownerContext) throw httpError(409, "canonical_payment_context_missing");
      paymentFields = ownerContext.payment_fields;
      contextSource = ownerContext.context_source;
      operatorContextAudit = ownerContext.operator_context;
    }
  }

  // The list already shows these as not approvable. Refuse them here as well.
  if (!rightsRetry && CLOSED_BILL.has(safeCode(paymentRecord?.fields?.["Payment Status"]))) throw httpError(409, "payment_not_pending");
  const expectedRef = safeText(paymentFields.payment_ref || paymentFields["Payment Reference"], 180);
  const expectedAmount = positiveAmount(paymentFields.amount_thb ?? paymentFields.amount ?? paymentFields["Amount"]);
  const paymentStage = normalizeStage(
    paymentFields.payment_stage || paymentFields.payment_type || fields.payment_stage || fields.payment_type || item.payment_stage || ""
  );
  const sessionId = safeText(paymentFields.session_id || fields.session_id || item.session_id, 180);
  if (expectedRef && expectedRef !== paymentRef) throw httpError(409, "canonical_payment_reference_mismatch");
  if (expectedAmount != null && Math.abs(expectedAmount - amountThb) > 0.009 && paymentStage !== "deposit") {
    throw httpError(409, "canonical_payment_amount_mismatch");
  }
  let memberEmail = normalizeEmail(paymentFields.member_email || paymentFields["Member Email"] || fields.member_email || item.member_email);
  const packageCode = canonicalPackageCode(paymentFields.package_code || paymentFields["Package Code"] || fields.package_code);
  let redCardMember = null;
  let lineBinding = null;
  const originalPayment = paymentRecord?.fields || {};
  const originalLinks = linkedRecordIds(originalPayment.Member || originalPayment.member);
  if (paymentStage === "membership" && packageCode === "red_card" && RED_CARD_SESSION.test(sessionId)
    && (originalLinks.length || String(originalPayment.Notes || "").includes(RED_CARD_CHECKOUT_MARKER))) {
    if (originalLinks.length !== 1 || !AIRTABLE_RECORD.test(originalLinks[0])) throw httpError(409, "red_card_order_member_link_invalid");
    const row = await airtableGet(env, membersTable(env), originalLinks[0]);
    const stableId = safeText(row.fields?.member_id, 120);
    const canonicalEmail = memberEmailFromRedCardOrder(row.fields);
    if (row.id !== originalLinks[0] || !stableId || !canonicalEmail) throw httpError(409, "canonical_member_context_missing");
    if (memberEmail && memberEmail !== canonicalEmail) throw httpError(409, "canonical_member_email_mismatch");
    redCardMember = { member_record_id: row.id, member_id: stableId };
    memberEmail = canonicalEmail;
  }
  if (paymentStage === "membership" && !memberEmail && paymentRecord) {
    const renewalIds = uniqueStrings(linkedRecordIds(fields["MMD — LIFF Renewal Sessions"]));
    if (renewalIds.length > 1) throw httpError(409, "liff_renewal_context_ambiguous");
    if (renewalIds.length === 1) {
      const renewal = await airtableGet(env, liffRenewalTable(env), renewalIds[0]);
      const rf = renewal.fields || {};
      if (!sessionId || ![rf.renewal_session_id, rf.payment_intent_session_id].includes(sessionId)) throw httpError(409, "liff_renewal_session_mismatch");
      if (RECOVERY_BLOCKED_STATES.has(safeCode(rf.renewal_flow_status))) throw httpError(409, "liff_renewal_context_not_approvable");
      if (!packageCode || canonicalPackageCode(liffPaidPackage(rf)) !== packageCode) throw httpError(409, "liff_renewal_package_mismatch");
      if (positiveAmount(rf.renewal_amount_thb) !== amountThb) throw httpError(409, "liff_renewal_amount_mismatch");
      const lineUserId = canonicalLineUserId(rf.line_user_id);
      if (!lineUserId) throw httpError(409, "canonical_member_context_missing");
      const members = await airtableList(env, membersTable(env), {
        filterByFormula: `{line_id}='${formulaValue(lineUserId)}'`, maxRecords: 3,
      });
      // A verified LINE signup has no Members row yet. payments-worker re-checks
      // the session and creates it; it stays refused unless both flags are on.
      const lineBindingOn = clean(env.MEMBERSHIP_LINE_BINDING_ENABLED).toLowerCase() === "true" && (["standard", "premium", "mmd_member", "elite"].includes(packageCode) || publicRenewalPackage(sessionId) === packageCode);
      const firstSignup = lineBindingOn && members.length === 0 && safeCode(rf.liff_intent) === "signup"
        && !linkedRecordIds(fields.member || fields.Member).length;
      if (!firstSignup && members.length !== 1) throw httpError(409, members.length ? "canonical_member_context_ambiguous" : "canonical_member_context_missing");
      const linkedMembers = uniqueStrings(linkedRecordIds(fields.member || fields.Member));
      if (linkedMembers.some(id => id !== members[0]?.id)) throw httpError(409, "canonical_member_context_ambiguous");
      const memberFields = members[0]?.fields || {};
      memberEmail = normalizeEmail(memberFields["Contact Email"] || memberFields.email || memberFields.member_email);
      renewalSessionId = safeText(rf.renewal_session_id, 180);
      // Red Card rights are written only to the member this LINE account belongs to.
      if (memberEmail && publicRenewalPackage(sessionId) === "red_card") {
        redCardMember = { member_record_id: members[0].id, member_id: safeText(memberFields.member_id, 120) };
      }
      if (lineBindingOn && !memberEmail) {
        lineBinding = { renewal_record_id: renewal.id };
        contextSource = "liff_line_member_binding";
      }
    }
  }
  if (["deposit", "final", "tips", "full"].includes(paymentStage) && !sessionId) {
    throw httpError(409, "canonical_session_context_missing");
  }

  let depositReview = null;
  if (["deposit", "final", "full"].includes(paymentStage)) {
    const session = await findSessionBySessionId(env, sessionId);
    if (CLOSED_BILL.has(safeCode(session?.fields?.["Session Status"]))) throw httpError(409, "session_cancelled");
  }
  if (paymentStage === "deposit") {
    const session = await findSessionBySessionId(env, sessionId);
    if (!session) throw httpError(409, "canonical_session_context_missing");
    const serviceTotalThb = positiveAmount(
      session.fields?.amount_thb ??
      session.fields?.Amount ??
      session.fields?.["Amount"]
    );
    if (serviceTotalThb == null) throw httpError(409, "canonical_service_amount_missing");
    if (amountThb - serviceTotalThb > 0.009) throw httpError(409, "deposit_exceeds_service_total");
    const { percent: standardPercent, minimum_thb: minimumThb } = jobDepositStandard(serviceTotalThb, session.fields?.note, session.fields?.notes);
    const receivedPercent = Number(((amountThb / serviceTotalThb) * 100).toFixed(2));
    depositReview = {
      policy: `soft_minimum_${standardPercent}_owner_review`,
      service_total_thb: serviceTotalThb,
      standard_minimum_percent: standardPercent,
      standard_minimum_thb: minimumThb,
      received_thb: amountThb,
      received_percent: receivedPercent,
      shortfall_thb: Math.max(0, minimumThb - amountThb),
      under_standard: amountThb < minimumThb,
      amount_differs_from_intent: expectedAmount != null && Math.abs(expectedAmount - amountThb) > 0.009,
      full_amount_received: amountThb >= serviceTotalThb,
    };
  }

  if (paymentStage === "membership" && !memberEmail && !lineBinding) throw httpError(409, "canonical_member_context_missing");
  if (paymentStage === "membership" && !packageCode) throw httpError(409, "canonical_package_context_missing");

  return {
    complete_manual_evidence: completeManualEvidence,
    ...(settlesBill ? { settles_bill: settlesBill } : {}),
    manual_paid_at: manualPaidAt,
    source: "payment_review_console",
    decision: "approved",
    payment_ref: paymentRef,
    amount_thb: amountThb,
    payment_stage: paymentStage,
    session_id: sessionId || null,
    member_email: memberEmail || null,
    ...(redCardMember || {}),
    ...(lineBinding || {}),
    package_code: packageCode || null,
    payment_method: customerSelectedMethod(fields) || safeText(paymentFields["Payment Method"] || paymentFields.payment_method || fields.payment_method, 80) || "",
    context_source: contextSource,
    renewal_session_id: renewalSessionId || null,
    operator_context: operatorContextAudit,
    deposit_review: depositReview,
  };
}

async function buildLinkedRenewalRecoveryContext(env, proof, item, actor, { paymentRef, amountThb }) {
  const fields = proof?.fields || {};
  const renewalIds = uniqueStrings(linkedRecordIds(
    fields["MMD — LIFF Renewal Sessions"] ||
    fields["LIFF Renewal Session"] ||
    fields["MMD — LIFF Renewal Session"] ||
    fields.liff_renewal_session
  ));
  if (!renewalIds.length) return null;
  if (renewalIds.length !== 1) throw httpError(409, "liff_renewal_context_ambiguous");
  if (!RECOVERY_APPROVER_ROLES.has(safeCode(actor?.role))) throw httpError(403, "manual_recovery_requires_owner_admin");

  const channel = safeCode(fields.channel || fields.source || item?.channel || "");
  if (!RECOVERY_CHANNELS.has(channel)) throw httpError(409, "manual_recovery_channel_not_allowed");

  const renewal = await airtableGet(env, liffRenewalTable(env), renewalIds[0]);
  const renewalFields = renewal?.fields || {};
  const renewalState = safeCode(renewalFields.renewal_flow_status || renewalFields.status || "");
  if (RECOVERY_BLOCKED_STATES.has(renewalState)) throw httpError(409, "liff_renewal_context_not_approvable");

  const renewalAmount = positiveAmount(renewalFields.renewal_amount_thb ?? renewalFields.amount_thb);
  if (renewalAmount != null && Math.abs(renewalAmount - amountThb) > 0.009) {
    throw httpError(409, "liff_renewal_amount_mismatch");
  }

  const identity = await resolveRecoveryMemberIdentity(env, fields, renewalFields);
  if (!identity?.member?.id || !identity.email) throw httpError(409, "canonical_member_context_missing");

  const packageCode = canonicalPackageCode(
    renewalFields.requested_package ||
    renewalFields.package_code ||
    identity.package_code ||
    identity.member.fields?.["Membership Tier"] ||
    identity.member.fields?.membership_tier
  );
  if (!packageCode) throw httpError(409, "canonical_package_context_missing");

  const renewalSessionId = safeText(renewalFields.renewal_session_id || renewalFields.payment_intent_session_id, 180);
  return {
    context_source: "liff_renewal_recovery",
    renewal_session_id: renewalSessionId,
    payment_fields: {
      payment_ref: paymentRef,
      amount_thb: amountThb,
      payment_stage: "membership",
      payment_type: "membership",
      member_email: identity.email,
      package_code: packageCode,
      payment_method: "promptpay",
    },
  };
}

async function resolveRecoveryMemberIdentity(env, proofFields, renewalFields) {
  const directMemberIds = uniqueStrings([
    ...linkedRecordIds(proofFields.member || proofFields.Member),
    ...linkedRecordIds(renewalFields.member || renewalFields.Member),
  ]);
  if (directMemberIds.length > 1) throw httpError(409, "canonical_member_context_ambiguous");
  if (directMemberIds.length === 1) {
    const member = await airtableGet(env, membersTable(env), directMemberIds[0]);
    const email = memberEmail(member?.fields);
    if (email) return { member, email, package_code: memberPackage(member?.fields) };
  }

  const entitlementIds = uniqueStrings([
    ...linkedRecordIds(renewalFields["Member Entitlement"] || renewalFields["MMD — Member Entitlements"]),
    ...linkedRecordIds(proofFields["Member Entitlement"] || proofFields["MMD — Member Entitlements"]),
  ]);
  if (entitlementIds.length > 1) throw httpError(409, "canonical_member_context_ambiguous");
  if (entitlementIds.length === 1) {
    const entitlement = await airtableGet(env, entitlementsTable(env), entitlementIds[0]);
    const resolved = await resolveMemberFromEntitlementRows(env, [entitlement]);
    if (resolved) return resolved;
  }

  const memberId = safeText(renewalFields.member_id_canonical, 120);
  if (memberId) {
    const member = await findMemberByMemberId(env, memberId);
    if (member) {
      const email = memberEmail(member.fields);
      if (email) return { member, email, package_code: memberPackage(member.fields) };
    }
  }

  const clientIds = uniqueStrings([
    ...linkedRecordIds(renewalFields.Client || renewalFields.client),
    ...linkedRecordIds(proofFields.Client || proofFields.client),
  ]);
  if (clientIds.length > 1) throw httpError(409, "canonical_client_context_ambiguous");
  if (clientIds.length === 1) {
    const client = await airtableGet(env, clientsTable(env), clientIds[0]);
    const email = clientEmail(client?.fields);
    if (email) {
      const member = await findMemberByEmail(env, email);
      if (member) return { member, email: memberEmail(member.fields) || email, package_code: memberPackage(member.fields) };
    }
  }

  const lineUserId = canonicalLineUserId(renewalFields.line_user_id) || manualRecoveryLineUserId(proofFields.note);
  if (!lineUserId) return null;


  const entitlementRows = await airtableList(env, entitlementsTable(env), {
    filterByFormula: `{line_user_id}='${formulaValue(lineUserId)}'`,
    maxRecords: 20,
  }).catch((error) => {
    if (Number(error?.status) === 422) return [];
    throw error;
  });
  const entitlementIdentity = await resolveMemberFromEntitlementRows(env, entitlementRows);
  if (entitlementIdentity) return entitlementIdentity;

  const clientRows = await airtableList(env, clientsTable(env), {
    filterByFormula: `{line_user_id}='${formulaValue(lineUserId)}'`,
    maxRecords: 3,
  });
  if (clientRows.length > 1) throw httpError(409, "canonical_client_context_ambiguous");
  if (clientRows.length === 1) {
    const email = clientEmail(clientRows[0].fields);
    if (email) {
      const member = await findMemberByEmail(env, email);
      if (member) return { member, email: memberEmail(member.fields) || email, package_code: memberPackage(member.fields) };
    }
  }

  return null;
}

async function resolveMemberFromEntitlementRows(env, rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const emails = uniqueStrings(rows.map((row) => normalizeEmail(row?.fields?.member_email)).filter(Boolean));
  const memberIds = uniqueStrings(rows.flatMap((row) => linkedRecordIds(row?.fields?.member)));
  const packages = uniqueStrings(rows.map((row) => canonicalPackageCode(row?.fields?.package_code)).filter(Boolean));
  if (emails.length > 1 || memberIds.length > 1) throw httpError(409, "canonical_member_context_ambiguous");

  let member = null;
  if (memberIds.length === 1) member = await airtableGet(env, membersTable(env), memberIds[0]);
  if (!member && emails.length === 1) member = await findMemberByEmail(env, emails[0]);
  if (!member) return null;

  const canonicalEmail = memberEmail(member.fields) || emails[0] || "";
  if (!canonicalEmail) return null;
  if (emails.length === 1 && normalizeEmail(emails[0]) !== normalizeEmail(canonicalEmail)) {
    throw httpError(409, "canonical_member_email_mismatch");
  }

  return {
    member,
    email: canonicalEmail,
    package_code: packages.length === 1 ? packages[0] : memberPackage(member.fields),
  };
}

async function findMemberByMemberId(env, memberId) {
  const records = await airtableList(env, membersTable(env), {
    filterByFormula: `{member_id}='${formulaValue(memberId)}'`,
    maxRecords: 2,
  });
  if (records.length > 1) throw httpError(409, "canonical_member_context_ambiguous");
  return records[0] || null;
}

async function findMemberByEmail(env, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  for (const field of ["Contact Email", "email"]) {
    try {
      const records = await airtableList(env, membersTable(env), {
        filterByFormula: `LOWER({${field}})='${formulaValue(normalized)}'`,
        maxRecords: 2,
      });
      if (records.length > 1) throw httpError(409, "canonical_member_context_ambiguous");
      if (records[0]) return records[0];
    } catch (error) {
      if (Number(error?.status) === 409) throw error;
      if (Number(error?.status) !== 422) throw error;
    }
  }
  return null;
}

async function sendReviewedProofToPayments(env, body) {
  const token = clean(env.AUTH_SERVICE_ADMIN_TO_PAYMENTS);
  if (!token) throw httpError(503, "payments_worker_service_auth_missing");
  const init = {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  if (typeof env.PAYMENTS_WORKER?.fetch === "function") {
    return env.PAYMENTS_WORKER.fetch(new Request("https://sigil.mmdbkk.com/v1/internal/payments/reviewed-proof", init));
  }
  const base = clean(env.PAYMENTS_BASE_URL).replace(/\/+$/, "");
  if (!base) throw httpError(503, "payments_worker_base_url_missing");
  return fetch(`${base}/v1/internal/payments/reviewed-proof`, init);
}

function safeQueueItem(record) {
  const fields = record?.fields || {};
  const proofId = safeText(fields.proof_id, 120);
  if (!proofId) return null;
  const note = parseNote(fields.note);
  const historical = note.schema === HISTORICAL_SCHEMA;
  const status = safeCode(fields.status || fields.verification_status || fields.payment_status || "pending");
  const reviewable = !historical && (REVIEWABLE_STATES.has(status) || (!status && !historical));
  const paymentRef = safeText(fields.payment_ref || fields.transaction_ref, 180);
  const amountThb = positiveAmount(fields.amount_thb ?? fields.amount ?? fields.total_thb);
  const renewalIds = linkedRecordIds(
    fields["MMD — LIFF Renewal Sessions"] ||
    fields["LIFF Renewal Session"] ||
    fields["MMD — LIFF Renewal Session"] ||
    fields.liff_renewal_session
  );
  const previewUrl = internalEvidenceUrl(proofId, note) || evidenceUrl(fields);
  const sourceContext = safeCode(note.source_context || note.source_type || note.schema || "");
  const extraction = note.extraction && typeof note.extraction === "object" && !Array.isArray(note.extraction) ? note.extraction : {};
  const extractionMethod = safeCode(extraction.method || extraction.extraction_method || note.extraction_method || "");
  const extractionError = safeCode(extraction.error || extraction.extraction_error || note.extraction_error || "");
  const extractionConfidence = confidenceOrNull(extraction.confidence ?? extraction.confidence_score ?? note.extraction_confidence);
  const contextIssues = [];
  if (!previewUrl) contextIssues.push("evidence_preview_missing");
  if (amountThb == null) contextIssues.push("amount_not_extracted");
  if (!paymentRef && !transferTimestamp(slipTransferAt(fields, note))) contextIssues.push("transfer_datetime_missing");
  const linkedPaymentPresent = Boolean(linkedRecordId(fields.payment || fields.Payment || fields["Payment"]));
  const linkedSessionPresent = Boolean(linkedRecordId(fields.session || fields.Session || fields["Session"]));
  const linkedRenewalPresent = renewalIds.length === 1;
  const linkedMemberPresent = Boolean(linkedRecordId(fields.member || fields.Member));
  const storedIntelligence = note.payment_intelligence && typeof note.payment_intelligence === "object" ? note.payment_intelligence : null;
  const paymentIntelligence = storedIntelligence || inferMembershipPayment({
    amount_thb: amountThb, linked_member: linkedMemberPresent, linked_renewal: linkedRenewalPresent,
    package_code: fields.package_code, source_context: sourceContext,
  });
  if (!(linkedPaymentPresent || linkedSessionPresent || linkedRenewalPresent || linkedMemberPresent)) contextIssues.push("customer_or_job_not_linked");
  return {
    proof_id: proofId,
    proof_record_id: safeText(record.id, 120),
    client_record_id: linkedRecordIds(fields.client || fields.Client).length === 1 ? linkedRecordId(fields.client || fields.Client) : null,
    customer_name: safeText(note.sender_display_name || fields.client_name || fields.member_name, 180),
    payer_name: safeText(fields.payer_name || fields.member_name || fields.client_name || fields.name, 180),
    payment_ref: paymentRef,
    evidence_amount_thb: amountThb,
    status: status || "pending",
    channel: safeCode(fields.channel || fields.source || ""),
    ...(note.schema === "mmd_admin_slip_upload_v1" && ["line_ofc", "cdm_paper"].includes(note.source_channel) ? { source_channel: note.source_channel } : {}),
    paid_at: slipTransferAt(fields, note) || null,
    bank_reference_optional: true,
    reference_kind: note.manual_evidence_review?.reference_kind || null,
    created_at: isoOrText(fields.created_at || fields["Created At"] || fields.createdTime || record.createdTime),
    session_id: safeText(fields.session_id || (linkedRecordIds(fields.session).includes(note.session_binding?.session_record_id) ? note.session_binding?.session_id : ""), 180),
    ...(note.transfer_split ? { transfer_split: { part: note.transfer_split.part, total_thb: note.transfer_split.total_thb } } : {}),
    session_binding: note.session_binding ? {bound: true, duplicate_of_proof_id: note.session_binding.duplicate_of?.proof_id || null} : null,
    member_email: normalizeEmail(fields.member_email || fields.email),
    payment_stage: safeCode(fields.payment_stage || fields.payment_type || note.session_binding?.payment_stage || paymentIntelligence?.inferred_stage || ""),
    line_receipt_purpose: fields.channel === "line_ofc" ? safeCode(note.line_receipt_purpose) : "",
    tracking_kind: paymentTrackingKind(paymentIntelligence),
    payment_intelligence: paymentIntelligence,
    inferred_label: paymentInferenceLabel(paymentIntelligence),
    inferred_intent: safeCode(paymentIntelligence?.inferred_intent || ""),
    inferred_package_code: safeCode(paymentIntelligence?.inferred_package_code || ""),
    match_confidence: confidenceOrNull(paymentIntelligence?.confidence),
    identity_state: safeCode(paymentIntelligence?.identity_state || (linkedMemberPresent ? "canonical_member_linked" : "")),
    pending_member_profile: paymentIntelligence?.pending_member_profile === true,
    evidence_preview_url: previewUrl,
    has_private_image: Boolean(internalEvidenceUrl(proofId, note)),
    recorded_purpose: new Map([["สมัครสมาชิก","signup"],["ต่ออายุสมาชิก","renewal"],["จอง","deposit"],["จบงาน","final"],["ทิปส์","other"]]).get(fields["ประเภทหลักฐาน"]) || "",
    ...(/^OWNER-LINE-\d{8}-[A-F0-9]{12}$/.test(proofId) && note.source_type === "owner_review" && /^line_[0-9a-f]{24}$/.test(note.source_ref) && /^[0-9a-f]{64}$/.test(note.evidence_sha256) && note.evidence_sha256.slice(0,12).toUpperCase() === proofId.slice(-12)
      ? { held_reference: note.source_ref, review_hint: safeText(note.review_summary_th, 180) } : {}),
    evidence_type: /\.pdf$/i.test(note.r2_key || "") ? "pdf" : "image",
    source_context: sourceContext,
    extraction_method: extractionMethod || "not_run",
    extraction_confidence: extractionConfidence,
    extraction_error: extractionError,
    context_issues: contextIssues,
    review_lane: contextIssues.length ? "needs_enrichment" : "owner_review",
    can_approve: contextIssues.length === 0 && !note.session_binding?.duplicate_of,
    reviewable,
    historical_backfill: historical,
    operator_context_supported: true,
    match_flags: {
      evidence_preview_present: Boolean(previewUrl),
      payment_ref_present: Boolean(paymentRef),
      amount_present: amountThb != null,
      linked_payment_present: linkedPaymentPresent,
      linked_session_present: linkedSessionPresent,
      linked_renewal_present: linkedRenewalPresent,
      linked_member_present: linkedMemberPresent,
    },
  };
}

async function loadProof(env, proofId) {
  const formula = `{proof_id}='${formulaValue(proofId)}'`;
  const records = await airtableList(env, paymentProofTable(env), { filterByFormula: formula, maxRecords: 2 });
  if (records.length > 1) throw httpError(409, "payment_proof_ambiguous");
  return records[0] || null;
}

async function findSessionBySessionId(env, sessionId) {
  const value = safeText(sessionId, 180);
  if (!value) return null;
  const table = discoveryTables(env).sessions;
  const records = await airtableList(env, table, {
    filterByFormula: `{session_id}='${formulaValue(value)}'`,
    maxRecords: 2,
  });
  if (records.length > 1) throw httpError(409, "canonical_session_context_ambiguous");
  return records[0] || null;
}

async function findPaymentByRef(env, paymentRef) {
  for (const field of ["payment_ref", "Payment Reference"]) {
    try {
      const records = await airtableList(env, paymentsTable(env), { filterByFormula: `{${field}}='${formulaValue(paymentRef)}'`, maxRecords: 2 });
      if (records.length > 1) throw httpError(409, "canonical_payment_ambiguous");
      if (records[0]) return records[0];
    } catch (error) {
      if (Number(error?.status) === 409) throw error;
    }
  }
  return null;
}

async function findReviewAudit(env, idempotencyKey) {
  const formula = `AND({Action}='${PAYMENT_REVIEW_ACTION}',{Source Ref}='${formulaValue(`payment-review:${idempotencyKey}`)}')`;
  const records = await airtableList(env, accessLogTable(env), { filterByFormula: formula, maxRecords: 2 });
  if (records.length > 1) throw httpError(409, "payment_review_idempotency_ambiguous");
  if (!records[0]) return null;
  const fields = records[0].fields || {};
  const after = parseJson(fields["After JSON"]);
  return {
    ok: safeCode(fields.Result) === "success",
    duplicate: true,
    idempotent: true,
    decision: safeCode(fields.Reason),
    proof_id: safeText(parseJson(fields["Before JSON"]).proof_id, 120),
    audit_event_id: safeText(fields["Event ID"], 180),
    authority: safeCode(after.authority || "payments-worker"),
    context_source: safeCode(after.context_source || ""),
    recovery_context: safeCode(after.context_source) === "liff_renewal_recovery",
    payment_stage: safeCode(after.payment_stage || ""),
    payment_ref: safeText(after.payment_ref || parseJson(fields["Before JSON"]).payment_ref, 180),
    session_id: safeText(after.session_id, 180),
    membership_write_through: safeMembershipWriteThrough(after.membership_write_through),
    membership_last_day: safeText(after.membership_last_day, 10) || undefined,
    manual_membership_review_required: after.manual_membership_review_required === true,
    money_truth_changed: after.money_truth_changed === true,
    deposit_review: after.deposit_review && typeof after.deposit_review === "object" ? after.deposit_review : null,
  };
}

async function writeAudit(env, input) {
  const eventId = `mmdpr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const fields = {
    Action: PAYMENT_REVIEW_ACTION,
    Target: "payment_proof",
    Result: input.result || "success",
    Reason: input.decision,
    "Event ID": eventId,
    "Created At (ISO)": new Date().toISOString(),
    "Source Ref": `payment-review:${input.idempotency_key}`,
    "Before JSON": boundedJson({
      proof_id: input.proof_id,
      proof_record_id: input.proof_record_id,
      admin_reason: input.reason,
      payment_ref: input.payment_ref || null,
      amount_thb: input.amount_thb ?? null,
      payment_stage: input.payment_stage || null,
      renewal_session_id: input.renewal_session_id || null,
      operator_context: input.operator_context || null,
    }),
    "After JSON": boundedJson({
      authority: input.authority || "payments-worker",
      context_source: input.context_source || "",
      session_id: input.session_id || null,
      payment_ref: input.payment_ref || null,
      payment_stage: input.payment_stage || null,
      membership_write_through: input.membership_write_through || null,
      ...(input.membership_last_day ? { membership_last_day: input.membership_last_day } : {}),
      manual_membership_review_required: input.manual_membership_review_required === true,
      deposit_review: input.deposit_review || null,
      money_truth_changed: input.decision === "approve" && input.authority === "payments-worker",
    }),
    Actor: input.actor.id,
  };
  const record = await airtableCreate(env, accessLogTable(env), fields);
  return { event_id: eventId, record_id: record.id };
}

async function airtableList(env, tableName, params = {}) {
  const records = [];
  let offset;
  const limit = Math.min(Math.max(params.maxRecords || 100, 1), 1000);
  do {
    const payload = await airtablePage(env, tableName, { ...params, maxRecords: limit - records.length, offset });
    records.push(...payload.records);
    offset = payload.offset;
  } while (offset && records.length < limit);
  if (offset && params.requireComplete) throw httpError(503, "review_context_limit_exceeded");
  return records.slice(0, limit);
}

function followthrough(env, input, options = {}) {
  return paymentConfirmationFollowthrough(env, input, {
    ...options, list: (table, params) => airtableList(env, table, params),
    paymentsTable: paymentsTable(env), sessionsTable: discoveryTables(env).sessions,
  });
}

function changeDependencies(env, actor) {
  return { actor, sessionsTable: discoveryTables(env).sessions,
    list: (table, params) => airtableList(env, table, params),
    patch: async (table, id, fields) => {
      const url = airtableUrl(env, table);
      url.pathname += `/${encodeURIComponent(id)}`;
      url.searchParams.set("returnFieldsByFieldId", "true");
      const response = await airtableFetch(env, new Request(url, { method: "PATCH",
        headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ fields }), signal: AbortSignal.timeout(20000) }));
      if (!response.ok) throw httpError(503, "change_write_unavailable");
      return response.json();
    },
  };
}

async function airtablePage(env, tableName, params = {}) {
  const url = airtableUrl(env, tableName);
  if (params.returnFieldsByFieldId) url.searchParams.set("returnFieldsByFieldId", "true");
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  if (params.pageSize) url.searchParams.set("pageSize", String(params.pageSize));
  if (params.offset) url.searchParams.set("offset", params.offset);
  for (const field of params.fields || []) url.searchParams.append("fields[]", field);
  if (Array.isArray(params.sort)) {
    params.sort.slice(0, 3).forEach((entry, index) => {
      const field = safeText(entry?.field, 120);
      if (!field) return;
      const direction = clean(entry?.direction).toLowerCase() === "asc" ? "asc" : "desc";
      url.searchParams.set(`sort[${index}][field]`, field);
      url.searchParams.set(`sort[${index}][direction]`, direction);
    });
  }
  const response = await airtableFetch(env, new Request(url.toString(), { headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}` } }));
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(payload.records)) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return payload;
}

async function airtableGet(env, tableName, recordId) {
  const url = `${airtableUrl(env, tableName).toString()}/${encodeURIComponent(recordId)}`;
  const response = await airtableFetch(env, new Request(url, { headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}` } }));
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return payload;
}

async function airtableCreate(env, tableName, fields) {
  const response = await airtableFetch(env, new Request(airtableUrl(env, tableName).toString(), {
    method: "POST",
    headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ records: [{ fields }], typecast: false }),
  }));
  const payload = await response.json().catch(() => ({}));
  const record = payload?.records?.[0];
  if (!response.ok || !record?.id) throw httpError(response.status || 502, `airtable_${response.status || "malformed"}`);
  return record;
}

async function airtableFetch(env, request) {
  return env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request);
}

function airtableUrl(env, tableName) {
  return new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}`);
}

function paymentProofTable(env) {
  return clean(env.AIRTABLE_TABLE_PAYMENT_PROOFS || env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || "tblfJfM4Sqag9zrLi");
}

function paymentsTable(env) {
  return clean(
    env.AIRTABLE_TABLE_PAYMENTS_ID ||
    env.AIRTABLE_TABLE_PAYMENTS ||
    env.AT_PAYMENTS_TABLE ||
    CANONICAL_PAYMENTS_TABLE_ID
  );
}

function membersTable(env) {
  return clean(env.AIRTABLE_TABLE_MEMBERS_ID || env.AIRTABLE_TABLE_MEMBERS || CANONICAL_MEMBERS_TABLE_ID);
}

function clientsTable(env) {
  return clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || CANONICAL_CLIENTS_TABLE_ID);
}

function entitlementsTable(env) {
  return clean(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || CANONICAL_ENTITLEMENTS_TABLE_ID);
}

function liffRenewalTable(env) {
  return clean(env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || CANONICAL_LIFF_RENEWAL_TABLE_ID);
}

function accessLogTable(env) {
  return clean(env.AIRTABLE_TABLE_ACCESS_LOG || ACCESS_LOG_TABLE);
}

function reviewablePaymentProofFormula() {
  const statuses = [...REVIEWABLE_STATES].map((status) => `{status}='${formulaValue(status)}'`);
  statuses.push(`{status}=''`);
  return `OR(${statuses.join(",")})`;
}

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) throw httpError(503, "airtable_not_ready");
}

function linkedRecordIds(value) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => safeText(entry, 120)).filter(Boolean);
}

function linkedRecordId(value) {
  return linkedRecordIds(value)[0] || "";
}

function memberEmail(fields = {}) {
  return normalizeEmail(fields["Contact Email"] || fields.email || fields.member_email);
}

function clientEmail(fields = {}) {
  return normalizeEmail(fields["Contact Email"] || fields.email);
}

function memberPackage(fields = {}) {
  return canonicalPackageCode(fields["Membership Tier"] || fields.membership_tier || fields.package_code);
}

function manualRecoveryLineUserId(noteValue) {
  const note = clean(noteValue);
  if (!/^MANUAL_RECOVERY\|/i.test(note)) return "";
  const match = /\bline_user_id(?:\s*[:=]|\s+)([A-Za-z0-9_-]{20,80})/i.exec(note);
  return canonicalLineUserId(match?.[1]);
}

function canonicalLineUserId(value) {
  const candidate = safeText(value, 100);
  return /^U[A-Za-z0-9_-]{20,80}$/.test(candidate) ? candidate : "";
}

function canonicalPackageCode(value) {
  const raw = safeCode(value).replace(/-/g, "_");
  if (!raw) return "";
  if (raw === "guest7" || raw === "guest_7" || raw.includes("guest7")) return "guest7";
  if (raw === "mmd_member" || raw === "member_690" || raw === "membership" || raw === "public_member") return "mmd_member";
  if (raw === "elite" || raw === "elite_membership") return "elite";
  if (raw === "red_card" || raw === "redcard" || raw.includes("red_card") || raw.includes("redcard")) return "red_card";
  if (raw === "blackcard" || raw === "black_card" || raw.includes("black_card") || raw.includes("blackcard")) return "blackcard";
  if (raw.includes("premium")) return "premium";
  if (raw.includes("standard") || raw.includes("lite")) return "standard";
  return "";
}

function uniqueStrings(values) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => safeText(value, 240)).filter(Boolean))];
}

function evidenceUrl(fields = {}) {
  for (const value of [fields.receipt_url, fields.slip_url, fields.evidence_url, fields["Receipt Photo"]]) {
    if (typeof value === "string" && /^https:\/\//i.test(value)) return value.slice(0, 1200);
    if (Array.isArray(value) && value[0] && typeof value[0].url === "string" && /^https:\/\//i.test(value[0].url)) return value[0].url.slice(0, 1200);
  }
  return "";
}

function internalEvidenceUrl(proofId, note = {}) {
  return safeEvidenceKey(note.r2_key)
    ? `${EVIDENCE_PATH}?proof_id=${encodeURIComponent(proofId)}`
    : "";
}

function safeEvidenceKey(value) {
  const key = safeText(value, 800);
  const line = /^line-ofc\/payment-proofs\/\d{4}\/\d{2}\/[A-Za-z0-9_-]+\/original\.(?:jpe?g|png|webp)$/i;
  const web = /^(?:web-payment-proofs|mmd-shop-payment-proofs)\/\d{4}\/\d{2}\/webproof_[a-f0-9]{24}\/original\.(?:jpe?g|png|webp|pdf)$/i;
  if (!line.test(key) && !web.test(key)) return "";
  return key;
}

function safeImageContentType(value) {
  const type = clean(value).toLowerCase();
  return new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]).has(type) ? type : "";
}

function safeMembershipWriteThrough(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    status: safeCode(value.status),
    reason: safeCode(value.reason),
    action: safeCode(value.action),
    package_code: canonicalPackageCode(value.package_code) || safeCode(value.package_code),
    capability: safeCode(value.capability),
    current_expire_at: isoOrText(value.current_expire_at) || null,
    start_at: isoOrText(value.start_at) || null,
    expire_at: isoOrText(value.expire_at) || null,
    ...(value.calculated_expire_at ? { calculated_expire_at: isoOrText(value.calculated_expire_at) } : {}),
    membership_term: safeCode(value.membership_term),
    membership_expiry_rule: safeCode(value.membership_expiry_rule),
    confidence: confidenceOrNull(value.confidence),
    duplicate: value.duplicate === true,
    manual_reconciliation_required: value.manual_reconciliation_required === true,
  };
}

function paymentInferenceLabel(inference) {
  if (!inference || typeof inference !== "object" || Array.isArray(inference)) return "";
  const explicit = safeText(inference.inferred_label, 180);
  if (explicit) return explicit;
  const stage = safeCode(inference.inferred_stage || inference.payment_stage || "");
  const serviceLabels = {
    deposit: "ค่าจอง / มัดจำ",
    final: "ค่าจบงาน / ยอดคงเหลือ",
    full: "จ่ายเต็ม",
    tips: "Tip / ทิป",
  };
  if (serviceLabels[stage]) return serviceLabels[stage];
  return membershipInferenceLabel(inference);
}

function paymentTrackingKind(inference) {
  if (!inference || typeof inference !== "object" || Array.isArray(inference)) return "unresolved_payment";
  const explicit = safeCode(inference.tracking_kind);
  if (explicit) return explicit;
  const stage = safeCode(inference.inferred_stage || inference.payment_stage || "");
  const serviceKinds = {
    deposit: "job_deposit",
    final: "job_final",
    full: "job_full",
    tips: "job_tip",
  };
  if (serviceKinds[stage]) return serviceKinds[stage];
  if (stage === "membership") {
    const intent = safeCode(inference.inferred_intent || inference.intent || "");
    if (intent === "signup") return "membership_signup";
    if (intent === "renewal") return "membership_renewal";
  }
  return "unresolved_payment";
}

function confidenceOrNull(value) {
  if (value == null || clean(value) === "") return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

function normalizeStage(value) {
  const stage = safeCode(value);
  if (!PAYMENT_STAGES.has(stage)) throw httpError(409, "canonical_payment_stage_missing");
  return stage;
}

function positiveAmount(value) {
  if (value == null || clean(value) === "") return null;
  const normalized = clean(value).replace(/,/g, "");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return null;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function normalizeEmail(value) {
  const email = clean(value).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function isoOrText(value) {
  const raw = safeText(value, 100);
  if (!raw) return "";
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : raw;
}

const CUSTOMER_SELECTABLE_METHODS = new Set(["promptpay", "bank_transfer", "paypal_card"]);
// Evidence the customer attached with the slip; the reviewer's approval is what makes it the record's method.
export function customerSelectedMethod(fields) {
  const value = String(parseNote(fields?.note).customer_selected_method || "").trim().toLowerCase();
  return CUSTOMER_SELECTABLE_METHODS.has(value) ? value : "";
}

function parseNote(value) {
  const parsed = parseJson(value);
  if (Object.keys(parsed).length) return parsed;
  // Web intake writes a bounded semicolon metadata envelope, LINE writes JSON.
  // Only consume the known envelope; never treat free-form customer text as keys.
  const raw = clean(value);
  if (!/^schema=mmd_(?:web|shop)_payment_proof_v1(?:;|$)/.test(raw)) return {};
  const note = {};
  for (const part of raw.split(";")) {
    const match = /^\s*(schema|r2_key|evidence_sha256|payment_lane|telegram_delivered|customer_selected_method)\s*=\s*([^;]+?)\s*$/.exec(part);
    if (!match || Object.hasOwn(note, match[1])) continue;
    note[match[1]] = match[2];
  }
  return note;
}

function parseJson(value) {
  try {
    const parsed = JSON.parse(clean(value) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function boundedJson(value) {
  const raw = JSON.stringify(value ?? {});
  return raw.length <= 12000 ? raw : JSON.stringify({ truncated: true, original_length: raw.length });
}

function formulaValue(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function responseHeaders() {
  return new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, private" });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: responseHeaders() });
}

function safeActor(value) {
  return safeCode(value).slice(0, 120);
}

function safeCode(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9_:\-.]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 160);
}

function safeText(value, max = 500) {
  return String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
}

function clean(value) {
  return String(value ?? "").trim();
}

function normalizePath(pathname = "") {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}


function memberEmailFromRedCardOrder(fields = {}) {
  const candidates = [...new Set([fields["Contact Email"], fields.email].filter(Boolean).map(normalizeEmail))];
  return candidates.length === 1 ? candidates[0] : "";
}

