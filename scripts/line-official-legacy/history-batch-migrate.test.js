const test = require("node:test");
const assert = require("node:assert/strict");

const { classifyError, runHistoryBatchMigration } = require("./history-batch-migrate.js");

function review(id, stagingId, fields = {}) {
  return {
    id: `rec-${id}`,
    fields: {
      history_review_id: id,
      review_status: "approved",
      decision: "approve_service_history",
      "LINE OFC Import Row": [stagingId],
      ...fields,
    },
  };
}

class FakeAirtable {
  constructor() {
    this.reviews = [
      review("hist-001", "recSTAGE1"),
      review("hist-002", "recSTAGE2"),
      review("hist-003", "recSTAGE3", { review_status: "pending" }),
    ];
    this.staging = {
      recSTAGE1: { id: "recSTAGE1", fields: { import_id: "import-001" } },
      recSTAGE2: { id: "recSTAGE2", fields: { import_id: "import-002" } },
    };
  }

  async list(table, options = {}) {
    if (table === "tblnpDFQMpo8AmNQv") return this.reviews;
    if (table === "tbl1u0foFBvgFpT9G") {
      const recordId = String(options.filterByFormula || "").match(/\"([^\"]+)\"/)?.[1];
      return this.staging[recordId] ? [this.staging[recordId]] : [];
    }
    return [];
  }
}

test("batch is approved-review-only, bounded and dry-run by default", async () => {
  const airtable = new FakeAirtable();
  const calls = [];
  const materialize = async (input) => {
    calls.push(input);
    return { ok: true, dry_run: !input.apply };
  };
  const result = await runHistoryBatchMigration({ limit: 1, airtable, materialize });
  assert.equal(result.dry_run, true);
  assert.equal(result.approved_reviews_seen, 2);
  assert.equal(result.processed, 1);
  assert.equal(result.next_after_history_review_id, "hist-001");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].apply, false);
  assert.equal(result.safety.auto_approval, false);
  assert.equal(result.safety.entitlement_write, false);
});

test("batch resume cursor continues deterministically", async () => {
  const airtable = new FakeAirtable();
  const calls = [];
  const result = await runHistoryBatchMigration({
    afterHistoryReviewId: "hist-001",
    airtable,
    materialize: async (input) => {
      calls.push(input.historyReviewId);
      return { ok: true, dry_run: true };
    },
  });
  assert.deepEqual(calls, ["hist-002"]);
  assert.equal(result.next_after_history_review_id, "");
});

test("one blocked review is isolated and does not stop the batch", async () => {
  const airtable = new FakeAirtable();
  const result = await runHistoryBatchMigration({
    apply: true,
    airtable,
    materialize: async ({ historyReviewId }) => {
      if (historyReviewId === "hist-001") {
        const error = new Error("HISTORY_PAYMENT_COVERAGE_INCOMPLETE");
        error.code = "HISTORY_PAYMENT_COVERAGE_INCOMPLETE";
        throw error;
      }
      return { ok: true };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.processed, 2);
  assert.equal(result.blocked, 1);
  assert.equal(result.succeeded, 1);
  assert.equal(result.results[0].status, "payment_evidence_incomplete");
  assert.equal(result.results[1].status, "materialized");
});

test("known fail-closed conditions are classified for operations", () => {
  assert.equal(classifyError({ code: "HISTORY_POINTS_OUT_OF_ORDER_REBUILD_REQUIRED" }), "wallet_rebuild_required");
  assert.equal(classifyError({ code: "HISTORY_PAYMENT_COVERAGE_INCOMPLETE" }), "payment_evidence_incomplete");
  assert.equal(classifyError({ code: "HISTORY_POINTS_CANONICAL_MEMBER_ID_REQUIRED" }), "member_wallet_required");
});
test("materialized service recorded without Points is found, not written or silently approved", async () => {
  const airtable = new FakeAirtable();
  const p = {
    review_status: "materialized", Client: ["recCLIENT1"], payment_review_status: "approved",
    payment_coverage_status: "complete", approved_service_amount_thb: 10000,
    approved_payment_amount_thb: 10000, points_review_status: "not_applicable",
    materialization_result_json: JSON.stringify({session_record_id:"recSESSION1",
      payment_record_id:"recPAYMENT1", points_record_id:"", points_skipped:true}),
  };
  airtable.reviews.push(review("hist-004", "recSTAGE4", p));
  airtable.reviews.push(review("hist-005", "recSTAGE5", {...p, points_review_status:"rejected"}));
  airtable.reviews.push(review("hist-006", "recSTAGE6", {...p, payment_coverage_status:"partial"}));
  airtable.reviews.push(review("hist-007", "recSTAGE7", {...p, points_review_status:"approved",
    approved_points_eligible_amount_thb:10000}));
  airtable.reviews.push(review("hist-008", "recSTAGE8", {...p, materialization_result_json: JSON.stringify({
    session_record_id:"recSESSION8", payment_record_id:"recPAYMENT8",
    points_record_id:"recPOSTED8", points_skipped:false})}));
  const calls = [];
  const result = await runHistoryBatchMigration({apply:true, airtable, materialize: async input => {
    calls.push(input.historyReviewId); return {ok:true};
  }});
  assert.deepEqual(calls, ["hist-001","hist-002"]);
  assert.equal(result.materialized_points_gap_count,2);
  assert.deepEqual(result.materialized_points_gaps.map(g=>g.state), [
    "points_decision_required","recheck_posted_ledger_and_replay_existing_authority"
  ]);
  assert.equal(result.safety.materialized_points_gaps_read_only,true);
});

test("Points reconciliation dry-run paginates materialized gaps and never auto-approves", async()=>{
 const airtable=new FakeAirtable();
 const fields={review_status:"materialized",Client:["client"],payment_review_status:"approved",payment_coverage_status:"complete",
 approved_service_amount_thb:100,approved_payment_amount_thb:100,
 materialization_result_json:JSON.stringify({session_record_id:"session",payment_record_id:"payment",points_skipped:true})};
 airtable.reviews.push(review("hist-010","recSTAGE1",{...fields,points_review_status:"not_applicable"}));
 airtable.reviews.push(review("hist-011","recSTAGE2",{...fields,points_review_status:"approved",approved_points_eligible_amount_thb:100}));
 const calls=[];const materializePoints=async input=>{calls.push(input);return {plan:{}};};
 const guardReplay=async()=>({already_posted:false});
 const first=await runHistoryBatchMigration({pointsReconcile:true,limit:1,airtable,materializePoints,guardReplay});
 assert.equal(first.results[0].status,"points_decision_required");assert.equal(calls.length,0);
 const next=await runHistoryBatchMigration({pointsReconcile:true,afterHistoryReviewId:first.next_after_history_review_id,airtable,materializePoints,guardReplay});
 assert.equal(next.results[0].status,"dry_run_ready");assert.equal(calls[0].apply,false);
 assert.equal(next.safety.external_write,false);
 await assert.rejects(runHistoryBatchMigration({pointsReconcile:true,apply:true,airtable}),/HISTORY_POINTS_RECONCILE_READ_ONLY/);
});

const {auditVerifiedPaymentGaps,runPaymentPointsAudit}=require("./history-batch-migrate.js");
test("payment coverage finds canonical wallet candidates without awarding or guessing net spend",()=>{
 const row=(id,fields)=>({id,fields});
 const payment=(id,fields={})=>row(id,{"Payment Reference":id,"Payment Status":"Paid","Verification Status":"verified",payment_stage:"final",session_id:"s",Amount:150,Client:["c"],...fields});
 const session=row("session",{session_id:"s",Client:["c"]});
 const member=row("mem",{member_id:"canonical",Clients:["c"]});
 const ent=row("ent",{client:["c"],member:["mem"],member_id:"canonical"});
 const result=auditVerifiedPaymentGaps({payments:[payment("p1"),payment("p2",{payment_stage:"deposit"}),payment("p3",{"Package Code":"membership"}),payment("p4",{"Payment Status":"Refunded"}),payment("p5",{payment_stage:"membership"}),payment("p6",{Client:["wrong"]}),payment("posted"),payment("dup"),payment("dup")],
 sessions:[session],members:[member],entitlements:[ent],ledger:[row("l",{payment_ref:"posted",transaction_status:"posted"})]});
 assert.deepEqual(result.counts,{wallet_candidate:2,net_eligible_amount_review:1,identity_conflict:1,ledger_reference_present:1,duplicate_payment_reference:2});
 assert.ok(result.candidates.every(r=>r.points_award_authorized===false));
});
test("payment coverage flags overlapping historical aggregate, missing and conflicting wallets",()=>{
 const p={id:"payment",fields:{"Payment Reference":"pr","Payment Status":"Paid","Verification Status":"verified",payment_stage:"full",session_id:"s",Amount:150}};
 const s={id:"session",fields:{session_id:"s",Client:["c"]}};
 const m={id:"member",fields:{member_id:"wallet",Clients:["c"]}};
 const base={payments:[p],sessions:[s],members:[m],entitlements:[],ledger:[]};
 assert.equal(auditVerifiedPaymentGaps({...base,members:[]}).candidates[0].state,"wallet_missing");
 assert.equal(auditVerifiedPaymentGaps({...base,entitlements:[{fields:{client:["c"],member_id:"other"}}]}).candidates[0].state,"identity_conflict");
 assert.equal(auditVerifiedPaymentGaps({...base,ledger:[{fields:{member_id:"wallet",idempotency_key:"historical_note_total_v2:c"}}]}).candidates[0].state,"ledger_overlap_review");
});
test("payment coverage CLI rejects writes and uses bounded reads only",async()=>{
 const calls=[];
 const airtable={list:async(table,query)=>{calls.push({table,query});return []}};
 await assert.rejects(runPaymentPointsAudit({airtable,apply:true}),/POINTS_PAYMENT_AUDIT_READ_ONLY/);
 assert.equal(calls.length,0);
 const result=await runPaymentPointsAudit({airtable});
 assert.equal(calls.length,5);
 assert.ok(calls.every(c=>c.query.maxRecords==="10000"));
 assert.equal(result.safety.external_write,false);
 assert.equal(result.safety.points_grant,false);
});
