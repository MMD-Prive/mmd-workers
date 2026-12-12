import {Booking,Console,QaPreviewGate,QaGrants} from './qa-service.mjs';
import {fixtureSet,keyFor,model} from './hosted-bindings.mjs';
import {assets} from './qa-assets.mjs';
import fs from 'node:fs';
function objects(Ctor){
 const map=new Map();
 return {idFromName:x=>x,get:key=>{
  if(!map.has(key)){
   const data=new Map();
   let queue=Promise.resolve();
   const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{
    if(typeof k==='object')for(const [n,val] of Object.entries(k))data.set(n,structuredClone(val));else data.set(k,structuredClone(v));
   },setAlarm:async()=>{},transaction:fn=>queue=queue.then(()=>fn(storage))};
   const instance=new Ctor({storage});
   map.set(key,{fetch:(r,o)=>instance.fetch(new Request(r,o))});
  }return map.get(key);
 }};
}
export function service(){
 const key=crypto.randomUUID(),env={SERVICE_KEY:key,FIXTURE_SET:fixtureSet,QA_GRANTS:objects(QaGrants)};
 const binding=Ctor=>{const instance=new Ctor();instance.env=env;return instance};
 const storage={async get(k){
  const a=assets.find(x=>keyFor(x)===k);if(!a)return null;
  const b=fs.readFileSync(process.env.MMD_QA_LOCAL_MEDIA+'/'+a.file);
  return new Response(b,{headers:{'content-type':a.type}}).arrayBuffer().then(bytes=>({size:b.length,httpMetadata:{contentType:a.type},arrayBuffer:async()=>bytes}));
 }};
 return {VFINAL_QA_FIXTURE_SET:fixtureSet,VFINAL_QA_BOOKING:binding(Booking),VFINAL_QA_CONSOLE:binding(Console),
 VFINAL_QA_BOOKING_SERVICE_KEY:key,VFINAL_QA_MEDIA:storage,VFINAL_QA_PREVIEW_GATE:objects(QaPreviewGate)};
}
