// Offline adapters. Exercise the actual web gate, lifecycle handlers and Events coordinator.
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { handleModelDirectFirstJobGate } from "./src/model-direct-first-job-gate.js";
import events, { EtaIntentCoordinator } from "../events-worker/src/model-eta-wrapper.js";

export const base = "https://www.mmdbkk.com", path = "/sigil/confirm/job-model";
export const gate = "https://mmdbkk.com/v1/model/direct-job-gate/";
const json = data => Response.json(data);
function memoryStorage() {
  const entries = new Map();
  return {
    get: key => entries.get(key),
    put(key, value) {
      if (typeof key === "string") entries.set(key, value);
      else for (const [k,v] of Object.entries(key)) entries.set(k,v);
    },
    delete: key => [key].flat().forEach(k => entries.delete(k)),
    transaction(fn) { return fn(this); },
  };
}

export function webFixture(brand) {
  const lane = brand === "Curated" ? "public_model" : "private_model";
  const owner = "rec12345678901234", sub = "U"+"1".repeat(32);
  const sid = "sess_390_"+lane, rowId = "recSession", jobId = "JOB-390-"+lane;
  const scope = { session_id:sid, job_id:jobId, confirmation_revision:"v1", model_work_lane:lane };
  const secret = randomBytes(32).toString("hex");
  function sign(claims) {
    const encoded = Buffer.from(JSON.stringify({role:"model", exp:Math.floor(Date.now()/1000)+600,...claims})).toString("base64url");
    return encoded+"."+createHmac("sha256",secret).update(encoded).digest("hex");
  }
  // Payments model_confirm links do not carry model_record_id.
  const t = sign({kind:"model_confirm",session_id:sid,payment_ref:"pay_test",payment_type:"deposit"});
  const cookie = "mmd_model_session_v1="+sign({kind:"model_session",model_record_id:owner});
  const today = new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  const job = {ok:true, ...scope, role:"model", schema:"confirmation_details_v1", session_status:"confirmed",
    job_date:today, start_time:"18:00", end_time:"21:00", job_type:"ร่วมรับประทานอาหาร",
    client_name:"TEST Smoke Client", location_name:"สาทร กรุงเทพฯ", model_payout_thb:3500, already_confirmed:false};
  const fields = {...scope, job_date:today, "Canonical Model":[owner]};
  const qa = {linked:sub, acks:0, rules:[], writes:[], submissions:[], unexpected:[]};
  const env = {
    MODEL_JOB_WEB_LIFF_ID:"123-demo", CONFIRM_KEY:secret, AIRTABLE_BASE_ID:"fixture", AIRTABLE_API_KEY:"fixture",
    AIRTABLE_TABLE_SESSIONS:"Sessions", AIRTABLE_TABLE_MODEL_JOB_DAY_RULES_ACKS:"Rules",
    AIRTABLE_HTTP:{async fetch(r) {
      const u = new URL(r.url);
      if (u.pathname.endsWith("/"+owner)) return json({id:owner,fields:{"LINE User ID":qa.linked,status:"active"}});
      if (u.pathname.endsWith("/Sessions")) {
        if (u.searchParams.get("returnFieldsByFieldId")==="true") return json({records:[{id:rowId,fields:{
          fldLTq2kZbyRv22IA:sid,fldHw5HdDDdkHXMhG:jobId,fldzYGziqLqTQaoaK:lane,fldrXQAyOMPCvbOaY:[owner]
        }}]});
        return json({records:[{id:rowId,fields}]});
      }
      assert.ok(u.pathname.endsWith("/Rules"));
      if (qa.rulesUnavailable) return Response.json({error:"unavailable"},{status:503});
      if (r.method==="POST") qa.rules.push((await r.json()).records[0]);
      return json({records:qa.rules});
    }},
    PAYMENTS_WORKER:{async fetch(r) {
      const b=await r.json();
      if (b.t!==t || b.expected_role!=="model") return Response.json({ok:false},{status:403});
      if (r.url.endsWith("/details")) return json(job);
      assert.ok(r.url.endsWith("/ack"));
      assert.equal(b.confirmation_revision,job.confirmation_revision);
      qa.acks++;
      job.already_confirmed=true;
      job.model_acknowledged_at=new Date().toISOString();
      fields.model_session_state="confirmed";
      return json({ok:true,role:"model",session_id:sid,acknowledged_at:job.model_acknowledged_at});
    }},
    EVENTS_WORKER:{async fetch(r) {
      qa.submissions.push(await r.clone().json());
      return events.fetch(r,env,{});
    }},
  };
  const coordinator = new EtaIntentCoordinator({storage:memoryStorage(),blockConcurrencyWhile:fn=>fn()},env);
  env.ETA_INTENTS={idFromName:id=>id,get(id){assert.equal(id,sid);return coordinator;}};
  async function offline(url,init) {
    if (url==="https://api.line.me/oauth2/v2.1/verify") return json({iss:"https://access.line.me",sub,
      aud:"123",exp:init.body.get("id_token")==="fixture"?Date.now()/1000+300:0});
    if (url==="https://api.airtable.com/v0/fixture/Sessions/"+rowId && init.method==="PATCH") {
      const patch=JSON.parse(init.body).fields;
      qa.writes.push(patch);
      Object.assign(fields,patch);
      return json({id:rowId,fields});
    }
    qa.unexpected.push(String(url).split("?")[0]);
    throw Error("Unexpected offline request");
  }
  const handle = request => handleModelDirectFirstJobGate(request,env);
  const call = (op,params={}) => handle(new Request(gate+"web",{method:"POST",
    headers:{origin:base,"content-type":"application/json"},body:JSON.stringify({id_token:"fixture",t,op,scope,...params})}));
  return {t,cookie,job,fields,owner,scope,qa,env,offline,handle,call};
}
