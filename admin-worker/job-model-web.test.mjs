import test from "node:test";
import assert from "node:assert/strict";
import {handleModelDirectFirstJobGate as handle} from "./src/model-direct-first-job-gate.js";
const base="https://www.mmdbkk.com",path="/sigil/confirm/job-model",endpoint='https://mmdbkk.com/v1/model/direct-job-gate/web';
for(const brand of ["Curated","SIGIL"]) test(brand+" web job validates owner and revision before confirming once",async context=>{
 const lane=brand==="Curated"?"public_model":"private_model",sid="sess_390",owner="rec12345678901234",sub="U"+"1".repeat(32);
 const t=Buffer.from(JSON.stringify({session_id:sid,role:"model",kind:"model_confirm"})).toString('base64url')+".local";
 const job={ok:true,session_id:sid,role:"model",schema:"confirmation_details_v1",model_work_lane:lane,session_status:"confirmed",job_date:"2027-02-10",start_time:"18:00",end_time:"21:00",job_type:"ร่วมรับประทานอาหาร",client_name:"ลูกค้าทดสอบ",location_name:"สาทร กรุงเทพฯ",model_payout_thb:3500,confirmation_revision:"v1",already_confirmed:false};
 let linked=sub,rules=true,acks=0,travel=false,failed=false;
 const json=Response.json.bind(Response);
 const env={MODEL_JOB_WEB_LIFF_ID:"123-demo",AIRTABLE_BASE_ID:"fixture",AIRTABLE_API_KEY:"fixture",
 AIRTABLE_HTTP:{fetch:async r=>{
 const u=new URL(r.url);
 if(u.pathname.endsWith(owner))return json({id:owner,fields:{"LINE User ID":linked,status:"active"}});
 if(u.pathname.includes('tblC98'))return json({records:[{id:"recSession",fields:{fldLTq2kZbyRv22IA:sid,fldHw5HdDDdkHXMhG:"JOB-390",fldzYGziqLqTQaoaK:lane,fldrXQAyOMPCvbOaY:[owner]}}]});
 return json({records:rules?[{fields:{acknowledged_at:"2027-01-02"}}]:[]})}},
 PAYMENTS_WORKER:{fetch:async r=>{
 const b=await r.json(); if(b.t!==t||b.expected_role!=="model")return json({ok:false},{status:403});
 if(r.url.endsWith("/details"))return json(job);
 if(failed)return json({ok:false},{status:409});
 assert.equal(b.confirmation_revision,job.confirmation_revision);acks++;job.already_confirmed=true;job.model_acknowledged_at="2027-01-02";
 return json({ok:true,role:"model",session_id:sid,acknowledged_at:job.model_acknowledged_at})}}};
 const line=async (url,o)=>{assert.equal(url,"https://api.line.me/oauth2/v2.1/verify");return json({iss:"https://access.line.me",sub,aud:"123",exp:o.body.get("id_token")==="fixture"?Date.now()/1000+300:1})};
 context.mock.method(globalThis,"fetch",line);
 const call=b=>handle(new Request(endpoint,{method:"POST",headers:{origin:base,"content-type":"application/json"},body:JSON.stringify({id_token:"fixture",t,...b})}),env);
 const scope={session_id:sid,job_id:"JOB-390",confirmation_revision:"v1",model_work_lane:lane};
 const confirm={op:"confirm",scope,accepted:true};
 for(const b of [{op:"open",t:"wrong"},{op:"open",id_token:"expired"},{...confirm,scope:{...scope,job_id:"wrong"}},{...confirm,scope:{...scope,session_id:"wrong"}},{...confirm,scope:{...scope,confirmation_revision:"v0"}},{op:"current",scope}]){
 assert.ok(!(await call(b)).ok)}
 linked="other";assert.equal((await call(confirm)).status,403);linked=sub;
 rules=false;if(brand==="SIGIL")assert.equal((await call(confirm)).status,403);rules=true;
 failed=true;assert.equal((await call(confirm)).status,409);failed=false;assert.equal(acks,0);
 const read=async()=> (await call({op:"open"})).json();
 assert.equal((await read()).job_id,"JOB-390");
 job.role="customer";assert.equal((await read()).ok,false);job.role="model";
 job.session_status="cancelled";assert.equal((await read()).ok,false);job.session_status="confirmed";
 assert.equal((await call(confirm)).status,200);
 assert.equal((await call(confirm)).status,200);
 assert.equal((await read()).already_confirmed,true);
 assert.equal(acks,1);
 linked="other";
 assert.equal((await call({op:"current",scope})).status,403);
 assert.equal((await call({op:"start_travel",scope})).status,403);
 assert.equal((await read()).model_payout_thb,undefined);
});
