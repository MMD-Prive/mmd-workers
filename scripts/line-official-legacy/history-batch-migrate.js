#!/usr/bin/env node

const { AirtableClient } = require("./dry-run-import.js");
const { materializeHistoricalRecordV2 } = require("./history-materializer-v2.js");
const { materializeHistoricalRecord } = require("./history-materializer.js");

const HISTORY_REVIEWS_TABLE = process.env.AIRTABLE_HISTORY_REVIEWS_TABLE_ID || "tblnpDFQMpo8AmNQv";
const STAGING_TABLE = process.env.AIRTABLE_LINE_OFC_CLIENT_IMPORT_STAGING_TABLE_ID || "tbl1u0foFBvgFpT9G";
const BATCH_SCHEMA = "history_batch_migration_v2_service_detail";
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const MAX_REVIEW_SCAN = 10000;
const SESSIONS_TABLE=process.env.AIRTABLE_TABLE_SESSIONS||"tblC98mKWbzmPuNzX";
const PAYMENTS_TABLE=process.env.AIRTABLE_TABLE_PAYMENTS||"tblWGGJJOx5eBvBZJ";
const POINTS_TABLE=process.env.AIRTABLE_TABLE_POINTS_LEDGER||"tbl5dfnwjUFMLbnWL";

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function selectName(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return clean(value.name || value.value || value.id);
  return clean(value);
}

function linkedIds(value) {
  return (Array.isArray(value) ? value : []).map((item) => clean(item?.id || item)).filter(Boolean);
}

function formulaString(value) {
  return `"${clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function parseArgs(argv) {
  const out = { apply: false, pointsReconcile:false, paymentPointsAudit:false, afterPaymentRecordId:"", limit: DEFAULT_LIMIT, afterHistoryReviewId: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") out.apply = true;
    if (arg === "--points-reconcile") out.pointsReconcile = true;
    if (arg === "--payment-points-audit") out.paymentPointsAudit = true;
    if (arg === "--after-payment-record-id") out.afterPaymentRecordId = argv[index + 1];
    if (arg === "--limit") out.limit = Number(argv[index + 1]);
    if (arg === "--after-history-review-id") out.afterHistoryReviewId = argv[index + 1];
  }
  out.limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(out.limit) || DEFAULT_LIMIT)));
  return out;
}

function isApprovedReview(fields = {}) {
  return selectName(fields.review_status).toLowerCase() === "approved" && selectName(fields.decision).toLowerCase() === "approve_service_history";
}

// Discovery only: a previously materialized service may have been recorded without
// Points. Never reinterpret an explicit rejection or automatically change approval.
function materializedPointsGap(row) {
  const f = row?.fields || {};
  if (selectName(f.review_status).toLowerCase() !== "materialized" ||
      selectName(f.decision).toLowerCase() !== "approve_service_history" ||
      selectName(f.payment_review_status).toLowerCase() !== "approved" ||
      selectName(f.payment_coverage_status).toLowerCase() !== "complete") return null;
  const pointsStatus = selectName(f.points_review_status).toLowerCase();
  if (!["approved","not_applicable"].includes(pointsStatus)) return null;
  const amount = Number(f.approved_service_amount_thb);
  const paid = Number(f.approved_payment_amount_thb);
  if (!Number.isFinite(amount) || !(amount > 0) || !Number.isFinite(paid) ||
      Math.abs(amount-paid) > 0.001) return null;
  let audit;
  try { audit = JSON.parse(f.materialization_result_json || "{}"); } catch { return null; }
  if (audit?.points_skipped !== true || clean(audit.points_record_id) ||
      !clean(audit.session_record_id) || !clean(audit.payment_record_id) ||
      linkedIds(f.Client).length !== 1) return null;
  if (pointsStatus === "approved" && Math.abs(Number(f.approved_points_eligible_amount_thb || 0)-amount) > 0.001) return null;
  return {
    history_review_id: clean(f.history_review_id),
    client_record_id: linkedIds(f.Client)[0],
    session_record_id: clean(audit.session_record_id),
    payment_record_id: clean(audit.payment_record_id),
    reviewed_service_amount_thb: amount,
    state: pointsStatus === "approved" ? "recheck_posted_ledger_and_replay_existing_authority" : "points_decision_required",
    // No points estimate is a grant: historical aggregate and per-event rows,
    // reversals, carry, service exclusions, and identity must be reconciled first.
    external_write: false,
  };
}

function classifyError(error) {
  const code = clean(error?.code || error?.message || error);
  if (code.includes("HISTORY_POINTS_OUT_OF_ORDER_REBUILD_REQUIRED")) return "wallet_rebuild_required";
  if (code.includes("HISTORY_PAYMENT_COVERAGE_INCOMPLETE") || code.includes("HISTORY_EXPLICIT_PAYMENT_DECISION_REQUIRED") || code.includes("HISTORY_HISTORICAL_PAYMENT_NOT_APPROVED")) return "payment_evidence_incomplete";
  if (code.includes("HISTORY_POINTS_CANONICAL_MEMBER_ID_REQUIRED")) return "member_wallet_required";
  if (code.includes("HISTORY_CANONICAL_CLIENT") || code.includes("HISTORY_IDENTITY")) return "identity_review_required";
  return "review_required";
}

async function loadApprovedReviews(airtable) {
  const rows = await airtable.list(HISTORY_REVIEWS_TABLE, { maxRecords: String(MAX_REVIEW_SCAN) });
  if (rows.length >= MAX_REVIEW_SCAN) throw coded("HISTORY_REVIEW_SCAN_CEILING_REACHED");
  return {
    approved: rows.filter((row) => isApprovedReview(row.fields || {}))
      .sort((a, b) => clean(a.fields?.history_review_id).localeCompare(clean(b.fields?.history_review_id))),
    pointsGaps: rows.map(materializedPointsGap).filter(Boolean),
    reviewScanCount: rows.length,
    reviews: rows,
  };
}

async function resolveImportId(airtable, review) {
  const stagingIds = linkedIds(review?.fields?.["LINE OFC Import Row"]);
  if (stagingIds.length !== 1) throw coded("HISTORY_BATCH_STAGING_LINK_REQUIRED");
  const rows = await airtable.list(STAGING_TABLE, {
    filterByFormula: `RECORD_ID()=${formulaString(stagingIds[0])}`,
    maxRecords: "2",
  });
  if (rows.length !== 1) throw coded("HISTORY_BATCH_STAGING_ROW_NOT_UNIQUE");
  const importId = clean(rows[0]?.fields?.import_id);
  if (!importId) throw coded("HISTORY_BATCH_IMPORT_ID_REQUIRED");
  return importId;
}

// Never create a replacement job/payment for a historical award. Reuse exact
// previously materialized records and reject ambiguous or overlapping wallet evidence.
async function guardHistoricalPointsReplay(airtable, gap, plan) {
  const session = plan?.writes?.session, payment = plan?.writes?.payment, points = plan?.writes?.points;
  if (!session || !payment || !points ||
      plan.canonical_client_id !== gap.client_record_id ||
      Number(points.eligible_amount_thb) !== gap.reviewed_service_amount_thb ||
      !clean(points.member_id) || !clean(points.idempotency_key)) throw coded("HISTORY_POINTS_REPLAY_PLAN_MISMATCH");
  const ss = await airtable.list(SESSIONS_TABLE,{maxRecords:"2",filterByFormula:`{session_id}=${formulaString(session.session_id)}`});
  const pp = await airtable.list(PAYMENTS_TABLE,{maxRecords:"2",filterByFormula:`{Payment Reference}=${formulaString(payment["Payment Reference"])}`});
  const s=ss[0]?.fields||{}, p=pp[0]?.fields||{};
  const sameClient=x=>linkedIds(x).length===1&&linkedIds(x)[0]===gap.client_record_id;
  if(ss.length!==1||pp.length!==1||ss[0].id!==gap.session_record_id||pp[0].id!==gap.payment_record_id||
      !sameClient(s.Client)||!sameClient(p.Client)||
      selectName(s["Session Status"]).toLowerCase()!=="completed"||
      selectName(s.payment_status).toLowerCase()!=="paid"||
      selectName(p["Payment Status"]).toLowerCase()!=="paid"||
      selectName(p.import_review_status).toLowerCase()!=="approved"||
      clean(p.session_id)!==clean(session.session_id)||
      Math.abs(Number(s.amount_thb ?? s["Total Amount"])-gap.reviewed_service_amount_thb)>0.001||
      Math.abs(Number(p.Amount)-gap.reviewed_service_amount_thb)>0.001||
      !Number.isFinite(Number(s.amount_thb ?? s["Total Amount"]))||!Number.isFinite(Number(p.Amount)))
    throw coded("HISTORY_POINTS_REPLAY_ORIGINAL_RECORDS_MISMATCH");
  const wallet=clean(points.member_id), email=clean(points.member_email).toLowerCase();
  const matchWallet=email?`OR({member_id}=${formulaString(wallet)},LOWER({member_email}&"")=${formulaString(email)})`:`{member_id}=${formulaString(wallet)}`;
  const formula=`OR({payment_ref}=${formulaString(points.payment_ref)},{session_id}=${formulaString(points.session_id)},AND(${matchWallet},LEFT({idempotency_key},25)="historical_note_total_v2:"))`;
  const prior=await airtable.list(POINTS_TABLE,{maxRecords:"3",filterByFormula:formula});
  if(prior.length){
    const x=prior[0]?.fields||{};
    if(prior.length===1&&clean(x.idempotency_key)===points.idempotency_key&&clean(x.member_id)===wallet&&
       Number(x.eligible_amount_thb)===Number(points.eligible_amount_thb)&&selectName(x.transaction_status).toLowerCase()==="posted")
      return {already_posted:true};
    throw coded("HISTORY_POINTS_REPLAY_OVERLAP_REVIEW_REQUIRED");
  }
  return {already_posted:false};
}

async function reconcileMaterializedPoints({airtable, apply, limit, cursor, gapRows, reviews, materializePoints=materializeHistoricalRecord, guardReplay=guardHistoricalPointsReplay}) {
  if (apply) throw coded("HISTORY_POINTS_RECONCILE_READ_ONLY");
  const ordered=gapRows.filter(g=>g.history_review_id>clean(cursor)).sort((a,b)=>a.history_review_id.localeCompare(b.history_review_id));
  const batch=ordered.slice(0,limit), results=[];
  for(const gap of batch){
    if(gap.state!=="recheck_posted_ledger_and_replay_existing_authority"){results.push({...gap,status:"points_decision_required",ok:false});continue;}
    try{
      const review=reviews.find(r=>clean(r.fields?.history_review_id)===gap.history_review_id);
      const importId=await resolveImportId(airtable,review);
      const dry=await materializePoints({importId,historyReviewId:gap.history_review_id,apply:false,airtable});
      const guard=await guardReplay(airtable,gap,dry.plan);
      if(guard.already_posted){results.push({...gap,status:"already_posted",ok:true});continue;}
      results.push({...gap,status:"dry_run_ready",ok:true});
    }catch(error){results.push({...gap,status:classifyError(error),ok:false,error:clean(error?.code||error?.message||error)});}
  }
  return {ok:results.every(x=>x.ok),schema:BATCH_SCHEMA,dry_run:!apply,
    processed:batch.length,total_matching:ordered.length,results,
    next_after_history_review_id:ordered.length>batch.length?batch.at(-1)?.history_review_id:"",
    safety:{auto_approval:false,existing_jobs_and_payments_only:true,external_write:false,entitlement_write:false}};
}


// Read-only coverage audit for trusted service payments. A candidate is never
// an award: total may include membership, credits, discounts, tips or reversals.
// Reuse the canonical Payments, Sessions, Members and Entitlements tables.
const MEMBERS_TABLE=process.env.AIRTABLE_TABLE_MEMBERS_ID||"tblgWc5VRon5o8Mhk";
const ENTITLEMENTS_TABLE=process.env.AIRTABLE_MEMBER_ENTITLEMENTS_TABLE_ID||"tblNImdF9PKAxhXGi";
const LIVE_SERVICE_STAGES=new Set(["deposit","final","full"]);
function canonicalStage(v) { const s=selectName(v).toLowerCase(); return s==="balance"?"final":s; }
function lower(v) { return clean(v).toLowerCase(); }
function matching(rows,key,value) { return rows.filter(r=>clean(r?.fields?.[key])===value); }
function uniqueValues(xs) { return [...new Set(xs.filter(Boolean))]; }
function canonicalWalletId(f={}) {
  const ids=uniqueValues([f.member_id,f["Member ID"]].filter(v=>typeof v==="string").map(clean));
  return ids.length===1?ids[0]:"";
}
function walletCandidate({payment,session,members,entitlements}) {
  const p=payment.fields||{},s=session.fields||{};
  const pc=linkedIds(p.Client), sc=linkedIds(s.Client);
  if(pc.length>1||sc.length!==1||(pc.length===1&&pc[0]!==sc[0]))return {state:"identity_conflict"};
  const client=sc[0], linked=linkedIds(p.Member);
  if(linked.length>1)return {state:"identity_conflict"};
  const emails=uniqueValues([p["Member Email"],p.member_email,s.email].map(lower));
  if(emails.length>1)return {state:"identity_conflict"};
  const direct=members.filter(m=>
    linked.includes(m.id)||linkedIds(m.fields?.Clients).includes(client)||
    (clean(s.member_id)&&canonicalWalletId(m.fields)===clean(s.member_id))||
    (emails.length&&[m.fields?.email,m.fields?.["Contact Email"]].map(lower).includes(emails[0])));
  const ent=entitlements.filter(e=>linkedIds(e.fields?.client).includes(client));
  const memberIds=uniqueValues([...direct.map(r=>canonicalWalletId(r.fields)),...ent.map(r=>clean(r.fields?.member_id))]);
  const linkedEnt=uniqueValues(ent.flatMap(e=>linkedIds(e.fields?.member)));
  if(memberIds.length>1||linkedEnt.length>1)return {state:"identity_conflict"};
  if(memberIds.length!==1)return {state:"wallet_missing"};
  const rows=members.filter(m=>canonicalWalletId(m.fields)===memberIds[0]);
  if(rows.length!==1||direct.some(d=>d.id!==rows[0].id)||linked.some(id=>id!==rows[0].id)||linkedEnt.some(id=>id!==rows[0].id))return {state:"identity_conflict"};
  if(clean(s.member_id)&&clean(s.member_id)!==memberIds[0])return {state:"identity_conflict"};
  if(emails.length&&![rows[0].fields?.email,rows[0].fields?.["Contact Email"]].map(lower).includes(emails[0]))return {state:"identity_conflict"};
  const clients=linkedIds(rows[0].fields?.Clients);
  if(clients.length&&(!clients.includes(client)||clients.length>1))return {state:"identity_conflict"};
  return {state:"wallet_candidate",member_id:memberIds[0],client_record_id:client};
}

function auditVerifiedPaymentGaps({payments,sessions,members,entitlements,ledger}) {
  const candidates=[],counts={};
  const bump=k=>{counts[k]=(counts[k]||0)+1;};
  for(const row of payments) {
    const p=row.fields||{};
    const stage=canonicalStage(p.payment_stage||p.payment_type);
    if(lower(selectName(p["Payment Status"]))!=="paid"||lower(selectName(p["Verification Status"]))!=="verified"||!LIVE_SERVICE_STAGES.has(stage))continue;
    const ref=clean(p["Payment Reference"]),sid=clean(p.session_id);
    const amount=Number(p.Amount);
    let state="",wallet={};
    if(!ref||!sid||!Number.isFinite(amount)||amount<=0)state="payment_evidence_incomplete";
    else if(matching(payments,"Payment Reference",ref).length!==1)state="duplicate_payment_reference";
    else if(matching(ledger,"payment_ref",ref).length) {
      const rows=matching(ledger,"payment_ref",ref);
      state=rows.length===1&&lower(selectName(rows[0].fields?.transaction_status))==="posted"?"ledger_reference_present":"ledger_reference_conflict";
    } else {
      const ss=matching(sessions,"session_id",sid);
      if(ss.length!==1)state="session_missing_or_ambiguous";
      else {
        wallet=walletCandidate({payment:row,session:ss[0],members,entitlements});
        const overlaps=matching(ledger,"session_id",sid).length>0||
          (wallet.member_id&&ledger.some(l=>canonicalWalletId(l.fields)===wallet.member_id&&clean(l.fields?.idempotency_key).startsWith("historical_note_total_v2:")));
        if(overlaps)state="ledger_overlap_review";
        else if(p.needs_billing_review||linkedIds(p["MMD — Client Credits"]).length||clean(p["Package Code"])||clean(p.tips_remark))state="net_eligible_amount_review";
        else state=wallet.state;
      }
    }
    bump(state);
    candidates.push({payment_record_id:row.id,session_id:sid,stage,amount_thb:amount,state,
      // A missing ledger is not evidence of how much should be awarded.
      points_award_authorized:false});
  }
  return {counts,candidates};
}

async function readAuditTable(airtable,table,fields) {
  const query={maxRecords:String(MAX_REVIEW_SCAN)};
  fields.forEach((field,i)=>query[`fields[${i}]`]=field);
  const rows=await airtable.list(table,query);
  if(!Array.isArray(rows)||rows.length>=MAX_REVIEW_SCAN)throw coded("POINTS_PAYMENT_AUDIT_SCAN_INCOMPLETE");
  return rows;
}

async function runPaymentPointsAudit({airtable,apply=false,limit=DEFAULT_LIMIT,cursor=""}) {
  if(apply)throw coded("POINTS_PAYMENT_AUDIT_READ_ONLY");
  const [payments,sessions,members,entitlements,ledger]=await Promise.all([
    readAuditTable(airtable,PAYMENTS_TABLE,["Payment Reference","Payment Status","Verification Status","payment_stage","payment_type","session_id","Amount","Member","Member Email","Client","needs_billing_review","MMD — Client Credits","Package Code","tips_remark"]),
    readAuditTable(airtable,SESSIONS_TABLE,["session_id","Client","member_id","email"]),
    readAuditTable(airtable,MEMBERS_TABLE,["member_id","Clients","email","Contact Email"]),
    readAuditTable(airtable,ENTITLEMENTS_TABLE,["client","member","member_id"]),
    readAuditTable(airtable,POINTS_TABLE,["payment_ref","session_id","member_id","transaction_status","idempotency_key"]),
  ]);
  const report=auditVerifiedPaymentGaps({payments,sessions,members,entitlements,ledger});
  const remaining=report.candidates.filter(x=>x.payment_record_id>clean(cursor)).sort((a,b)=>a.payment_record_id.localeCompare(b.payment_record_id));
  const results=remaining.slice(0,limit);
  return {ok:true,dry_run:true,schema:"points_payment_coverage_audit_v1",payment_count:payments.length,
    ledger_count:ledger.length,counts:report.counts,results,
    next_after_payment_record_id:remaining.length>results.length?results.at(-1)?.payment_record_id:"",
    safety:{external_write:false,points_grant:false,eligible_net_amount_not_inferred:true,expiry_policy:"existing_365_days",black_card_protection_unchanged:true}};
}

async function runHistoryBatchMigration({
  apply = false,
  pointsReconcile = false,
  paymentPointsAudit = false,
  afterPaymentRecordId = "",
  limit = DEFAULT_LIMIT,
  afterHistoryReviewId = "",
  airtable = new AirtableClient(),
  materialize = materializeHistoricalRecordV2,
  materializePoints = materializeHistoricalRecord,
  guardReplay = guardHistoricalPointsReplay,
} = {}) {
  const boundedLimit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(limit) || DEFAULT_LIMIT)));
  if (paymentPointsAudit) return runPaymentPointsAudit({airtable,apply,limit:boundedLimit,cursor:afterPaymentRecordId});
  const { approved, pointsGaps, reviewScanCount, reviews } = await loadApprovedReviews(airtable);
  if(pointsReconcile)return reconcileMaterializedPoints({airtable,apply,limit:boundedLimit,cursor:afterHistoryReviewId,gapRows:pointsGaps,reviews,materializePoints,guardReplay});
  const remaining = approved.filter((row) => clean(row.fields?.history_review_id) > clean(afterHistoryReviewId));
  const batch = remaining.slice(0, boundedLimit);
  const results = [];

  for (const review of batch) {
    const historyReviewId = clean(review.fields?.history_review_id);
    try {
      const importId = await resolveImportId(airtable, review);
      const result = await materialize({ importId, historyReviewId, apply, airtable });
      results.push({
        history_review_id: historyReviewId,
        import_id: importId,
        status: apply ? "materialized" : "dry_run_ready",
        ok: true,
        result,
      });
    } catch (error) {
      results.push({
        history_review_id: historyReviewId,
        status: classifyError(error),
        ok: false,
        error: clean(error?.code || error?.message || error),
      });
    }
  }

  const processed = batch.length;
  const next = remaining.length > processed ? clean(batch.at(-1)?.fields?.history_review_id) : "";
  return {
    ok: results.every((item) => item.ok),
    schema: BATCH_SCHEMA,
    dry_run: !apply,
    approved_reviews_seen: approved.length,
    review_scan_count: reviewScanCount,
    review_scan_may_be_truncated: false,
    materialized_points_gap_count: pointsGaps.length,
    materialized_points_gaps: pointsGaps.slice(0, MAX_LIMIT),
    processed,
    succeeded: results.filter((item) => item.ok).length,
    blocked: results.filter((item) => !item.ok).length,
    next_after_history_review_id: next,
    results,
    safety: {
      auto_approval: false,
      materialized_points_gaps_read_only: true,
      approved_reviews_only: true,
      bounded_limit: boundedLimit,
      service_detail_source: "approved_fields_only",
      duplicate_sessions_for_multi_model: false,
      entitlement_write: false,
    },
  };
}

function coded(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    const result = await runHistoryBatchMigration(args);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, schema: BATCH_SCHEMA, error: clean(error?.code || error?.message || error) }, null, 2)}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  BATCH_SCHEMA,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  classifyError,
  isApprovedReview,
  materializedPointsGap,
  guardHistoricalPointsReplay,
  auditVerifiedPaymentGaps,
  runPaymentPointsAudit,
  parseArgs,
  resolveImportId,
  runHistoryBatchMigration,
};
