import test from "node:test";
import assert from "node:assert/strict";
import {handleModelDirectFirstJobGate as handle} from "./src/model-direct-first-job-gate.js";
import {webFixture} from "./job-model-web.fixture.mjs";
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
 const opened=await read();
 assert.equal(opened.job_id,"JOB-390");
 assert.equal(opened.job_type_en,"Private dinner");
 assert.equal(opened.location_name_en,"Sathon, Bangkok");
 job.location_name_en="Venue A";
 assert.equal((await read()).location_name_en,"Venue A");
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

for(const brand of ["Curated","SIGIL"]) {
  test(brand+" signed job → one confirmation → travel → first ETA → reload",async ctx=>{
    const {qa,offline,call,fields,scope,owner}=webFixture(brand);
    ctx.mock.method(globalThis,"fetch",offline);
    if(brand==="SIGIL"){
      qa.rulesUnavailable=true;
      assert.equal((await call("open")).status,503);
      qa.rulesUnavailable=false;
      assert.equal((await (await call("open")).json()).error,"job_day_rules_required");
      assert.equal((await call("confirm",{accepted:true})).status,403);
      qa.rules.push({fields:{acknowledged_at:new Date().toISOString()}});
    }
    const eta={minutes:15,intent:crypto.randomUUID()};
    assert.equal((await call("send_eta",eta)).status,403);
    assert.equal((await call("confirm",{accepted:true})).status,200);
    assert.equal((await call("send_eta",eta)).status,403);
    assert.equal((await call("start_travel")).status,200);
    assert.deepEqual(qa.writes,[{model_session_state:"en_route"}]);
    assert.equal((await call("start_travel")).ok,false);
    if(brand==="SIGIL")fields.model_session_state="nearby";
    for(const minutes of [0,241,1.5,"15"])assert.equal((await call("send_eta",{...eta,minutes})).status,400);
    assert.equal((await call("send_eta",{...eta,intent:"bad"})).status,400);
    assert.equal((await call("send_eta",{...eta,scope:{...scope,confirmation_revision:"old"}})).status,409);
    assert.equal((await call("send_eta",{...eta,id_token:"expired"})).status,401);
    assert.equal(qa.submissions.length,0);
    const receipt=await (await call("send_eta",{...eta,model_record_id:"ignored",expected_eta_updated_at:"ignored"})).json();
    assert.equal(receipt.ok,true,JSON.stringify(receipt));
    assert.deepEqual(qa.submissions,[{session_id:scope.session_id,model_record_id:owner,eta_minutes:15,
      intent_key:eta.intent,expected_eta_updated_at:null,source:"model_liff"}]);
    assert.equal(receipt.delivery.delivered,false);
    assert.equal(receipt.eta.eta_minutes,15);
    assert.equal(Date.parse(receipt.eta.arrival_at)-Date.parse(receipt.eta.updated_at),900000);
    assert.deepEqual((await (await call("send_eta",eta)).json()).eta,receipt.eta);
    assert.equal((await call("send_eta",{...eta,intent:crypto.randomUUID()})).status,409);
    assert.equal(qa.writes.length,2);
    assert.equal(qa.acks,1);
    const current=await (await call("current")).json();
    assert.deepEqual(current.eta,{status:"active",arrival_at:receipt.eta.arrival_at,eta_minutes:15});
    assert.equal(current.session.session_id,scope.session_id);
    fields.model_session_state="arrived";
    assert.equal((await call("send_eta",eta)).status,403);
    assert.deepEqual(qa.unexpected,[]);
  });

  test(brand+" rejects reassignment or conflicting job state before writing",async ctx=>{
    const {qa,offline,call,fields,owner}=webFixture(brand);
    ctx.mock.method(globalThis,"fetch",offline);
    qa.rules.push({fields:{acknowledged_at:new Date().toISOString()}});
    await call("confirm",{accepted:true});
    fields["Canonical Model"]=["recOther123456789"];
    assert.equal((await call("start_travel",{modelId:owner})).ok,false);
    fields["Canonical Model"]=[owner];
    fields.session_state="arrived";
    assert.equal((await call("start_travel")).ok,false);
    delete fields.session_state;
    fields.model_session_state="en_route";
    fields.job_id="other";
    assert.equal((await call("send_eta",{minutes:15,intent:crypto.randomUUID()})).ok,false);
    assert.deepEqual(qa.submissions,[]);
    assert.deepEqual(qa.writes,[]);
  });

  test(brand+" repeated ETA has one saved timestamp and one notification",async ctx=>{
    const {qa,offline,call,env,fields,scope}=webFixture(brand);
    ctx.mock.method(globalThis,"fetch",offline);
    const messages=[],objects=new Map();
    env.INTERNAL_TOKEN="local-test";
    env.PRIVATE_MODEL_MEDIA={
      get:key=>objects.get(key),
      head:key=>objects.get(key),
      delete:key=>objects.delete(key),
      put(key,text,{onlyIf}){
        const prior=objects.get(key);
        if(onlyIf.etagDoesNotMatch==="*"&&prior || onlyIf.etagMatches&&prior?.etag!==onlyIf.etagMatches)return null;
        const value={etag:crypto.randomUUID(),text:async()=>text};
        objects.set(key,value);
        return value;
      }
    };
    env.MEMBER_DASHBOARD_CHAT_WORKER={async fetch(r){
      const msg=await r.json();
      messages.push([msg.session_id,msg.kind]);
      return Response.json({ok:true});
    }};
    fields.line_user_id="U"+"2".repeat(32);
    qa.rules.push({fields:{acknowledged_at:new Date().toISOString()}});
    await call("confirm",{accepted:true});
    await call("start_travel");
    const eta={minutes:15,intent:crypto.randomUUID()};
    for(let i=0;i<2;i++){
      const receipt=await (await call("send_eta",eta)).json();
      assert.equal(receipt.delivery?.delivered,true,JSON.stringify(receipt));
    }
    assert.deepEqual(messages,[[scope.session_id,"start_travel"],[scope.session_id,"eta"]]);
    assert.equal(qa.writes.length,2);
    assert.equal((await (await call("current")).json()).eta.status,"active");
    assert.deepEqual(qa.unexpected,[]);
  });
}

test("a model reassigned between travel preflight and commit cannot start travel",async ctx=>{
  const {qa,offline,call,env,fields}=webFixture("Curated");
  ctx.mock.method(globalThis,"fetch",offline);
  await call("confirm",{accepted:true});
  let checks=0;
  const read=env.AIRTABLE_HTTP.fetch;
  env.AIRTABLE_HTTP.fetch=async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith("/Sessions")&&!url.searchParams.has("returnFieldsByFieldId")&&++checks===3)
      fields["Canonical Model"]=["recOther123456789"];
    return read(request);
  };
  assert.equal((await call("start_travel")).status,409);
  assert.equal(checks,3);
  assert.deepEqual(qa.writes,[]);
});

test("a mismatched Events receipt cannot report success or notify the customer",async ctx=>{
  const {qa,offline,call,env,fields}=webFixture("Curated");
  ctx.mock.method(globalThis,"fetch",offline);
  await call("confirm",{accepted:true});
  fields.model_session_state="en_route";
  env.EVENTS_WORKER={fetch:async()=>Response.json({ok:true,session_id:"other",eta_minutes:15,
    eta_updated_at:new Date().toISOString(),eta_arrival_at:new Date(Date.now()+900000).toISOString()})};
  const result=await call("send_eta",{minutes:15,intent:crypto.randomUUID()});
  assert.equal(result.status,503);
  assert.deepEqual(await result.json(),{ok:false,error:"eta_not_confirmed"});
  assert.deepEqual(qa.writes,[]);
});

for (const brand of ["Curated","SIGIL"]) {
  test(brand+" web job rechecks identity, transitions and final payment",async ctx=>{
    const {qa,offline,call,fields,scope,env}=webFixture(brand);
    ctx.mock.method(globalThis,"fetch",offline);
    qa.rules.push({fields:{acknowledged_at:new Date().toISOString()}});
    env.AUTH_SERVICE_ADMIN_TO_PAYMENTS="fixture";
    const pay=env.PAYMENTS_WORKER.fetch;
    let verified=false;
    env.PAYMENTS_WORKER.fetch=async r=>{
      if(r.url.endsWith("/final/activate"))return Response.json({ok:true,activated:true});
      if(r.url.endsWith("/final/status"))return Response.json({ok:true,final_payment_confirmed:verified});
      return pay(r);
    };
    assert.equal((await call("confirm",{accepted:true})).status,200);
    assert.equal((await call("start_travel")).status,200);
    assert.equal((await call("mark_arrived",{id_token:"expired"})).status,401);
    assert.equal((await call("mark_arrived")).status,200);
    assert.equal((await call("mark_arrived")).ok,false);
    assert.equal((await call("mark_met_customer")).status,200);
    assert.equal((await call("confirm_final_payment")).ok,false);
    assert.equal((await call("start_work")).ok,false);
    fields.model_session_state="final_payment_confirmed";
    assert.equal((await call("start_work")).ok,false);
    verified=true;
    assert.equal((await call("start_work")).status,200);
    assert.equal((await call("mark_work_finished")).status,200);
    assert.equal((await (await call("current")).json()).session.session_id,scope.session_id);
    assert.equal(qa.acks,1);
  });
}
