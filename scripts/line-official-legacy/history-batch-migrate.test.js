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
