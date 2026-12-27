// Local harness only. No outbound HTTP, real credentials or persistent records.
import './load-worker-text.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {jobsFor} from './public-service/store.mjs';
import {signMarker} from './public-service/marker.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
const {default:baseWorker,createQaWorker,VerifyFoldDevelopingQueue}=await import('./worker/worker.mjs');
const {readPrivateModelJobs}=await import('./worker/private-handoff/served-adapter.mjs');
const requests=new AsyncLocalStorage();
// Only chain the other in-memory harness. Never forward to the native fetch.
const otherFixture=globalThis.fetch?.mockScopeOnly===true?globalThis.fetch:null;
globalThis.fetch=async (url,opts)=>{
 const data=requests.getStore();
 if(!data && otherFixture)return otherFixture(url,opts);
 // Only the synthetic LINE exchange is accepted in this isolated test context.
 if(data?.mockLogin && url==='https://api.line.me/oauth2/v2.1/verify' && opts?.method==='POST' &&
    opts.body.get('id_token')===data.mockLogin && opts.body.get('client_id')==='2010864852'){
   return Response.json({aud:'2010864852',iss:'https://access.line.me',exp:Math.floor(Date.now()/1000)+600,
     sub:'U'+randomBytes(16).toString('hex')});
 }
 if(!data || (opts?.method??'GET')!=='GET')throw Error('offline_mock');
 const u=new URL(url);
 if(u.hostname!=='api.airtable.com')throw Error('offline_mock');
 const jobs=u.pathname.endsWith('/tblZU6gaBh7FDaCeB');
 if(!jobs && !u.pathname.endsWith('/tblyoWmq4mmUG1y1T'))throw Error('unknown_mock_table');
 data.counts.tables++;
 return Response.json({records:jobs?data.jobs:data.bookings});
};
globalThis.fetch.mockScopeOnly=true;
const origin='https://my-model-developing-console-qa.malemodel-bkk.workers.dev';
export const root='/sigil/model/console/fold';
export async function fixture(side,{approve=true,actions,previewFactory,approvedRecordId}={}) {
 const priv=side==='sigil',model=priv?'model_B':'model_A',client='client_demo';
 // Obtain a cookie once via the unchanged QA exchange, then replay that same cookie on refresh.
 const secret=randomBytes(24).toString('hex'),mockLogin=randomBytes(20).toString('hex');
 const exchange=await requests.run({mockLogin},()=>baseWorker.fetch(new Request(origin+'/v1/model/liff/exchange',{
   method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({idToken:mockLogin})
 }),{QA_SESSION_KEY:secret},{}));
 assert.equal(exchange.status,200);
 const issued=exchange.headers.get('set-cookie');
 assert.ok(issued?.includes('Secure; HttpOnly; SameSite=Lax'));
 const cookie=issued.split(';')[0],account=cookie.split('=')[1].split('.')[0],reference=account.slice(0,32);
 assert.ok(/^[0-9a-f]{64}$/.test(account));
 const preview=previewFactory?.({model,account,side});
 const worker=preview?createQaWorker(preview):baseWorker;
 const ref='booking_A',privateRef='privateqa_'+'1'.repeat(64);
 const sid=priv?'job_'+privateRef:'qa_'+ref;
 const counts={public:0,private:0,tables:0};
 const marker={schema:'member_booking_owner_v2',scope:'public',owner:'a'.repeat(64),fingerprint:'b'.repeat(64),client_id:client,model_id:model};
 marker.signature=await signMarker(secret,ref,marker);
 const booking={id:'booking_record',fields:{booking_ref:ref,lane:'public',line_or_member_id:client,'Selected Model ID':model,resolver_payload_json:JSON.stringify({my_mmd_owner:marker})}};
 const row={fields:{session_id:'qa_'+ref,booking_ref:ref,model_id:model,client_id:client,model_session_state:'confirmed','Booking Request':[booking.id],public_format:'Studio · A',city:'Bangkok'}};
 const db={jobs:priv?[]:[row],bookings:[booking],counts};
 const rows=new Map();
 const queue=new VerifyFoldDevelopingQueue({storage:{transaction:fn=>fn({get:k=>rows.get(k),put:(k,v)=>rows.set(k,v),delete:k=>rows.delete(k)})}});
 const identity={accountRef:account,modelRecordId:approvedRecordId??('rec'+'2'.repeat(14)),modelId:model,environment:'developing',modelLabel:'QA fixture'};
 const privateRow={ref:privateRef,lane:'private',session_id:'job_'+privateRef,status:'confirmed',modelId:'private_B',model:'Studio · B'};
 const records=new Map([['private-qa/v1/job/'+privateRef,privateRow]]);
 const repo={list:async()=>({objects:[...records.keys()].map(key=>({key}))}),get:async k=>records.has(k)?{json:async()=>records.get(k)}:null};
 const counters={};
 const env={
   CF_VERSION_METADATA:{id:'local-r5'},VERIFY_FOLD_DEVELOPING_ENABLED:'true',
   QA_SESSION_KEY:secret,QA_MODEL_BY_REF:{[reference]:model},VERIFY_FOLD_QA_ASSIGNED_REFS:[account],
   VERIFY_FOLD_QA_ADMIN:{authorize:async()=>({environment:'developing',role:'owner'})},
   VERIFY_FOLD_QA_IDENTITY:{resolve:async a=>a===account?identity:null},
   VERIFY_FOLD_DEVELOPING_QUEUE:{getByName:r=>{assert.equal(r,reference);return {fetch:(url,opts)=>queue.fetch(new Request(url,opts))}}},
   VERIFY_FOLD_ASSETS:{fetch:async req=>{
     const name=new URL(req.url).pathname.slice(1);
     assert.match(name,/^[\w.-]+$/);counters[name]=(counters[name]||0)+1;
     return new Response(readFileSync(new URL('./worker/assets/'+name,import.meta.url)));
   }},
   PRIVATE_HANDOFF_QA:'true',PRIVATE_QA_MODEL_BY_VERIFIED_ID:priv?{[model]:'private_B'}:{},
   MODEL_JOBS_QA:{async jobs(id){
     assert.equal(id,model);counts.public++;
     const jobs=await requests.run(db,()=>jobsFor({QA_ENABLED:'true',AIRTABLE_API_KEY:'mock',AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES:secret},'model',id));
     // Optional response cases exist only in this mock RPC. Never synthesize grants in Worker.
     if(actions!==undefined)for(const job of jobs)job.allowed_actions=actions;
     return jobs;
   }},
   PRIVATE_BOOKING_QA:{async readJobs(id,ref){
     counts.private++;assert.equal(id,'private_B');assert.equal(ref,null);
     const result=await readPrivateModelJobs({QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_STORAGE:repo},id,ref);
     if(actions!==undefined)for(const job of result.data.jobs)job.allowed_actions=actions;
     return result;
   }}
 };
 function call(path,opts={}){
   const headers={Origin:origin,Cookie:cookie,...opts.headers};
   return worker.fetch(new Request(origin+path,{...opts,headers}),env,{});
 }
 const admin=(action,details={})=>call('/qa/admin/verify-fold/'+action,{method:'POST',body:JSON.stringify({reference,...details})});
 if(approve){
   assert.equal((await call(root)).status,403);
   assert.deepEqual(counts,{public:0,private:0,tables:0});
   const review=await admin('lookup');assert.equal(review.status,200);
   const {reviewId}=await review.json();
   assert.equal((await admin('approve',{reviewId})).status,200);
 }
 return {side,model,preview,call,admin,counts,counters,sid,db,row,booking,env,identity,privateRow};
}
