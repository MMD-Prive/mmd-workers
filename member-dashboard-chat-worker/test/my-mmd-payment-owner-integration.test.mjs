import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {ownedJobReceipts} from '../src/my-mmd-owned-job-receipts.mjs';
import {memberJobHistory} from '../../member-pages-worker/src/owned-job-history.js';
import {readCouponOwner} from '../../member-pages-worker/src/member-app-api-runtime.js';

function setup(){
 const secret='test-secret-only-'.repeat(3),mac=s=>createHmac('sha256',secret).update(s).digest('hex');
 const users={a:{member:'TEST-A',line:'U'+'1'.repeat(32)},b:{member:'TEST-B',line:'U'+'2'.repeat(32)}};
 const entries=new Map(Object.entries(users).map(([k,u])=>['liff:session:'+mac('session:'+k),{
  expires_at:Date.now()+60000,member_exists:true,member_id:u.member,line_user_id:u.line,identity_key:mac('identity:'+u.line),
  member_profile:{membership_worlds:{schema:'member_worlds_v1'},display_name:'Test',tier:'Premium',membership_status:'active',payment_history:[{date:'2026-12-01',title:'Membership',amount:2999,status:'verified'}]}
 }]));
 let release,startedResolve,delay=false,calls=0;
 const started=new Promise(r=>startedResolve=r),wait=new Promise(r=>release=r);
 const env={LIFF_SESSION_SECRET:secret,LIFF_IDENTITY_KV:{get:async key=>entries.get(key)||null},AUTH_SERVICE_MEMBER_TO_PAYMENTS:'test',PAYMENTS_WORKER:{fetch:async()=>{
  calls++;if(delay){startedResolve();await wait}
  return Response.json({ok:true,authority:'owned_jobs_v1',items:[{date:'2026-12-01',total:10000,deposit:3000,received:3000,paid:3000,credit:0,creditPaid:0,creditBonus:0,left:7000}]});
 }}};
 const gateway={MEMBER_PAGES_WORKER:{fetch:r=>memberJobHistory(r,env,readCouponOwner)}};
 const read=(path,token,binding)=>ownedJobReceipts(new Request('https://mmdbkk.com/api/member/app/'+path,{headers:{cookie:'__Host-mmd_liff_session='+token,...(binding?{'x-mmd-owner-binding':binding}:{})}}),gateway);
 return {read,started,release,delay:()=>{delay=true},calls:()=>calls};
}
for(const user of ['a','b'])test('payment center uses verified '+user+' session without Set-Cookie',async()=>{
 const x=setup();const binding=(await (await x.read('receipt-owner',user)).json()).binding;
 const result=await x.read('payment-center-read',user,binding);assert.equal(result.status,200);assert.equal(result.headers.get('set-cookie'),null);
 const data=await result.json();assert.equal(data.schema,'mmd_member_payments_v1');assert.equal(data.records[0].amount_thb,2999);assert.equal(x.calls(),0);
});
test('switch while receipt waits blocks stale binding under the new session',async()=>{
 const x=setup();const binding=(await (await x.read('receipt-owner','a')).json()).binding;
 x.delay();const pending=x.read('owned-job-receipts','a',binding);await x.started;
 const changed=await x.read('receipt-owner','b',binding);assert.equal(changed.status,401);
 x.release();assert.equal((await pending).status,200);
 const center=await x.read('payment-center-read','b',binding);assert.equal(center.status,401);
});
