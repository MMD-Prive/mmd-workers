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
