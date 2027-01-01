import test from 'node:test';
import assert from 'node:assert/strict';
import {requestLink,requestStatus} from '../worker/developing-request.mjs';
import {VerifyFoldDevelopingQueue} from '../worker/worker-developing-queue.mjs';

function setup(){
 const store=new Map();
 const queue=new VerifyFoldDevelopingQueue({storage:{transaction:async fn=>fn({
  get:k=>store.get(k),put:(k,v)=>store.set(k,v),setAlarm:t=>store.set('alarm',t)
 })}});
 const env={VERIFY_FOLD_DEVELOPING_ENABLED:'true',VERIFY_FOLD_REQUEST_LABEL:'Hiright',
  VERIFY_FOLD_DEVELOPING_QUEUE:{getByName:key=>{assert.equal(key,'developing:unmatched:v1');return {fetch:(url,args)=>queue.fetch(new Request(url,args))}}}};
 return {env,store,queue};
}
const ref='a'.repeat(64);
test('request only, no grant, no reference in receipt or list, one entry on repeat and expiry',async()=>{
 const {env,store,queue}=setup();
 for(let i=0;i<2;i++)assert.equal(await requestLink(env,'Hiright',ref),'awaiting_match');
 const status=await (await requestStatus(env)).json();
 assert.equal(status.unmatched.length,1);
 assert.equal(JSON.stringify(status).includes(ref.slice(0,32)),false);
 assert.equal(store.has('claims'),false);
 assert.ok(store.get('alarm')>Date.now());
 store.get('unmatched')[0].at=0;
 await queue.alarm();
 assert.equal(store.get('unmatched').length,0);
});
test('skip other accounts, linked models and disabled QA',async()=>{
 const {env,store}=setup();
 for(const name of ['Per MMD',null,'','Hiright 2'])assert.equal(await requestLink(env,name,ref),null);
 assert.equal(await requestLink({...env,QA_MODEL_BY_REF:{[ref.slice(0,32)]:'qa'}},'Hiright',ref),null);
 assert.equal(await requestLink({...env,VERIFY_FOLD_DEVELOPING_ENABLED:'false'},'Hiright',ref),null);
 assert.equal(store.size,0);
});
test('no false receipt when storage unavailable',async()=>{
 const {env}=setup();
 delete env.VERIFY_FOLD_DEVELOPING_QUEUE;
 await assert.rejects(requestLink(env,'Hiright',ref));
});

import {offerTrial,trialRoute} from '../worker/developing-request.mjs';
const origin='https://my-model-developing-console-qa.malemodel-bkk.workers.dev';
const route=(env,path,body,who=ref,source=origin)=>trialRoute(new Request(origin+path,body?{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),env,{},
 async()=>({error:'model_link_pending',accountRef:who}),async(req,env,worker)=>worker.fetch(req));
test('owner-selected trial is scoped to one applicant and does not create a model claim',async()=>{
 const {env,store}=setup();
 await requestLink(env,'Hiright',ref);
 const path='/qa/model/trial';
 assert.equal((await route(env,path)).status,404);
 const [entry]=(await (await requestStatus(env)).json()).unmatched;
 assert.equal((await offerTrial(env,{...entry,review:'stale'})).status,409);
 assert.equal((await offerTrial(env,entry)).status,200);
 assert.equal((await offerTrial(env,entry)).status,409);
 const {id,accepted}=await (await route(env,path)).json();
 assert.equal(accepted,false);
 const view='/sigil/model/console/fold/job?session_id='+id;
 assert.equal((await route(env,view)).status,404);
 const data={id,revision:'android-v1'};
 assert.equal((await route(env,path,data,'e'.repeat(64))).status,404);
 assert.equal((await route(env,path,data,ref,'https://example.invalid')).status,403);
 assert.equal((await route(env,path,{id,revision:'old'})).status,409);
 const ack=await route(env,path,data);
 assert.equal((await ack.json()).accepted,true);
 const first=store.get('unmatched')[0].trial.acceptedAt;
 await route(env,path,data);
 assert.equal(store.get('unmatched')[0].trial.acceptedAt,first);
 const profile=await (await route(env,view)).json();
 assert.equal(profile.model.jobs.length,1);
 assert.equal(profile.model.jobs[0].session_id,id);
 assert.equal((await route(env,view,null,'e'.repeat(64))).status,404);
 assert.equal(store.has('claims'),false);
 store.get('unmatched')[0].at=0;
 assert.equal((await route(env,view)).status,404);
});
test('ambiguous applications cannot be offered a trial',async()=>{
 const {env}=setup();
 await requestLink(env,'Hiright',ref);
 const [entry]=(await (await requestStatus(env)).json()).unmatched;
 await requestLink(env,'Hiright','e'.repeat(64));
 assert.equal((await offerTrial(env,entry)).status,409);
});

const phoneRoute=(env,path,body,who=ref)=>trialRoute(new Request(origin+path,{
 method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Line/15'},
 body:body?JSON.stringify(body):undefined}),env,{},async()=>({modelId:'qa',accountRef:who}),async(req,env,worker)=>worker.fetch(req));
const per='b'.repeat(64);
test('independent iPhone request, review and results leave the existing Android trial intact',async()=>{
 const {env,store}=setup();
 const path='/qa/model/trial',view='/sigil/model/console/fold/job?session_id=';
 await requestLink(env,'Hiright',ref);
 const status=async()=>(await (await requestStatus(env)).json()).unmatched;
 const [entry]=await status();
 assert.equal((await offerTrial(env,entry)).status,200);
 const old=await (await route(env,path)).json();
 await route(env,path,old);
 await route(env,view+old.id);
 const android=store.get('unmatched')[0];
 delete android.device;
 delete android.trial.requests;
 const original=structuredClone(android);
 assert.equal(await requestLink(env,'Per MMD',per,'iPhone'),null);
 env.QA_MODEL_BY_REF={[per.slice(0,32)]:'qa'};
 assert.equal(await requestLink(env,'Hiright',ref,'iPhone'),null);
 assert.equal(await requestLink(env,'Per MMD',per,'Android'),null);
 for(let n=0;n<2;n++)assert.equal(await requestLink(env,'Per MMD',per,'iPhone'),'linked_trial');
 const list=await status();
 assert.deepEqual(list.map(r=>[r.label,r.device]),[['Hiright','android'],['Per MMD','iphone']]);
 assert.equal((await offerTrial(env,{...entry,device:'iphone'})).status,409);
 assert.equal((await offerTrial(env,list[1])).status,200);
 assert.equal((await offerTrial(env,list[1])).status,409);
 const phone=(url,body)=>phoneRoute(env,url,body,per);
 const job=await (await phone(path)).json();
 assert.notEqual(job.id,old.id);
 assert.equal(job.revision,'iphone-v1');
 assert.equal(job.accepted,false);
 assert.equal((await phoneRoute(env,path,job,ref)).status,401);
 assert.equal((await phone(path,old)).status,409);
 assert.equal((await route(env,path,job,per)).status,404);
 assert.equal((await phone(view+job.id)).status,404);
 assert.equal((await status())[1].requests,0);
 assert.equal((await phone(path,job)).status,200);
 const first=(await status())[1];
 assert.ok(first.acceptedAt);
 assert.equal(first.requests,1);
 const page=await phone(view+job.id);
 assert.equal((await page.json()).model.jobs[0].session_id,job.id);
 const seen=(await status())[1].seenAt;
 assert.ok(seen);
 await phone(path,job);
 await phone(view+job.id);
 assert.deepEqual((await status())[1],{...first,requests:2,seenAt:seen});
 assert.deepEqual(store.get('unmatched')[0],original);
 assert.equal(store.has('claims'),false);
});
test('iPhone ignores name-only matches and fails closed on a changed or ambiguous directory',async()=>{
 const {env}=setup();
 env.QA_MODEL_BY_REF={[per.slice(0,32)]:'qa'};
 assert.equal(await requestLink(env,'Per MMD',ref,'iPhone'),null);
 assert.equal(await requestLink(env,'Per MMD',per,'iPhone'),'linked_trial');
 const [entry]=(await (await requestStatus(env)).json()).unmatched;
 assert.equal((await offerTrial(env,entry)).status,200);
 env.QA_MODEL_BY_REF[ref.slice(0,32)]='other';
 assert.equal(await requestLink(env,'Per MMD',per,'iPhone'),null);
 assert.equal((await phoneRoute(env,'/qa/model/trial',null,per)).status,401);
 env.QA_MODEL_BY_REF={[per.slice(0,32)]:'other'};
 assert.equal((await phoneRoute(env,'/qa/model/trial',null,per)).status,401);
});
