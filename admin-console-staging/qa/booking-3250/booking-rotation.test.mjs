import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readCreateJobPublicRequest} from './reader3250.mjs';
import {bookingFixture} from '../../../isolated-qa-staging-worker/fixture3250.mjs';
import {submit,create} from '../../../isolated-qa-staging-worker/store.mjs';
import {evidenceDigest,legacyEnd} from './booking-keys.mjs';

test('isolated Workers use identical key policy and manual service forwarding',()=>{
 const source=file=>readFileSync(new URL(file,import.meta.url),'utf8');
 assert.equal(source('./booking-keys.mjs'),source('../../../isolated-qa-staging-worker/booking-keys.mjs'));
 const entry=source('./entry3250.mjs');
 assert.match(entry,/'x-qa-service':pair.service},redirect:'manual'/);
 assert.doesNotMatch(entry,/AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES/);
});

test('fixture and public booking: split keys, exact legacy evidence, expiry and replay',async t=>{
 const qa={fetch:bookingFixture};
 const admin={fetch(req,env){
   return readCreateJobPublicRequest(req,env,env.TEST_ACTOR,()=>env.BOOKING_3250_QA.fetch(url,{
     method:'GET',headers:{'x-qa-service':env.QA_BOOKING_SERVICE_SECRET},redirect:'manual'
   }));
 }};
 const localPolicy={untilMs:legacyEnd,digests:[]};
 t.mock.method(globalThis,'fetch',()=>{throw Error('network disabled')});
 let count=0;
 function check(ok,label){if(!ok)throw Error(label);count++}
 const key=()=>crypto.randomUUID()+crypto.randomUUID(),old=key(),service=key(),signing=key();
 let now=legacyEnd-60000;
 t.mock.method(Date,'now',()=>now);
 const policy={untilMs:legacyEnd,digests:[]};
 const pair={QA_BOOKING_SERVICE_SECRET:service,QA_BOOKING_SIGNING_SECRET:signing};
 const legacy={QA_BOOKING_LEGACY_VERIFY_SECRET:old,QA_BOOKING_LEGACY_POLICY:policy};
 const data=new Map(),bucket={async get(k){return data.has(k)?new Response(data.get(k)):null},
 async put(k,v,opt){if(opt?.onlyIf?.etagDoesNotMatch!=='*'||data.has(k))return null;data.set(k,v);return {}}};
 const base={QA_ENABLED:'true',QA_STORAGE:bucket},prev={...base,QA_BOOKING_SERVICE_SECRET:key(),QA_BOOKING_SIGNING_SECRET:old};
 const env={...base,...pair},url='https://booking-3250.invalid/qa/3250/fixture';
 const post=k=>new Request(url,{method:'POST',headers:{'x-qa-service':k}});
 const client='recPublicClient0001';
 const {ref}=await (await bookingFixture(post(prev.QA_BOOKING_SERVICE_SECRET),prev)).json();
 const row=()=>JSON.parse([...data.values()][0]).fields;
 const read=(extra={},id=client)=>admin.fetch(new Request('https://mmd-admin-console-3143-staging.malemodel-bkk.workers.dev/internal/admin/jobs/create-job/public-request?client_id='+id+'&ref='+ref),{
 ...pair,...legacy,TEST_ACTOR:{role:'owner'},BOOKING_3250_QA:{fetch(u,o){
 if(u!==url||o.method!=='GET'||o.redirect!=='manual'||o.headers['x-qa-service']!==service)throw Error('bad service');
 return qa.fetch(new Request(u,o),env,{});
 }},...extra},{});
 check((await read()).status===404,'unlisted');
 policy.digests.push(await evidenceDigest('fixture3250',ref,row()));
 check((await read({QA_BOOKING_LEGACY_POLICY:localPolicy})).status===404,'local list excludes synthetic approvals');
 check((await read({QA_BOOKING_LEGACY_POLICY:{...policy,untilMs:legacyEnd+1}})).status===404,'cannot extend');
 now=legacyEnd-1;
 check((await read()).status===200,'final millisecond');
 now=legacyEnd;
 check((await read()).status===404,'absolute cutoff');
 now=legacyEnd-60000;
 const r=await read();
 check(r.status===200&&(await r.json()).ref===ref,'legacy read '+r.status);
 check((await read({},'recPublicClient0002')).status===404,'other account');
 check((await read({TEST_ACTOR:null})).status===403,'non-owner');
 check((await read({QA_BOOKING_LEGACY_VERIFY_SECRET:key()})).status===404,'wrong legacy');
 check((await read({QA_BOOKING_LEGACY_POLICY:null})).status===404,'missing policy');
 check((await read({QA_BOOKING_LEGACY_POLICY:{digests:policy.digests}})).status===404,'missing cutoff');
 const [storageKey,original]=[...data][0];
 const changed=JSON.parse(original);
 changed.fields['Selected Model Name']='Changed';
 data.set(storageKey,JSON.stringify(changed));
 check((await read()).status===404,'changed evidence');
 data.set(storageKey,original);
 check((await read({QA_BOOKING_SIGNING_SECRET:service})).status===503,'shared');
 check((await read({QA_BOOKING_SIGNING_SECRET:null})).status===503,'missing');
 policy.untilMs=Date.now();
 check((await read()).status===404,'expired');
 for(const k of [old,signing,key()])check((await qa.fetch(post(k),env,{})).status===403,'wrong service');
 const before=JSON.stringify(row());
 check((await (await qa.fetch(post(service),env,{})).json()).created===false&&JSON.stringify(row())===before,'overwrite');
 data.clear();
 check((await (await qa.fetch(post(service),env,{})).json()).created===true,'new seed');
 check((await read({QA_BOOKING_LEGACY_VERIFY_SECRET:null})).status===200,'new read');
 check((await read({QA_BOOKING_SIGNING_SECRET:key()})).status===404,'wrong signing');
 let record,writes=0;
 const mock={AIRTABLE_API_KEY:'mock',async mockFetch(u,o){
 if(o.method==='POST'){writes++;record={id:'qa',fields:JSON.parse(o.body).fields};return Response.json(record)}
 return Response.json({records:record?[record]:[]})}};
 const input={model_id:'recNvTOpeNI3W4m5d',request_id:'synthetic1',public_format:'dining',duration_minutes:240,budget_thb:6000,city:'กรุงเทพฯ'};
 globalThis.fetch.mock.mockImplementation(mock.mockFetch);
 const {booking_ref:id}=await submit({...prev,...mock},client,input);
 const store={...env,...mock,...legacy};
 policy.digests.push(await evidenceDigest('public-job',id,record.fields));
 const reverse=f=>Object.fromEntries(Object.entries(f).reverse());
 record.fields=reverse(record.fields);
 const digest=f=>evidenceDigest('public-job',id,f);
 const linked={...record.fields,'Job Sessions':['test1','test2']};
 check(await digest(linked)===await digest(reverse(linked)),'field order');
 check(await digest(linked)!==await digest({...linked,'Job Sessions':['test2','test1']}),'array order');
 check(await digest(linked)!==await digest(record.fields),'missing field');
 check(await digest({...linked,x:1})!==await digest({...linked,x:'1'}),'types');
 const reason=p=>p.then(()=>'',e=>e.message);
 check(await reason(submit(store,client,input))==='request_conflict','expired replay');
 policy.untilMs=Date.now()+60000;
 check((await submit(store,client,input)).booking_ref===id,'same ref');
 record.fields['Job Sessions']=['changed'];
 check(await reason(submit(store,client,input))==='request_conflict','changed evidence');
 delete record.fields['Job Sessions'];
 check(await reason(create(store,client,id))==='signature_invalid','no legacy create');
 check(writes===1,'only old seed');
 record=null;
 const fresh={...input,request_id:'synthetic2'};
 const saved=await submit(store,client,fresh);
 check(saved.booking_ref!==id&&writes===2,'new booking');
 check((await submit({...store,QA_BOOKING_LEGACY_VERIFY_SECRET:null},client,fresh)).booking_ref===saved.booking_ref&&writes===2,'current replay');
 assert.equal(count,33);
});
