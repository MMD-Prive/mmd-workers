// Evidence-only LINE job binding. No Payment, verification or settlement writes.
import { paymentProofIdentity } from "../../shared/payment-proof-precheck.mjs";
import { slipStages } from "../../shared/slip-words.mjs";
import { balancePayment } from "../../payments-worker/verified-session-balance.js";
const text = v => String(v ?? "").trim();
const ids = v => Array.isArray(v) ? v.map(text) : [];
const quote = v => text(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const stages = new Set(["deposit", "final", "full"]);
const excluded = value => /mms|massage|historical|membership|renewal/i.test(text(value));
const stopped = value => /cancel|reject|void|refund|revers|chargeback|disput|failed/i.test(text(value));
async function lookup(env, kind, formula) {
  const table = env[`AIRTABLE_TABLE_${kind}_ID`] || env[`AIRTABLE_TABLE_${kind}`] || ({ SESSIONS: "tblC98mKWbzmPuNzX", PAYMENT_PROOFS: "tblfJfM4Sqag9zrLi", PAYMENTS: "tblWGGJJOx5eBvBZJ" })[kind];
  if (!env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY) throw Error("binding_unavailable");
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  url.searchParams.set("filterByFormula", formula); url.searchParams.set("pageSize", "2");
  const request = new Request(url, { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request));
  if (!response.ok) throw Error("binding_lookup_failed");
  const data = await response.json();
  if (data.offset || !Array.isArray(data.records) || data.records.length !== 1) throw Error("binding_not_unique");
  return data.records[0];
}
export async function bindLineJobEvidence(env, analysis, { proofId, contextText = "", sourceContext = "", evidenceSha256 = "", now = new Date().toISOString() } = {}) {
  const pi = analysis.payment_intelligence || {}, selected = analysis.job_correlation?.selected || {};
  // These existing lanes retain their intake and review behavior.
  if (analysis.links?.renewal || pi.inferred_stage === "membership" || excluded([sourceContext, selected.job_type, analysis.ops_route?.classification].join(" "))) return analysis;
  const hold = reason => ({ ...analysis, links: { ...analysis.links, session: "", payment: "" }, canonical_payment: { status: "unresolved", reason },
    job_correlation: { ...analysis.job_correlation, status: "unresolved", selected: null, reason },
    proof_precheck: { ...analysis.proof_precheck, canonical: null, primary_proof_id: proofId, review_url: null },
    review_summary: { ...analysis.review_summary, job_correlation_status: "unresolved", session_id: null, job_id: null },
    automatic_job_binding: { status: "needs_review", reason, money_truth_changed: false } });
  let selectedSession;
  if (selected.session_id && analysis.links?.session) {
    try {
      selectedSession = await lookup(env, "SESSIONS", `{session_id}='${quote(selected.session_id)}'`);
      const f = selectedSession.fields || {};
      if (excluded([f.session_type_raw, f["Session Type"], f.job_type, f.model_work_lane].join(" "))) return analysis;
    } catch { return hold("canonical_binding_lookup_incomplete"); }
  }
  if (analysis.customer?.status !== "matched" || !analysis.links?.client) return hold("canonical_client_required");
  const precheck = analysis.proof_precheck || {};
  if (!precheck.complete || precheck.status === "needs_review") return hold("duplicate_check_incomplete_or_conflicting");
  const canonical = precheck.status === "duplicate" ? precheck.canonical : null;
  const explicitIds = [...new Set(text(contextText).match(/\bsess[-_][A-Za-z0-9_-]+\b/g) || [])];
  if (!canonical && explicitIds.length !== 1) {
    const held = hold("explicit_session_or_exact_duplicate_required");
    // Preserve a narrowly checked suggestion for the owner, NOT an automatic binding.
    // The absence of a session reference/verified original must still prevent money
    // association. Never use display name, amount alone, or a group sender as identity.
    const owner = analysis.customer || {}, c = analysis.canonical_payment || {}, sf = selectedSession?.fields || {};
    const image = analysis.classification || {}, amount = Number(analysis.extraction?.amount_thb);
    const verifiedLineIdentity = owner.client_record_id === analysis.links.client
      && (owner.source === "clients.line_user_id" || (owner.source === "members.line_id"
        && Boolean(analysis.links.member) && owner.member_record_id === analysis.links.member));
    if (explicitIds.length || text(contextText) || sourceContext !== "direct_user_image_without_context"
      || !verifiedLineIdentity || !analysis.accepted || image.gate !== "accept" || image.is_payment_evidence !== true
      || image.image_class !== "bank_transfer_slip" || !(Number(image.confidence) >= .8)
      || !/^[a-f0-9]{64}$/i.test(evidenceSha256) || precheck.status !== "clear"
      || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(Date.parse(analysis.extraction?.paid_at))
      || pi.ambiguous !== false || !stages.has(pi.inferred_stage)
      || analysis.job_correlation?.status !== "exact" || analysis.job_correlation?.candidate_count !== 1
      || !selectedSession || selectedSession.id !== selected.session_record_id || selectedSession.id !== analysis.links.session
      || text(sf.session_id) !== selected.session_id || ids(sf.Client).length !== 1 || ids(sf.Client)[0] !== analysis.links.client
      || stopped(sf["Session Status"] || sf.session_state) || !/(pending|confirm|book|active|upcoming|scheduled|ready|deposit|await)/i.test(text(sf.session_state || sf["Session Status"]))
      || c.status !== "exact" || c.session_id !== selected.session_id || c.payment_stage !== pi.inferred_stage
      || !c.payment_ref || text(sf.payment_ref) !== c.payment_ref || !c.payment_record_id) return held;
    try {
      const row = await lookup(env, "PAYMENTS", `{payment_ref}='${quote(c.payment_ref)}'`), f = row.fields || {};
      const clientIds = ids(f.Client), memberIds = ids(f.Member || f.member);
      if (row.id !== c.payment_record_id || text(f.session_id) !== c.session_id
        || text(f.payment_ref || f["Payment Reference"]) !== c.payment_ref
        || text(f.payment_stage || f.payment_type) !== c.payment_stage
        || Number(f.amount_thb ?? f.Amount) !== amount
        || text(f.payment_status || f["Payment Status"]).toLowerCase() !== "pending"
        || text(f["Verification Status"]).toLowerCase() !== "pending_review"
        || text(f["Payment Intent Status"]).toLowerCase() !== "pending confirmation"
        || (clientIds.length !== 0 && (clientIds.length !== 1 || clientIds[0] !== analysis.links.client))
        || (memberIds.length !== 0 && (memberIds.length !== 1 || memberIds[0] !== analysis.links.member))) return held;
      // Keep the suggestion separate from selected, links, and canonical_payment.
      // Persisted proof remains pending and the operator must explicitly attach it.
      return { ...held, job_correlation: { ...held.job_correlation,
        review_candidate: { session_id: c.session_id, job_id: selected.job_id || null,
          model_name: selected.model_name || null, job_date: selected.job_date || null,
          start_time: selected.start_time || null, payment_stage: c.payment_stage,
          reason: "direct_line_current_pending_intent_review_only" } } };
    } catch { return held; }
  }
  if (canonical && explicitIds.length && (explicitIds.length !== 1 || explicitIds[0] !== canonical.session_id)) return hold("explicit_session_conflict");
  try {
    const sessionId = canonical?.session_id || explicitIds[0];
    const session = selectedSession?.fields?.session_id === sessionId ? selectedSession : await lookup(env, "SESSIONS", `{session_id}='${quote(sessionId)}'`), sf = session.fields || {};
    if (excluded([sf.session_type_raw, sf["Session Type"], sf.job_type, sf.model_work_lane].join(" "))) return analysis;
    if (text(sf.session_id) !== sessionId || ids(sf.Client).length !== 1 || ids(sf.Client)[0] !== analysis.links.client || stopped(sf["Session Status"] || sf.session_state)) return hold("session_identity_or_state_conflict");
    let stage, duplicate = null, canonicalPayment = { status: "unresolved", reason: "evidence_only_binding" };
    if (canonical) {
      const original = await lookup(env, "PAYMENT_PROOFS", `{proof_id}='${quote(precheck.primary_proof_id)}'`), of = original.fields || {};
      const incoming = paymentProofIdentity({ fields: { note: JSON.stringify({ schema: "line_payment_evidence_v4", evidence_sha256: evidenceSha256, extraction: { ...analysis.extraction, bank_transaction_ref: analysis.extraction?.payment_ref } }) } });
      const prior = paymentProofIdentity(original);
      const conflict = incoming.amount !== null && prior.amount !== null && Math.abs(incoming.amount - prior.amount) > .009
        || incoming.at !== null && prior.at !== null && incoming.at !== prior.at
        || incoming.bankRef && prior.bankRef && incoming.bankRef !== prior.bankRef
        || incoming.bank && prior.bank && incoming.bank !== prior.bank
        || incoming.receiverBank && prior.receiverBank && incoming.receiverBank !== prior.receiverBank;
      const sameImage = incoming.hash && incoming.hash === prior.hash;
      const sameTransfer = incoming.bankRef && incoming.bankRef === prior.bankRef && incoming.bank && incoming.bank === prior.bank
        && incoming.amount !== null && prior.amount !== null && incoming.at !== null && incoming.at === prior.at;
      if (conflict || !(sameImage || sameTransfer)) return hold("original_evidence_changed_or_incomplete");
      const payment = await lookup(env, "PAYMENTS", `{payment_ref}='${quote(canonical.payment_ref)}'`), pay = balancePayment(payment, env);
      if (canonical.session_record_id !== session.id || payment.id !== canonical.payment_record_id || pay.ref !== canonical.payment_ref || !pay.verified || pay.sessionId !== sessionId || !stages.has(pay.stage) || pay.stage !== canonical.payment_stage
        || ids(payment.fields?.Client).length !== 1 || ids(payment.fields?.Client)[0] !== analysis.links.client || text(of.proof_id) !== precheck.primary_proof_id
        || ids(of.session).length !== 1 || ids(of.session)[0] !== session.id || ids(of.Client).length !== 1 || ids(of.Client)[0] !== analysis.links.client
        || ids(of.payment).length !== 1 || ids(of.payment)[0] !== payment.id || text(of.payment_ref) !== pay.ref
        || !["verified", "approved", "official_verified"].includes(text(of.status).toLowerCase()) || !(Number(pay.amount) > 0) || Number(of.amount_thb) !== Number(pay.amount)
        || excluded(of.note)) return hold("verified_original_required");
      stage = pay.stage;
      duplicate = { proof_id: text(of.proof_id), proof_record_id: original.id, payment_ref: pay.ref, amount_thb: Number(pay.amount) };
    } else {
      // An amount, a display name, or an inferred stage alone never selects a job.
      const explicitStages = slipStages(contextText);
      if (explicitStages.length !== 1 || !analysis.extraction?.payment_ref || !(Number(analysis.extraction?.amount_thb) > 0) || precheck.status !== "clear") return hold("explicit_stage_and_transfer_evidence_required");
      stage = explicitStages[0];
      const existing = analysis.canonical_payment;
      if (existing?.status === "exact") {
        if (existing.session_id !== sessionId || existing.payment_stage !== stage) return hold("existing_payment_context_conflict");
        const row = await lookup(env, "PAYMENTS", `{payment_ref}='${quote(existing.payment_ref)}'`), f = row.fields || {};
        if (row.id !== existing.payment_record_id || text(f.session_id) !== sessionId || ids(f.Client).length !== 1 || ids(f.Client)[0] !== analysis.links.client
          || text(f.payment_stage || f.payment_type) !== stage || Number(f.amount_thb ?? f.Amount) !== Number(analysis.extraction.amount_thb)
          || stopped(f.payment_status || f["Payment Status"])) return hold("existing_payment_context_conflict");
        canonicalPayment = existing; // Existing pending intent link, never a new Payment or approval.
      }
    }
    const binding = { schema: "proof_session_binding_v1", session_id: sessionId, session_record_id: session.id, client_record_id: analysis.links.client, payment_stage: stage,
      duplicate_of: duplicate, actor: "system:line-evidence", bound_at: now, evidence_checked: true, money_truth_changed: false,
      reason: duplicate ? "exact_evidence_verified_original" : "explicit_session_and_canonical_client", source: "line_automatic_evidence_v1" };
    return { ...analysis, links: { ...analysis.links, session: session.id, payment: canonicalPayment.payment_record_id || "" }, session_binding: binding,
      // Received duplicates carry no money link; review always opens the pending LINE proof.
      canonical_payment: canonicalPayment,
      proof_precheck: { ...precheck, primary_proof_id: proofId, review_url: null },
      review_summary: { ...analysis.review_summary, job_correlation_status: "exact", session_id: sessionId, payment_stage: stage },
      payment_intelligence: { ...pi, inferred_stage: stage, tracking_kind: `job_${stage}`, official_verification_required: true, may_mark_paid: false },
      job_correlation: { status: "exact", reason: binding.reason, candidate_count: 1, selected: { session_id: sessionId, session_record_id: session.id }, candidates: [] },
      automatic_job_binding: { status: "bound", basis: binding.reason, duplicate: Boolean(duplicate), money_truth_changed: false } };
  } catch { return hold("canonical_binding_lookup_incomplete"); }
}
