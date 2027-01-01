import test from "node:test";
import assert from "node:assert/strict";
import {
  legacyCandidate,
  privateCandidate,
  consoleInboxCandidate,
  detectExplicitCancellation,
  findOrphanPaymentProofs,
  runMemberHistoryRecovery,
  notePointSummary,
  __test,
} from "./src/member-history-recovery.js";

const CLIENT_ID = "rec12345678901234";
const LINE_ID = `U${"a".repeat(32)}`;

class FakeDb {
  constructor() {
    this.tables = new Map();
  }

  rows(table) {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table);
  }

  async list(table, { formula = "" } = {}) {
    const rows = this.rows(table);
    if (table === "tblC98mKWbzmPuNzX") {
      const ids = [...formula.matchAll(/'([^']+)'/g)].map((match) => match[1]);
      return rows.filter((row) => ids.includes(row.fields.session_id) || ids.includes(row.fields.imported_source_ref));
    }
    if (table === "tbl5dfnwjUFMLbnWL") return rows;
    return rows;
  }

  async findOne(table, formula) {
    const match = formula.match(/'([^']+)'/);
    const key = match?.[1];
    const rows = this.rows(table).filter((row) => row.fields.history_review_id === key);
    return rows.length === 1 ? rows[0] : null;
  }

  async create(table, fields) {
    const row = {
      id: `rec${String(this.rows(table).length + 1).padStart(14, "0")}`,
      fields: { ...fields },
    };
    this.rows(table).push(row);
    return row;
  }

  async update(table, id, fields) {
    const row = this.rows(table).find((item) => item.id === id);
    if (!row) throw new Error("missing_fake_row");
    row.fields = { ...row.fields, ...fields };
    return row;
  }
}

test("legacy note is a completed occurrence without requiring an old slip", async () => {
  const candidate = legacyCandidate({
    id: "recAAAAAAAAAAAAAA",
    fields: {
      import_id: "line-import-1",
      raw_note: "งานกับ Model A 1,500 บาท วันที่ 1/8/2026",
      line_renamed_name: "คุณเอ็ม",
      historical_events_json: JSON.stringify({
        amounts: [{ type: "service", amount: 1500 }],
        dates: ["2026-08-01"],
        payment_refs: [],
        service_details: { model_text: "Model A", service_type: "companion" },
      }),
      reconciled_service_amount: 1500,
    },
  }, CLIENT_ID, LINE_ID);
  const [normalized] = await __test.normalizeAndDedupeCandidates([candidate]);
  const db = new FakeDb();
  const result = await __test.processNoteCandidate({
    db,
    candidate: normalized,
    trigger: "login",
    now: new Date("2026-09-14T03:00:00Z"),
  });
  assert.equal(result.kind, "materialized");
  assert.equal(db.rows("tblC98mKWbzmPuNzX").length, 1);
  assert.equal(db.rows("tblC98mKWbzmPuNzX")[0].fields["Session Status"], "Completed");
  assert.equal(db.rows("tblnpDFQMpo8AmNQv")[0].fields.review_status, "materialized");
});

test("an explicit cancel marker excludes the job and points", async () => {
  assert.equal(detectExplicitCancellation("งานยกเลิก ลูกค้าแจ้งแล้ว"), true);
  assert.equal(detectExplicitCancellation("เลื่อนคิวไปสัปดาห์หน้า"), true);
  const candidate = legacyCandidate({
    id: "recBBBBBBBBBBBBBB",
    fields: {
      import_id: "line-import-cancel",
      raw_note: "งานยกเลิก 2,000 บาท",
      historical_events_json: JSON.stringify({
        amounts: [{ type: "service", amount: 2000 }],
        dates: ["2026-08-02"],
      }),
      service_amount: 2000,
    },
  }, CLIENT_ID, LINE_ID);
  const [normalized] = await __test.normalizeAndDedupeCandidates([candidate]);
  const db = new FakeDb();
  const result = await __test.processNoteCandidate({
    db,
    candidate: normalized,
    trigger: "login",
    now: new Date(),
  });
  assert.equal(result.kind, "cancelled");
  assert.equal(db.rows("tblC98mKWbzmPuNzX").length, 0);
  assert.deepEqual(notePointSummary([normalized]), {
    eligible_amount_thb: 0,
    points: 0,
    rate_thb_per_point: 100,
    expires: true,
  });
});

test("LINE OFC note is authoritative even when no slip exists", () => {
  const candidate = consoleInboxCandidate({
    id: "recLINEOFCHISTORY1",
    createdTime: "2026-08-03T03:00:00.000Z",
    fields: {
      line_user_id: LINE_ID,
      intent: "note_only",
      admin_note: "งานเสร็จ Model A 30,000 บาท",
    },
  }, CLIENT_ID, LINE_ID);
  assert.equal(candidate.source_kind, "line_ofc");
  assert.equal(candidate.service_amount_thb, 30000);
  assert.equal(candidate.cancelled, false);
  assert.equal(notePointSummary([candidate]).points, 300);
});

test("first LINE login is source-ready even when no Client or Member wallet is linked", async () => {
  const db = new FakeDb();
  db.rows("tblFHmfpB2TTrzO2e").push({
    id: "recLINEOFCUNLINKED1",
    createdTime: "2026-08-03T03:00:00.000Z",
    fields: {
      line_user_id: LINE_ID,
      intent: "note_only",
      admin_note: "งานเสร็จ Model A 30,000 บาท วันที่ 3/8/2026",
    },
  });
  const result = await runMemberHistoryRecovery({
    env: {},
    store: db,
    lineUserId: LINE_ID,
    trigger: "login",
    now: new Date("2026-09-14T03:00:00Z"),
  });
  assert.notEqual(result.reason, "identity_not_linked");
  assert.equal(result.state, "reconciled");
  assert.equal(result.historical_points_recovered, 300);
  assert.equal(result.current_points_total, 300);
  assert.equal(result.materialized_count, 0);
});

test("historical points use the combined note total and existing expiry policy", () => {
  const result = notePointSummary([
    { note_present: true, cancelled: false, points_eligible_amount_thb: 1550 },
    { note_present: true, cancelled: false, points_eligible_amount_thb: 950 },
    { note_present: true, cancelled: true, points_eligible_amount_thb: 9000 },
  ]);
  assert.equal(result.eligible_amount_thb, 2500);
  assert.equal(result.points, 25);
  assert.equal(result.expires, true);
});

test("aggregate historical points are updated idempotently instead of duplicated", async () => {
  const db = new FakeDb();
  const wallet = { member_id: "MMD-1", member_email: "member@example.com" };
  const target = { points: 25, eligible_amount_thb: 2500 };
  const first = await __test.reconcileHistoricalPointsTotal({
    db,
    wallet,
    clientId: CLIENT_ID,
    pointsTarget: target,
    now: new Date("2026-09-14T03:00:00Z"),
  });
  const second = await __test.reconcileHistoricalPointsTotal({
    db,
    wallet,
    clientId: CLIENT_ID,
    pointsTarget: target,
    now: new Date("2026-09-14T04:00:00Z"),
  });
  assert.equal(first.current_points_total, 25);
  assert.equal(first.historical_points_added, 25);
  assert.equal(second.current_points_total, 25);
  assert.equal(second.historical_points_added, 0);
  assert.equal(db.rows("tbl5dfnwjUFMLbnWL").length, 1);
  assert.equal(db.rows("tbl5dfnwjUFMLbnWL")[0].fields.expires_at, "2027-09-14T03:00:00.000Z");
});

test("verified slip with no note match remains orphan evidence for later stitching", () => {
  const proofs = [{
    id: "recPPPPPPPPPPPPPP",
    fields: {
      amount_thb: 3200,
      paid_at: "2026-08-05",
      payment_ref: "PAY-X",
      Client: [CLIENT_ID],
    },
  }];
  const orphans = findOrphanPaymentProofs(proofs, [{
    cancelled: false,
    service_amount_thb: 1500,
    service_date: "2026-08-01",
    payment_ref: "",
  }]);
  assert.equal(orphans.length, 1);
});

test("private history candidate follows the same note-first rule", () => {
  const candidate = privateCandidate({
    id: "recCCCCCCCCCCCCCC",
    fields: {
      "Import ID": "private-1",
      "Raw LINE Notes": "งาน private model เรียบร้อย 12,000 บาท",
      "Service History Candidate JSON": JSON.stringify({
        service_amount_thb: 12000,
        service_date: "2026-07-20",
        model_name: "Model B",
      }),
    },
  }, CLIENT_ID, LINE_ID);
  assert.equal(candidate.note_present, true);
  assert.equal(candidate.cancelled, false);
  assert.equal(candidate.points_eligible_amount_thb, 12000);
});

test("public recovery status includes total points policy but never raw evidence", () => {
  const status = __test.publicStatus({
    state: "review_required",
    source_note_count: 5,
    current_points_total: 325,
    historical_points_recovered: 250,
    raw_note: "private",
    line_user_id: LINE_ID,
  });
  assert.equal(status.current_points_total, 325);
  assert.equal(status.points_expire, true);
  assert.equal(status.history_window_years, 5);
  assert.equal("raw_note" in status, false);
  assert.equal("line_user_id" in status, false);
});


test('reviewed private note refresh creates history and points once, and corrections update the same records',async()=>{
 const db=new FakeDb(),kv=new Map();
 db.rows('tblVv58TCbwh5j1fS').push({id:CLIENT_ID,fields:{line_user_id:LINE_ID,'Contact Email':'fixture@example.com'}});
 db.rows('tblgWc5VRon5o8Mhk').push({id:'recMemberFixture',fields:{member_id:'MMD-FIXTURE','Contact Email':'fixture@example.com'}});
 db.rows('tbl1u0foFBvgFpT9G').push({id:'recIdentityOnly',fields:{import_id:'identity-only',raw_row_json:JSON.stringify({identity_only:true})}});
 const note={id:'recPrivateNote',fields:{'Import ID':'fixture-note','Source Hash':'fixture-hash','Raw LINE Notes':'บริการ MMD เสร็จแล้ว fixture note','Service History Candidate JSON':JSON.stringify({service_date:'2026-09-01',service_amount_thb:2500})}};
 db.rows('tblOs8yyLK09SKrCt').push(note);
 const env={LIFF_IDENTITY_KV:{get:async(k,t)=>kv.has(k)?(t==='json'?JSON.parse(kv.get(k)):kv.get(k)):null,put:async(k,v)=>kv.set(k,v),delete:async k=>kv.delete(k)}};
 const run=now=>runMemberHistoryRecovery({env,store:db,lineUserId:LINE_ID,forceSourceRefresh:true,now:new Date(now)});
 const first=await run('2026-09-14T03:00:00Z');assert.equal(first.current_points_total,25);assert.equal(first.state,'reconciled');
 const again=await run('2026-09-14T04:00:00Z');assert.equal(again.current_points_total,25);assert.equal(again.historical_points_added,0);
 assert.equal(db.rows('tbl5dfnwjUFMLbnWL').length,1);assert.equal(db.rows('tblC98mKWbzmPuNzX').length,1);assert.equal(db.rows('tblnpDFQMpo8AmNQv').length,1);
 note.fields['Service History Candidate JSON']=JSON.stringify({service_date:'2026-09-01',service_amount_thb:3000});
 const corrected=await run('2026-09-14T05:00:00Z');assert.equal(corrected.current_points_total,30);assert.equal(db.rows('tbl5dfnwjUFMLbnWL').length,1);assert.equal(db.rows('tblC98mKWbzmPuNzX')[0].fields.amount_thb,3000);
});

test('refresh does not revive an unchanged expired points aggregate',async()=>{
 const db=new FakeDb(),wallet={member_id:'MMD-FIXTURE'},pointsTarget={points:25,eligible_amount_thb:2500};
 await __test.reconcileHistoricalPointsTotal({db,wallet,clientId:CLIENT_ID,pointsTarget,now:new Date('2025-09-01T00:00:00Z')});
 const result=await __test.reconcileHistoricalPointsTotal({db,wallet,clientId:CLIENT_ID,pointsTarget,now:new Date('2026-10-24T00:00:00Z')});
 assert.equal(result.current_points_total,0);assert.equal(db.rows('tbl5dfnwjUFMLbnWL')[0].fields.expires_at,'2026-09-01T00:00:00.000Z');
});


test('refresh reports an existing recovery as in progress and never releases its lock',async()=>{
 let deletes=0,writes=0;
 const env={LIFF_IDENTITY_KV:{get:async()=>({started_at:new Date().toISOString(),state:'reconciled',current_points_total:999}),put:async()=>{writes++},delete:async()=>{deletes++}}};
 const result=await runMemberHistoryRecovery({env,store:new FakeDb(),lineUserId:LINE_ID,forceSourceRefresh:true});
 assert.equal(result.state,'in_progress');assert.equal(result.current_points_total,null);assert.equal(deletes,0);assert.equal(writes,0);
});

test("LINE IDs, timestamps and links cannot become spend or points",()=>{
  const read = (admin_note,intent="create_session") => consoleInboxCandidate({
    id:"recExample",createdTime:"2026-04-12T00:00:00Z",fields:{intent,admin_note,
      payload_json:JSON.stringify({source_message_id:"6746855123456789",source_user_id:"U6335256",sent_text:"9999999 บาท"})}
  },CLIENT_ID,LINE_ID);
  assert.equal(read("","note_only"),null);
  for(const note of ["งาน 2026-04-12 0812345678","งาน https://example.org/6335256","มัดจำ 8000 บาท หน้างาน 17000 บาท"]){
    const c=read(note);
    assert.equal(c.service_amount_thb,0);
    assert.equal(c.detail_review_needed,true);
    assert.equal(notePointSummary([c]).points,0);
  }
  assert.equal(read("งาน 25,000 บาท ref 6746855").service_amount_thb,25000);
  assert.equal(read("งาน ฿47,500.50").service_amount_thb,47500.5);
});

test("repeat login preserves a reversed history lot while its source review remains approved", async () => {
  const db = new FakeDb();
  const wallet = { member_id: "MMD-FIXTURE" };
  db.rows("tblVv58TCbwh5j1fS").push({ id: CLIENT_ID, fields: { line_user_id: LINE_ID } });
  db.rows("tblgWc5VRon5o8Mhk").push({ id: "recMemberFixture", fields: wallet });
  const inbox = {
    id: "recInboxFixture",
    fields: { intent: "service", payload_json: JSON.stringify({ source_message_id: "63187141234567890" }) },
  };
  db.rows("tblFHmfpB2TTrzO2e").push(inbox);
  const [candidate] = await __test.normalizeAndDedupeCandidates([consoleInboxCandidate(inbox, CLIENT_ID, LINE_ID)]);
  const review = { id: "recReviewFixture", fields: {
    history_review_id: candidate.history_review_id, review_status: "approved",
    approved_points_eligible_amount_thb: 6318714,
  } };
  db.rows("tblnpDFQMpo8AmNQv").push(review);
  const ledger = db.rows("tbl5dfnwjUFMLbnWL");
  ledger.push({ id: "recReversed", fields: { ...wallet, points: 63187, eligible_amount_thb: 6318714,
    idempotency_key: `historical_note_total_v2:${CLIENT_ID}`, transaction_status: "reversed",
    reversed_at: "2026-09-10T00:00:00Z", posted_at: "2026-09-01T00:00:00Z", expires_at: "2027-09-01T00:00:00Z",
  } });
  ledger.push({ id: "recOther", fields: { ...wallet, points: 24, transaction_status: "posted" } });
  const before = structuredClone(ledger);
  for (const day of ["14", "15"]) {
    const result = await runMemberHistoryRecovery({
      store: db, lineUserId: LINE_ID, memberId: wallet.member_id, now: new Date(`2026-09-${day}T08:00:00Z`),
    });
    assert.equal(result.trigger, "login");
    assert.equal(result.current_points_total, 24);
    assert.deepEqual(ledger, before);
    assert.equal(result.historical_points_added, 0);
    assert.equal(db.rows("tblnpDFQMpo8AmNQv").length, 1);
    assert.equal(review.fields.review_status, "approved");
  }
});

test("explicit zero and malformed structured amounts cannot award fallback points", () => {
  for (const amount of [0, "ref6318714"]) {
    const candidate = consoleInboxCandidate({ fields: {
      intent: "service", service_amount_thb: amount, note: "งาน 4,500 บาท",
    } }, CLIENT_ID, LINE_ID);
    assert.equal(candidate.points_eligible_amount_thb, 0);
  }
});
