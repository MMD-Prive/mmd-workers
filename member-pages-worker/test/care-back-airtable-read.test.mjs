import test from 'node:test';
import assert from 'node:assert/strict';
import {readOwnerFacts} from '../src/care-back-airtable-read.js';
const member_id='fixture',line_id='U'+'a'.repeat(32),payment_ref='pay_fixture',session_id='session_fixture';
const env={LIFF_RENEWAL_OWNER_PAIR:member_id+':'+line_id,LIFF_RENEWAL_OWNER_PREVIEW:'true',AIRTABLE_BASE_ID:'appsV1ILPRfIjkaYg',AIRTABLE_API_KEY:'mock'};
const session={memberId:member_id,lineUserId:line_id,memberExists:true,memberProfile:{tier:'Premium'},paymentSnapshot:{paymentRef:payment_ref,sessionId:session_id,packageCode:'premium',paymentStage:'membership'}};
const now=Date.parse('2027-01-01T00:00:00+07:00');
const record=(id,fields)=>({id,fields});
function fixture(){
 const campaign_id='6-years-care-back',claim_id='claim',member=['member'],applied_at='2026-11-01T10:00:00Z';
 const rows={
 tblgWc5VRon5o8Mhk:[record('member',{line_id,member_id,'Membership Tier':'Premium','Date Joined':'2026-09-29','Membership Status':'Active'})],
 tblNImdF9PKAxhXGi:[record('term',{member,member_id,payment_ref,package_code:'premium',campaign_code:campaign_id,'Campaign Claim':['claim'],benefit_applied_at:applied_at,extension_months:12})],
 tblTH1LGJikBI0rly:[record('claim',{claim_id,campaign_id,matched_member_id:member_id,approved_months:12,claim_status:'benefit_applied',applied_at})],
 tblc2iGQJs2b9XpgA:[record('application',{campaign_id,claim_id,applied_at,status:'applied',benefit_type:'membership_extension','Campaign Claim':['claim'],'MMD — Member Entitlements':['term']})],
 tblWGGJJOx5eBvBZJ:[record('payment',{Member:member,Amount:2500,payment_ref,session_id,payment_stage:'membership','Package Code':'Premium','Payment Status':'Paid','Verification Status':'Verified','Payment Date':'2026-12-12'})],
 tblXjQFwo0A2cHseh:[record('renewal',{line_user_id:line_id,renewal_session_id:session_id,liff_intent:'renew',requested_package:'premium',renewal_amount_thb:2500,'Member Entitlement':['term']})],
 tblfJfM4Sqag9zrLi:[record('proof',{member,payment:['payment'],amount_thb:2500,paid_at:'2026-12-12',status:'verified',payment_ref,'MMD — LIFF Renewal Sessions':['renewal']})],
 tblBKz15qVNQPhbAf:[record('event',{Action:'payment_review_decision',Target:'payment_proof',Result:'success',Reason:'approve','Source Ref':'payment-review:fixture','Event ID':'mmdpr_sample','Created At (ISO)':'2026-12-31T23:59:59+07:00',
 'Before JSON':JSON.stringify({proof_record_id:'proof',payment_ref,payment_stage:'membership'}),
 'After JSON':JSON.stringify({payment_ref,session_id,payment_stage:'membership',authority:'payments-worker',money_truth_changed:true})})]};
 const calls=[];
 const read=(s=session,e=env)=>readOwnerFacts(e,s,now,async (url,o)=>{
   const table=url.split('/').at(-2);calls.push([url,o.method,JSON.parse(o.body)]);
   return Response.json({records:rows[table]});
 });
 return {read,rows,calls};
}
test('Reads only scoped listRecords and returns non-identifying facts, never a grant',async()=>{
 const {read,calls}=fixture();
 assert.deepEqual(await read(),{joinedBefore:true,extended:true,payment:'verified_payment'});
 assert.equal(calls.length,8);
 for(const [url,method,body] of calls){
  assert.match(url,/^https:\/\/api\.airtable\.com\/v0\/appsV1ILPRfIjkaYg\/tbl\w+\/listRecords$/);
  assert.equal(method,'POST');assert.ok(body.filterByFormula && body.fields.length);assert.equal(body.records,undefined);
 }
});
test('No network for wrong owner, missing permission or stale session',async()=>{
 const {read,calls}=fixture();
 for(const patch of [{memberId:'other'},{lineUserId:'U'+'b'.repeat(32)},{readGraceOnly:true},{memberExists:false}])
  assert.equal(await read({...session,...patch}),null);
 assert.equal(await read(session,{...env,LIFF_RENEWAL_OWNER_PREVIEW:'false'}),null);
 assert.equal(calls.length,0);
});
test('Cross-account, ambiguous identity, missing links, reversals, deadline and conflicting prices fail closed',async()=>{
 for(const [table,field,value,want] of [
 ['tblgWc5VRon5o8Mhk','line_id','other',null],['tblgWc5VRon5o8Mhk','Membership Tier','Standard',null],
 ['tblfJfM4Sqag9zrLi','MMD — LIFF Renewal Sessions',[],'session_review'],
 ['tblfJfM4Sqag9zrLi','amount_thb',1000,'review'],['tblfJfM4Sqag9zrLi','member',['other'],'review'],
 ['tblXjQFwo0A2cHseh','Member Entitlement',['other'],'review'],['tblXjQFwo0A2cHseh','line_user_id','other','review'],
 ['tblBKz15qVNQPhbAf','Created At (ISO)','2027-01-01T00:00:00+07:00','review'],
 ['tblWGGJJOx5eBvBZJ','payment_ref','other','review']]){
   const {read,rows}=fixture();rows[table][0].fields[field]=value;const out=await read();
   assert.equal(want===null?out:out.payment,want);
 }
 const {read,rows}=fixture();rows.tblc2iGQJs2b9XpgA[0].fields.reversed_at='2026-12-01';
 assert.equal((await read()).extended,false);
 rows.tblgWc5VRon5o8Mhk.push(rows.tblgWc5VRon5o8Mhk[0]);assert.equal(await read(),null);
});
