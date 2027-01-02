import { classifyPaymentOpsRoute, inferMembershipPayment, membershipInferenceLabel } from "../../shared/payment-intelligence.mjs";
import { jobDepositStandard } from "../../shared/job-deposit-standard.mjs";
import { saysPayout, slipStages } from "../../shared/slip-words.mjs";

const clean = (value) => String(value ?? "").trim();
const numberOrNull = (value) => {
  if (value == null || clean(value) === "") return null;
  const n = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const near = (a, b, tolerance = 0.01) => {
  const left = numberOrNull(a);
  const right = numberOrNull(b);
  return left != null && right != null && Math.abs(left - right) <= tolerance;
};
const linkedIds = (value) => Array.isArray(value) ? value.map(clean).filter(Boolean) : [];
const unique = (values) => [...new Set(values.filter(Boolean))];
const formulaValue = (value) => clean(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

function normalizeExtraction(payload, method) {
  const source = payload?.result && typeof payload.result === "object" ? payload.result : payload || {};
  const amount = numberOrNull(source.amount_thb ?? source.amount);
  const confidence = Math.max(0, Math.min(1, numberOrNull(source.confidence_score ?? source.confidence) || 0));
  return {
    payment_ref: clean(source.payment_ref || source.provider_txn_id || source.transaction_ref),
    amount_thb: amount != null && amount > 0 ? amount : null,
    paid_at: clean(source.paid_at || source.transfer_at),
    payer_name: clean(source.payer_name || source.sender_name),
    sender_bank: clean(source.sender_bank),
    receiver_bank: clean(source.receiver_bank),
    provider: clean(source.provider || source.bank),
    account_number: clean(source.account_number),
    account_name: clean(source.account_name),
    account_bank: clean(source.account_bank),
    confidence_score: confidence,
    extraction_method: method,
    extraction_error: "",
  };
}

const EXTRACTOR_TIMEOUT_MS = 8000;
const EXTRACTOR_MAX_TIMEOUT_MS = 100000;
// Live webhook reads stay short. Only the background re-read of an image the
// reader never answered for may wait longer for the text read.
function extractorTimeout(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > EXTRACTOR_TIMEOUT_MS ? Math.min(Math.floor(n), EXTRACTOR_MAX_TIMEOUT_MS) : EXTRACTOR_TIMEOUT_MS;
}

async function callExtractor(env, image, route, method, timeoutMs = EXTRACTOR_TIMEOUT_MS) {
  if (!env.SLIP_EXTRACTOR || typeof env.SLIP_EXTRACTOR.fetch !== "function") {
    return { ok: false, error: "extractor_binding_missing", result: null };
  }
  try {
    const response = await env.SLIP_EXTRACTOR.fetch(new Request(`https://mmd-slip-extractor${route}`, {
      method: "POST",
      headers: {
        "content-type": image.mimeType,
        "content-length": String(image.byteSize || image.body?.byteLength || 0),
        "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "member-dashboard-chat-worker",
        "x-request-id": `line-${crypto.randomUUID()}`,
      },
      body: image.body,
      signal: AbortSignal.timeout(timeoutMs),
    }));
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, error: `extractor_${response.status}`, result: null };
    return { ok: true, error: "", result: normalizeExtraction(payload, method) };
  } catch {
    return { ok: false, error: "extractor_failed", result: null };
  }
}

export async function extractPaymentEvidence(env = {}, image = {}, options = {}) {
  const qr = await callExtractor(env, image, "/v1/extract/qr", "qr");
  if (qr.ok && clean(qr.result?.payment_ref)) return qr.result;

  const ocr = await callExtractor(env, image, "/v1/extract/ocr", "ocr", extractorTimeout(options.ocrTimeoutMs));
  if (ocr.ok) {
    const result = ocr.result || {};
    if (result.payment_ref || result.amount_thb != null || result.paid_at || result.payer_name || result.sender_bank || result.receiver_bank) return result;
  }

  if (qr.ok && qr.result?.amount_thb != null) {
    return { ...qr.result, extraction_method: "qr", extraction_error: ocr.error || "" };
  }

  return {
    payment_ref: "", amount_thb: null, paid_at: "", payer_name: "", sender_bank: "", receiver_bank: "", provider: "",
    account_number: "", account_name: "", account_bank: "",
    confidence_score: 0,
    extraction_method: ocr.ok ? "ocr" : qr.ok ? "qr" : "none",
    extraction_error: [qr.error, ocr.error].filter(Boolean).join(","),
  };
}

export function classifyPaymentImageEvidence(extraction = {}) {
  const hasRef = Boolean(clean(extraction.payment_ref));
  const hasAmount = numberOrNull(extraction.amount_thb) != null;
  const hasTime = Boolean(clean(extraction.paid_at));
  const hasBank = Boolean(clean(extraction.sender_bank || extraction.receiver_bank || extraction.provider));
  const hasPayer = Boolean(clean(extraction.payer_name));
  const hasAccountNumber = Boolean(clean(extraction.account_number));
  const hasAccountName = Boolean(clean(extraction.account_name));
  const hasAccountBank = Boolean(clean(extraction.account_bank));
  const hasUseful = hasRef || hasAmount || hasTime || hasBank || hasPayer || hasAccountNumber || hasAccountName || hasAccountBank;

  if (hasRef && hasAmount) return { image_class: "bank_transfer_slip", gate: "accept", is_payment_evidence: true, confidence: Math.max(0.96, Number(extraction.confidence_score) || 0), reason: "payment_ref_and_amount" };
  if (hasRef && (hasTime || hasBank || hasPayer)) return { image_class: "bank_transfer_slip", gate: "accept", is_payment_evidence: true, confidence: 0.93, reason: "payment_ref_plus_transfer_signal" };
  if (hasAmount && hasTime && (hasBank || hasPayer)) return { image_class: "bank_transfer_slip", gate: "accept", is_payment_evidence: true, confidence: 0.88, reason: "amount_time_transfer_signal" };
  if (hasAccountNumber && !hasRef && !hasAmount && !hasTime) return { image_class: "bank_account_detail", gate: "reject", is_payment_evidence: false, confidence: 0.96, reason: "bank_account_detail_not_payment_proof" };
  if (clean(extraction.extraction_method) === "qr" && hasAmount && !hasRef) return { image_class: "payment_qr_request", gate: "reject", is_payment_evidence: false, confidence: 0.95, reason: "payment_request_not_completed_transfer" };
  // Absence of extracted transfer evidence is not proof that an image is junk.
  // Keep screenshots/unreadable documents outside Payment Proofs, reviewable.
  if (!hasUseful && clean(extraction.extraction_error)) return { image_class: "unclassified_document", gate: "hold", is_payment_evidence: false, confidence: 0, reason: "extractor_unavailable_or_failed" };
  if (!hasUseful) return { image_class: "unclassified_document", gate: "hold", is_payment_evidence: false, confidence: 0, reason: "no_transaction_evidence_detected" };
  return { image_class: "unclassified_document", gate: "hold", is_payment_evidence: false, confidence: Number(extraction.confidence_score) || 0.3, reason: "insufficient_transaction_evidence" };
}

async function airtableRequest(env, table, { recordId = "", formula = "", maxRecords = 20, timeoutMs = 0 } = {}) {
  const baseId = clean(env.AIRTABLE_BASE_ID);
  const token = clean(env.AIRTABLE_API_KEY || env.AIRTABLE_TOKEN);
  if (!baseId || !token || !table) return null;
  const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}${recordId ? `/${encodeURIComponent(recordId)}` : ""}`);
  if (formula) url.searchParams.set("filterByFormula", formula);
  if (!recordId) url.searchParams.set("maxRecords", String(maxRecords));
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

async function queryRecords(env, table, formula, maxRecords = 20, timeoutMs = 0) {
  const payload = await airtableRequest(env, table, { formula, maxRecords, timeoutMs });
  return Array.isArray(payload?.records) ? payload.records : [];
}

async function uniqueRecord(env, table, formula) {
  const records = await queryRecords(env, table, formula, 2);
  return { record: records.length === 1 ? records[0] : null, ambiguous: records.length > 1 };
}

async function getRecord(env, table, id) {
  return id ? airtableRequest(env, table, { recordId: id }) : null;
}

function clientLabel(record) {
  const f = record?.fields || {};
  return clean(f["Client Name"] || f.client_name || f.display_name || f.line_display_name || f.Name || f.name || f.nickname);
}

// Read-only display enrichment. A rename is never identity, price or money truth.
export function projectPaymentCustomerRename(rows, lineUserId, clientId) {
  if (!/^U[a-f0-9]{32}$/i.test(lineUserId || "") || !clientId || !Array.isArray(rows) || rows.length !== 1) return null;
  const f = rows[0]?.fields || {};
  if (f["LINE User ID"] !== lineUserId || f["Import ID"] !== `line_ofc_per_rename_v1_${lineUserId.toLowerCase()}`
    || !/^[a-f0-9]{64}$/i.test(f["Source Hash"] || "")
    || !Array.isArray(f["Canonical Client"]) || f["Canonical Client"].length !== 1 || f["Canonical Client"][0] !== clientId) return null;
  const name = clean(f["Current LINE Rename"]);
  return name ? { per_rename: name.slice(0, 180), rename_source: "exact_line_client_per_rename_v1", rename_record_id: rows[0].id } : null;
}

function memberEmail(record) {
  const f = record?.fields || {};
  const value = clean(f["Contact Email"] || f.email || f.member_email).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : "";
}

function memberId(record) {
  return clean(record?.fields?.member_id || record?.fields?.["Member ID"]);
}

function renewalSessionId(record) {
  return clean(record?.fields?.renewal_session_id);
}

function canonicalMembershipPackage(value) {
  const raw = clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (raw.includes("premium")) return "premium";
  if (raw.includes("standard") || raw.includes("lite")) return "standard";
  if (["mmd_member", "member_690", "public_member", "membership"].includes(raw)) return "mmd_member";
  if (raw.includes("elite")) return "elite";
  if (raw.includes("red_card") || raw.includes("redcard")) return "red_card";
  return "";
}

export function paymentTrackingKind(intelligence = {}) {
  const stage = clean(intelligence?.inferred_stage).toLowerCase();
  if (stage === "membership") {
    return clean(intelligence?.inferred_intent).toLowerCase() === "renewal"
      ? "membership_renewal"
      : "membership_signup";
  }
  if (stage === "deposit") return "job_deposit";
  if (stage === "final") return "job_final";
  if (stage === "full") return "job_full";
  if (stage === "tips") return "job_tip";
  return "unresolved_payment";
}

function sessionAmounts(record) {
  const f = record?.fields || {};
  // final_price_thb is a formula that reads 0 on jobs without a base price. A zero is not a price.
  const prices = [f["Total Amount"], f.amount_thb, f.final_price_thb, f.total_amount_thb].map(numberOrNull);
  return {
    total: prices.find(price => price > 0) ?? null,
    balance: numberOrNull(f.balance_due_calc ?? f.customer_amount_due_thb ?? f["Remain to Pay"] ?? f.balance_due),
    received: numberOrNull(f.paid_received_sum ?? f.paid_total ?? f["Paid Total"]) || 0,
  };
}

function scoreSession(record, amountThb, explicitTip) {
  const amount = numberOrNull(amountThb);
  if (amount == null || !record) return null;
  const f = record.fields || {};
  const { total, balance, received } = sessionAmounts(record);
  const sessionId = clean(f.session_id);
  const jobId = clean(f.job_id);
  const state = clean(f.session_state || f["Session Status"] || f.status).toLowerCase();
  const boost = /(pending|confirm|book|active|upcoming|scheduled|ready|deposit|await)/i.test(state) ? 0.015 : 0;
  if (explicitTip && sessionId) return { stage: "tips", label: "Tip / ทิป", confidence: 0.92 + boost, basis: "explicit_tip_context", session_id: sessionId, job_id: jobId };
  if (balance != null && balance > 0 && near(amount, balance)) return { stage: "final", label: "ค่าจบงาน / ยอดคงเหลือ", confidence: Math.min(0.995, 0.98 + boost), basis: "amount_matches_balance_due", session_id: sessionId, job_id: jobId };
  if (total != null && total > 0 && near(amount, total) && received <= 0.01) return { stage: "full", label: "จ่ายเต็ม", confidence: Math.min(0.985, 0.955 + boost), basis: "amount_matches_session_total", session_id: sessionId, job_id: jobId };
  if (total != null && total > 0 && received <= 0.01) {
    const ratio = amount / total;
    // Curated jobs may be sold with a smaller deposit. Only the exact agreed amount counts below 30%.
    const agreed = jobDepositStandard(total, f.note, f.notes);
    if (ratio < 0.3 && near(amount, agreed.minimum_thb)) return { stage: "deposit", label: "ค่าจอง / มัดจำ", confidence: Math.min(0.94, 0.89 + boost), basis: "amount_matches_agreed_deposit", session_id: sessionId, job_id: jobId };
    if (ratio >= 0.3 && ratio < 1) return { stage: "deposit", label: "ค่าจอง / มัดจำ", confidence: Math.min(0.94, 0.89 + boost), basis: `deposit_ratio_${Math.round(ratio * 100)}`, session_id: sessionId, job_id: jobId };
  }
  return null;
}

function rankedServicePaymentCandidates({ amount_thb, sessions = [], context_text = "" } = {}) {
  const explicitTip = /(\btip\b|\btips\b|ทิป|ค่าทิป)/i.test(clean(context_text));
  const [stated, other] = slipStages(context_text);
  return sessions
    .map((record) => ({ record, score: scoreSession(record, amount_thb, explicitTip) }))
    // On a job with nothing paid yet the balance is the full price, so จบ and เต็มจำนวน name the same money.
    .filter((item) => item.score && (!stated || other || explicitTip || item.score.stage === stated || stated !== "deposit" && item.score.stage !== "deposit"))
    .sort((a, b) => b.score.confidence - a.score.confidence);
}

function sessionSummary(record, score = null) {
  const f = record?.fields || {};
  const amounts = sessionAmounts(record);
  return {
    session_record_id: clean(record?.id) || null,
    session_id: clean(f.session_id || f["Session ID"]) || null,
    job_id: clean(f.job_id || f["Job ID"]) || null,
    client_name: clean(f.client_name || f["Client Name"]) || null,
    model_name: clean(f.model_name || f["Assigned Model"] || f.Model) || null,
    job_type: clean(f.job_type || f["Session Type"]) || null,
    job_date: clean(f.job_date || f["Session Date"]) || null,
    start_time: clean(f.start_time || f["Start Time"]) || null,
    end_time: clean(f.end_time || f["End Time"]) || null,
    location_name: clean(f.location_name || f.Location || f["Location (สถานที่)"]) || null,
    session_state: clean(f.session_state || f["Session Status"] || f.status) || null,
    total_thb: amounts.total,
    balance_due_thb: amounts.balance,
    paid_received_thb: amounts.received,
    match_stage: clean(score?.stage) || null,
    match_label: clean(score?.label) || null,
    match_basis: clean(score?.basis) || null,
    match_confidence: Number.isFinite(Number(score?.confidence)) ? Number(score.confidence) : null,
  };
}

export function servicePaymentCandidates({ amount_thb, sessions = [], context_text = "", max = 5 } = {}) {
  const limit = Math.max(1, Math.min(Number(max) || 5, 5));
  return rankedServicePaymentCandidates({ amount_thb, sessions, context_text })
    .slice(0, limit)
    .map(({ record, score }) => sessionSummary(record, score));
}

export function inferServicePaymentPurpose({ amount_thb, sessions = [], context_text = "" } = {}) {
  const ranked = rankedServicePaymentCandidates({ amount_thb, sessions, context_text });
  if (!ranked.length) return null;
  const [top, second] = ranked;
  if (second && second.score.confidence >= top.score.confidence - 0.02 && second.record.id !== top.record.id) {
    return {
      inferred_stage: "unknown",
      inferred_label: "ต้องตรวจประเภทเงิน",
      confidence: 0.6,
      ambiguous: true,
      match_basis: "multiple_session_candidates",
      session_record_id: null,
      candidate_count: ranked.length,
    };
  }
  return { inferred_stage: top.score.stage, inferred_label: top.score.label, confidence: top.score.confidence, ambiguous: false, match_basis: top.score.basis, session_record_id: top.record.id, session_id: top.score.session_id || null, job_id: top.score.job_id || null };
}

const STAGE_LABELS = { deposit: "ค่าจอง / มัดจำ", final: "ค่าจบงาน / ยอดคงเหลือ", full: "จ่ายเต็ม" };

function choosePurpose({ membership, service, contextText, renewal }) {
  const membershipText = /(?:ค่าสมาชิก|ต่ออายุ(?:สมาชิก)?|สมัคร(?:สมาชิก)?|membership|renewal|renew\b|mmd\s*member|elite|red\s*card|private\s*(?:standard|premium))/i.test(clean(contextText));
  const serviceText = slipStages(contextText).length > 0 || /(?:ค่าบริการ|ค่างาน|service\s*fee|booking|tips?)/i.test(clean(contextText));
  const stages = slipStages(contextText);
  if (saysPayout(contextText)) return { inferred_stage: "unknown", inferred_label: "น่าจะเป็นเงินจ่ายโมเดล · ตรวจทิศทางเงิน", confidence: 0.6, ambiguous: true, match_basis: "payout_words" };
  if (service?.ambiguous) return service;
  if (service && membership && membershipText && serviceText) return { inferred_stage: "unknown", inferred_label: "ต้องตรวจประเภทเงิน", confidence: 0.65, ambiguous: true, match_basis: "membership_service_context_collision" };
  if (membership && (membershipText || renewal?.id) && !serviceText) return { ...membership, inferred_label: membershipInferenceLabel(membership), ambiguous: false, match_basis: renewal?.id ? "renewal_record_match" : "explicit_membership_context" };
  if (service && service.confidence >= 0.9) return service;
  // จอง or จบ without a job whose numbers fit: say what the customer wrote and let the reviewer pick the job.
  if (!service && !membershipText && stages.length === 1) return { inferred_stage: stages[0], inferred_label: STAGE_LABELS[stages[0]], confidence: 0.7, ambiguous: false, match_basis: "stage_words_without_job" };
  if (membership && membership.confidence >= 0.9) return { ...membership, inferred_label: membershipInferenceLabel(membership), ambiguous: false, match_basis: "membership_amount_identity_match" };
  // A price alone is only a candidate signal. Do not turn a generic service/MMS
  // slip into membership truth merely because its amount matches a member price.
  return service || null;
}

export async function analyzeProductionPaymentProof({
  env = {},
  image,
  lineUserId = "",
  contextText = "",
  // Callers opt in to read-only QR/OCR; extraction never verifies payment.
  automatedExtraction = false,
  paymentContextConfirmed = false,
  extractorTimeoutMs = 0,
} = {}) {
  const extraction = automatedExtraction
    ? await extractPaymentEvidence(env, image, { ocrTimeoutMs: extractorTimeoutMs })
    : {
        payment_ref: "",
        amount_thb: null,
        paid_at: "",
        payer_name: "",
        sender_bank: "",
        receiver_bank: "",
        provider: "",
        account_number: "",
        account_name: "",
        account_bank: "",
        confidence_score: 0,
        extraction_method: "none",
        extraction_error: "automated_extraction_disabled",
      };
  const classification = automatedExtraction
    ? classifyPaymentImageEvidence(extraction)
    : {
          image_class: "unclassified_document",
          gate: "hold",
          is_payment_evidence: false,
          confidence: 0,
          reason: "automated_extraction_disabled_document_review",
        };
  // Context may explain intent, but can never turn failed OCR into a transfer.
  if (!classification.is_payment_evidence) return { accepted: false, extraction, classification, links: {}, customer: null, payment_intelligence: null, review_summary: null, ops_route: null };

  const membersTable = clean(env.AIRTABLE_TABLE_MEMBERS_ID || env.AIRTABLE_TABLE_MEMBERS || "Members");
  const clientsTable = clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || "Clients");
  const sessionsTable = clean(env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "Sessions");
  const renewalsTable = clean(env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || "MMD — LIFF Renewal Sessions");

  let memberLookup = { record: null, ambiguous: false };
  let clientLookup = { record: null, ambiguous: false };
  if (clean(lineUserId)) {
    [memberLookup, clientLookup] = await Promise.all([
      uniqueRecord(env, membersTable, `{line_id}='${formulaValue(lineUserId)}'`),
      uniqueRecord(env, clientsTable, `{line_user_id}='${formulaValue(lineUserId)}'`),
    ]);
  }
  let member = memberLookup.record;
  const client = clientLookup.record;
  let customerRename = null;
  if (client && !memberLookup.ambiguous && !clientLookup.ambiguous) {
    try {
      const table = clean(env.AIRTABLE_TABLE_PRIVATE_CUSTOMERS_STAGING_ID || "tblOs8yyLK09SKrCt");
      const rows = await queryRecords(env, table, `AND({LINE User ID}='${formulaValue(lineUserId)}',{Import ID}='line_ofc_per_rename_v1_${formulaValue(lineUserId.toLowerCase())}')`, 2, 900);
      customerRename = projectPaymentCustomerRename(rows, lineUserId, client.id);
    } catch { /* A failed optional name read cannot change payment processing. */ }
  }
  if (!member && client) {
    const cf = client.fields || {};
    const directMemberId = unique([...linkedIds(cf.Member), ...linkedIds(cf.Members), ...linkedIds(cf["MMD Members"]), ...linkedIds(cf.member)])[0];
    if (directMemberId) member = await getRecord(env, membersTable, directMemberId);
    if (!member && clean(cf["MMD Member ID"])) member = (await uniqueRecord(env, membersTable, `{member_id}='${formulaValue(cf["MMD Member ID"])}'`)).record;
  }

  let renewal = null;
  if (clean(lineUserId)) {
    const amountClause = extraction.amount_thb == null ? "" : `,{renewal_amount_thb}=${Number(extraction.amount_thb)}`;
    renewal = (await uniqueRecord(env, renewalsTable, `AND({line_user_id}='${formulaValue(lineUserId)}'${amountClause})`)).record;
  }

  const sessionMap = new Map();
  if (clean(lineUserId)) for (const record of await queryRecords(env, sessionsTable, `{line_user_id}='${formulaValue(lineUserId)}'`, 20)) sessionMap.set(record.id, record);
  if (client) {
    const cf = client.fields || {};
    for (const id of unique([...linkedIds(cf.Sessions), ...linkedIds(cf.Sessions_v2), ...linkedIds(cf["Sessions V2"])]).slice(0, 20)) {
      if (sessionMap.has(id)) continue;
      const record = await getRecord(env, sessionsTable, id);
      if (record?.id) sessionMap.set(record.id, record);
    }
  }

  const sessionRecords = [...sessionMap.values()];
  const service = inferServicePaymentPurpose({ amount_thb: extraction.amount_thb, sessions: sessionRecords, context_text: contextText });
  const serviceCandidates = servicePaymentCandidates({ amount_thb: extraction.amount_thb, sessions: sessionRecords, context_text: contextText, max: 5 });
  const renewalPackage = canonicalMembershipPackage(renewal?.fields?.requested_package || renewal?.fields?.package_code);
  const membership = inferMembershipPayment({ amount_thb: extraction.amount_thb, linked_member: Boolean(member?.id), linked_renewal: Boolean(renewal?.id), package_code: renewalPackage, source_context: "line_ofc_cloudflare_payment_proof" });
  const renewalPackageMismatch = Boolean(renewalPackage && membership && membership.inferred_package_code !== renewalPackage);
  const intelligence = renewalPackageMismatch
    ? { inferred_stage: "unknown", inferred_label: "ต้องตรวจแพ็กเกจสมาชิก", confidence: 1, ambiguous: true, match_basis: "renewal_package_amount_collision" }
    : choosePurpose({ membership, service, contextText, renewal }) || { inferred_stage: "unknown", inferred_label: "ยังระบุประเภทเงินไม่ได้", confidence: 0, ambiguous: false, match_basis: "no_supported_payment_purpose" };
  const sessionRecordId = !intelligence.ambiguous && ["deposit", "final", "full", "tips"].includes(clean(intelligence.inferred_stage)) ? clean(intelligence.session_record_id) : "";
  const links = { member: clean(member?.id), client: clean(client?.id), renewal: clean(renewal?.id), session: sessionRecordId };
  let jobCorrelation;
  if (clean(intelligence.inferred_stage) === "membership") {
    jobCorrelation = { status: "not_applicable", reason: "membership_payment", candidate_count: 0, selected: null, candidates: [] };
  } else if (sessionRecordId) {
    const selectedRecord = sessionMap.get(sessionRecordId) || null;
    const selected = selectedRecord ? sessionSummary(selectedRecord, scoreSession(selectedRecord, extraction.amount_thb, /(\btip\b|\btips\b|ทิป|ค่าทิป)/i.test(clean(contextText)))) : serviceCandidates[0] || null;
    jobCorrelation = {
      status: selected ? "exact" : "unresolved",
      reason: selected ? clean(intelligence.match_basis) || "unique_session_match" : "selected_session_missing",
      confidence: Number(intelligence.confidence) || null,
      candidate_count: selected ? 1 : 0,
      selected,
      candidates: selected ? [selected] : [],
    };
  } else if (service?.ambiguous === true && serviceCandidates.length) {
    jobCorrelation = {
      status: "ambiguous",
      reason: clean(service.match_basis) || "multiple_session_candidates",
      confidence: Number(service.confidence) || null,
      candidate_count: serviceCandidates.length,
      selected: null,
      candidates: serviceCandidates,
    };
  } else {
    jobCorrelation = {
      status: "unresolved",
      reason: !links.member && !links.client ? "canonical_customer_unresolved" : serviceCandidates.length ? "service_match_below_unique_threshold" : "no_matching_job_session",
      confidence: Number(intelligence.confidence) || 0,
      candidate_count: serviceCandidates.length,
      selected: null,
      candidates: serviceCandidates,
    };
  }
  const missing = [];
  if (!links.member && !links.client) missing.push("canonical_customer");
  if (!clean(extraction.payment_ref)) missing.push("payment_ref");
  if (extraction.amount_thb == null) missing.push("amount");
  if (clean(intelligence.inferred_stage) === "unknown") missing.push("payment_purpose");
  if (["deposit", "final", "full", "tips"].includes(clean(intelligence.inferred_stage)) && !links.session) missing.push("session");

  const trackingKind = paymentTrackingKind(intelligence);
  const opsRoute = classifyPaymentOpsRoute({ payment_stage: intelligence.inferred_stage, amount_thb: extraction.amount_thb, linked_member: Boolean(links.member), linked_renewal: Boolean(links.renewal), package_code: intelligence.inferred_package_code || "", source_context: "line_ofc_cloudflare_payment_proof", context_text: contextText });
  const reasonParts = [intelligence.inferred_label];
  if (client) reasonParts.push(`ลูกค้า ${clientLabel(client) || "matched"}`);
  else if (member) reasonParts.push("สมาชิกตรงกับ LINE");
  if (extraction.amount_thb != null) reasonParts.push(`${Number(extraction.amount_thb).toLocaleString("th-TH")} บาท`);
  if (clean(extraction.payment_ref)) reasonParts.push("มีเลขอ้างอิง");

  return {
    accepted: true,
    extraction,
    classification,
    links,
    customer: { status: memberLookup.ambiguous || clientLookup.ambiguous ? "ambiguous" : links.member || links.client ? "matched" : "unmatched", member_record_id: links.member || null, client_record_id: links.client || null, display_name: clientLabel(client) || null, source: links.member ? "members.line_id" : links.client ? "clients.line_user_id" : null, ...customerRename },
    payment_intelligence: { ...intelligence, tracking_kind: trackingKind, official_verification_required: true, may_mark_paid: false },
    job_correlation: jobCorrelation,
    review_summary: {
      image_class: classification.image_class,
      customer_match: links.member ? "member" : links.client ? "client" : "unmatched",
      client_name: clientLabel(client) || null,
      payment_stage: intelligence.inferred_stage,
      tracking_kind: trackingKind,
      payment_label: intelligence.inferred_label,
      confidence: intelligence.confidence,
      job_correlation_status: jobCorrelation.status,
      job_id: jobCorrelation.selected?.job_id || null,
      session_id: jobCorrelation.selected?.session_id || null,
      model_name: jobCorrelation.selected?.model_name || null,
      job_date: jobCorrelation.selected?.job_date || null,
      location_name: jobCorrelation.selected?.location_name || null,
      candidate_count: jobCorrelation.candidate_count || 0,
      missing,
      recommended_admin_reason: reasonParts.filter(Boolean).length ? `ระบบตรวจแล้ว · ${reasonParts.filter(Boolean).join(" · ")}` : "ระบบยังจับคู่ข้อมูลการชำระเงินไม่ครบ",
    },
    ops_route: opsRoute,
    settlement_context: {
      member_email: memberEmail(member) || null,
      member_id: memberId(member) || null,
      member_record_id: links.member || null,
      client_record_id: links.client || null,
      renewal_record_id: links.renewal || null,
      renewal_session_id: renewalSessionId(renewal) || null,
    },
  };
}
