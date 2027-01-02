import { test } from "node:test";
import assert from "node:assert/strict";
import fixture, { createArchiveFixtureSession } from "../src/index.mjs";
import { writeReconciliationAudit } from "../../auth-worker/src/member-reconciliation-audit.js";
import { syncLineOfcFollowers } from "../../member-dashboard-chat-worker/src/line-ofc-follower-sync.mjs";
import { archiveExpiredKenjiLineIngressTraces } from "../../member-dashboard-chat-worker/src/kenji-line-ingress-trace.mjs";
const now = new Date("2026-12-28T00:00:00Z");
const auditInput = { member_email:"synthetic@example.invalid", actor:"lifecycle_cron", reason:"resolver_authoritative",
  plan:{drive:{grant:[],revoke:[]},telegram:{grant:[],revoke:[]}}, ok:true };
function setup() {
  const fixture = createArchiveFixtureSession();
  const objects = new Map();
  const bucket = { async put(key,body) { objects.set(key,body); }, async get(key) {
    return objects.has(key) ? { text: async()=>objects.get(key) } : null;
  }};
  const env = { AIRTABLE_BASE_ID:"app_auth_staging_fixture", MMD_AIRTABLE_ARCHIVE_QA_BASE_ID:"app_auth_staging_fixture",
    MMD_AIRTABLE_ARCHIVE_MODE:"qa", AIRTABLE_API_KEY:"synthetic-only", LINE_CHANNEL_ACCESS_TOKEN:"synthetic-only",
    AIRTABLE_HTTP:fixture.airtable, LINE_HTTP:fixture.line, MMD_AIRTABLE_ARCHIVE:bucket };
  return {fixture,objects,env};
}
test("existing Kenji fixture: all three archive flows, readback and preserved protected traces", async()=>{
  const {fixture,objects,env}=setup();
  const audit=await writeReconciliationAudit(env,auditInput);
  assert.equal(audit.archived,true);
  assert.equal(JSON.parse(objects.get(audit.archive_key)).fields.Result,"success");
  const first=await syncLineOfcFollowers(env);
  const second=await syncLineOfcFollowers(env);
  assert.equal(first.receipt_written,true);
  assert.equal(second.cached_unsupported,true);
  const trace=await archiveExpiredKenjiLineIngressTraces(env,now);
  assert.equal(trace.deleted,1);
  assert.equal(JSON.parse(objects.get(trace.archive_key)).records[0].id,"rec00000000000001");
  assert.deepEqual(fixture.counts,{lineCalls:1,writes:1,reads:2,deletes:1});
  assert.deepEqual(fixture.remaining(),["rec00000000000002","rec00000000000003","rec00000000000004"]);
  assert.equal((await archiveExpiredKenjiLineIngressTraces(env,now)).deleted,0);
  assert.equal(objects.size,3);
});
test("production base denied without any fixture or R2 mutation",async()=>{
  const {fixture,objects,env}=setup();
  env.AIRTABLE_BASE_ID=env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID="appsV1ILPRfIjkaYg";
  await assert.rejects(writeReconciliationAudit(env,auditInput),/archive_qa_isolation_required/);
  assert.equal((await syncLineOfcFollowers(env)).reason,"archive_qa_isolation_required");
  assert.equal((await archiveExpiredKenjiLineIngressTraces(env,now)).skipped,true);
  assert.deepEqual(fixture.counts,{lineCalls:0,writes:0,reads:0,deletes:0});
  assert.equal(objects.size,0);
});
test("R2 readback failure preserves trace and writes audit to synthetic fallback",async()=>{
  const {fixture,env}=setup();
  env.MMD_AIRTABLE_ARCHIVE.get=async()=>null;
  const audit=await writeReconciliationAudit(env,auditInput);
  assert.equal(audit.archived,undefined);
  assert.equal(fixture.counts.writes,1);
  await assert.rejects(archiveExpiredKenjiLineIngressTraces(env,now),/archive_readback_mismatch/);
  assert.equal(fixture.counts.deletes,0);
  assert.equal(fixture.remaining().length,4);
});
test("source revision after R2 archive blocks delete",async()=>{
  const {fixture,env}=setup();
  const original=env.AIRTABLE_HTTP.fetch;
  env.AIRTABLE_HTTP={async fetch(req){
    const response=await original(req);
    if(new URL(req.url).searchParams.get("filterByFormula")?.startsWith("OR(")){
      const data=await response.json(); data.records[0].fields.safe_error="changed";
      return Response.json(data);
    }
    return response;
  }};
  await assert.rejects(archiveExpiredKenjiLineIngressTraces(env,now),/archive_trace_changed/);
  assert.equal(fixture.counts.deletes,0);
});
test("member fixture remains read only; direct production and protected table mutation denied",async()=>{
  const {fixture:session}=setup();
  const init={method:"POST",headers:{authorization:"Bearer synthetic-only"},body:'{"records":[{"fields":{}}]}'};
  assert.equal((await fixture.fetch(new Request("https://api.airtable.com/v0/app_auth_staging_fixture/Members",init))).status,405);
  assert.equal((await session.airtable.fetch(new Request("https://api.airtable.com/v0/app_auth_staging_fixture/Members",init))).status,403);
  assert.equal((await session.airtable.fetch(new Request("https://api.airtable.com/v0/appsV1ILPRfIjkaYg/tbl2yGlf8XyswZ0Yw",init))).status,403);
  assert.equal((await session.airtable.fetch(new Request("https://api.airtable.com/v0/app_auth_staging_fixture/tblPpkRvqCoTKVlzj?records%5B%5D=rec00000000000002",{method:"DELETE",headers:init.headers}))).status,403);
});
