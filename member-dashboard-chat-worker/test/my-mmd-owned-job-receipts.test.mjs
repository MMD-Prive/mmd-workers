import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedJobReceipts} from '../src/my-mmd-owned-job-receipts.mjs';
import {memberJobHistory} from '../../member-pages-worker/src/owned-job-history.js';
const line='U'+'a'.repeat(32),member='MMD-TEST',cookie='__Host-mmd_liff_session=test';
const item={date:'2026-12-01',total:10000,deposit:3000,paid:3000,received:3000,credit:0,creditPaid:0,creditBonus:0,left:7000,receiptOnly:false,job:'job-1',action:{url:'https://not-for-display.example'}};
const req=(suffix='',opts={})=>new Request('https://mmdbkk.com/api/member/app/owned-job-receipts'+suffix,{headers:{cookie},...opts});
function setup(){let owner={lineUserId:line,memberId:member},onRead=()=>{};
 const pagesEnv={AUTH_SERVICE_MEMBER_TO_PAYMENTS:'test',PAYMENTS_WORKER:{fetch:async r=>{
  assert.equal((await r.json()).line_user_id,line);onRead();return Response.json({ok:true,authority:'owned_jobs_v1',items:[item]});}}};
 return {env:{MEMBER_PAGES_WORKER:{fetch:r=>memberJobHistory(r,pagesEnv,async()=>owner)}},switchOwner:()=>{owner=null},duringRead:fn=>{onRead=fn}};
}
test('member-pages verifies owner, response strips account and checkout action',async()=>{
 const x=setup(),r=await ownedJobReceipts(req(),x.env);assert.equal(r.status,200);const data=await r.json();
 assert.equal(data.items.length,1);assert.equal(data.items[0].received,3000);assert(!JSON.stringify(data).includes(line));
 assert(!JSON.stringify(data).includes('action'));assert(!JSON.stringify(data).includes('job-1'));assert.match(r.headers.get('cache-control'),/no-store/);
});
test('unknown session, browser-selected owner and state-changing method fail closed',async()=>{
 const x=setup();x.switchOwner();assert.equal((await ownedJobReceipts(req(),x.env)).status,401);
 assert.equal((await ownedJobReceipts(req('?memberId=other'),x.env)).status,404);
 assert.equal((await ownedJobReceipts(req('',{method:'POST',headers:{cookie}}),x.env)).status,405);
});
test('missing service, malformed values and unavailable evidence do not fabricate receipts',async()=>{
 assert.equal((await ownedJobReceipts(req(),{})).status,503);
 const env={MEMBER_PAGES_WORKER:{fetch:async()=>Response.json({ok:true,items:[{...item,left:1},null]})}};
 assert.deepEqual((await (await ownedJobReceipts(req(),env)).json()).items,[null,null]);
 env.MEMBER_PAGES_WORKER.fetch=async()=>new Response('',{status:503});assert.equal((await ownedJobReceipts(req(),env)).status,503);
});
test('switching account during upstream read suppresses the response',async()=>{
 const x=setup();x.duringRead(x.switchOwner);
 assert.equal((await ownedJobReceipts(req(),x.env)).status,401);
});
