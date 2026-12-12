import {assets} from './qa-assets.mjs';
export const fixtureSet='vfinal-6366-qa-only';
export const model='recModel000000001';
export const keyFor=a=>'private-model-media/'+model+'/'+a.media+'.'+a.file.split('.').pop();
const hex=b=>Array.from(new Uint8Array(b),c=>c.toString(16).padStart(2,'0')).join('');
// R2 REST uploads have no custom metadata. Authenticate every read against the pinned bytes.
export function qaBucket(storage){
 const read=async(key,range,body)=>{
  const a=assets.find(x=>keyFor(x)===key);
  if(!a)return null;
  const object=await storage.get(key);
  if(!object||object.size!==a.size||object.httpMetadata?.contentType?.split(';')[0]!==a.type)return null;
  const data=await object.arrayBuffer();
  if(hex(await crypto.subtle.digest('SHA-256',data))!==a.hash)return null;
  const result={size:a.size,httpMetadata:{contentType:a.type},customMetadata:{sha256:a.hash,media_id:a.media,model_record_id:model}};
  if(body)result.body=new Response(range?data.slice(range.offset,range.offset+range.length):data).body;
  return result;
 };
 return {head:key=>read(key,null,false), get:(key,opt)=>read(key,opt?.range,true)};
}
// Called only after the QA authority and native membership checks. No session
// cookie, account identifier or live customer data leaves the native adapter.
export async function hostedBindings(env,who,lane){
 const secret=env.VFINAL_QA_BOOKING_SERVICE_KEY;
 if(typeof secret!=='string'||secret.length<32||!env.VFINAL_QA_MEDIA?.get||!env.VFINAL_QA_BOOKING?.fetch||!env.VFINAL_QA_CONSOLE?.fetch)throw Error('QA configuration');
 const enc=new TextEncoder();
 const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const actor=hex(await crypto.subtle.sign('HMAC',k,enc.encode('qa-only:'+lane+':'+who.lineUserId)));
 const alias='U'+actor.slice(0,32);
 const headers={'x-qa-internal':secret,'x-qa-actor':actor,'x-qa-lane':lane,'content-type':'application/json'};
 return {...env,VFINAL_QA_MEDIA:qaBucket(env.VFINAL_QA_MEDIA),
   VFINAL_QA_BOOKING:{async fetch(r){
    const a=await r.json();
    if(a.operation!=='search'||a.member_id!==who.memberId||a.scope!==(lane==='sigil'?'private':'public'))return new Response(null,{status:403});
    return env.VFINAL_QA_BOOKING.fetch(new Request('https://sigil-booking.internal/__internal/member-booking',{method:'POST',headers,redirect:'error',
     body:JSON.stringify({operation:'search',scope:a.scope,q:a.q})}));
   }},
   VFINAL_QA_CONSOLE:{async fetch(r){
    const url=new URL(r.url);
    if(url.origin!=='https://model-console-qa.internal')return new Response(null,{status:403});
    for(const [key,v] of [...url.searchParams])url.searchParams.set(key,v.replaceAll(who.lineUserId,alias));
    const body=r.method==='GET'?undefined:await r.text();
    if(body?.includes(who.lineUserId)||/U[0-9a-f]{32}/i.test(url.pathname))throw Error('QA only');
    const result=await env.VFINAL_QA_CONSOLE.fetch(new Request(url,{method:r.method,headers,body,redirect:'error'}));
    if(!result.ok)return result;
    const data=await result.json();
    for(const row of data.records||[])if(row.fields?.line_user_id===alias)row.fields.line_user_id=who.lineUserId;
    return Response.json(data);
   }}
 };
}
