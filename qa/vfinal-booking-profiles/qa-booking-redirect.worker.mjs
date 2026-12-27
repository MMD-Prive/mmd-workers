import { VFinalNativeQa } from './qa-native-entry.mjs';
import { Booking, Console } from './hosted-service.mjs';
import { QA,RELEASE } from './shared.mjs';
export default {async test(_,ctx){
 const id='U'+'b'.repeat(32), store=new Map(),fixture='vfinal-6366-qa-only';
 const key=crypto.randomUUID(), local={SERVICE_KEY:key,FIXTURE_SET:fixture};
 const fakeIdp=async(input)=>{
   const url=new URL(input.url||input);
   if(url.host==='api.line.me'&&url.pathname==='/oauth2/v2.1/verify')return Response.json({sub:id,aud:'2012247942',exp:Date.now()/1000+120});
   throw Error('Offline fixture only');
 };
 const orig=globalThis.fetch;
 globalThis.fetch=fakeIdp;
 let signed=false, redirect=null, valid=true;
 const service=(Ctor,kind)=>({async fetch(req){
  if(req.redirect!=='manual')throw Error('Unexpected redirect mode');
  if (redirect===kind)return Response.redirect('https://qa.invalid/no-follow',302);
  const res=await Ctor.prototype.fetch.call({env:local,ctx},req);
  console.log('QA '+kind,res.status); return res;
 }});
 const env={VFINAL_QA_MEDIA:{async get(){throw Error("No media read expected")}},
 VFINAL_QA_BOOKING:service(Booking,'search'), VFINAL_QA_CONSOLE:service(Console,'catalog'),
 VFINAL_QA_BOOKING_SERVICE_KEY:key,VFINAL_QA_AUDIENCE_FIELD:'profile_audience_fixture', VFINAL_QA_FIXTURE_SET:fixture,
 VFINAL_QA_AUTHORITY:{
   isApprovedLineSubject:async x=>x===id,allowsCuratedSubject:async()=>false,
   readSigilReceipt:async x=>x===id&&valid?{qaOnly:true,source:'isolated_qa_receipt',tier:'Premium',state:'active',memberKey:'qa-sigil-'+'c'.repeat(64),expiresAt:'2029-03-31',amount:2500,verifiedAt:'2026-10-15T09:00:00Z'}:null
 },
 VFINAL_QA_SESSIONS:{async get(k,t){const v=store.get(k);return v&&t==='json'?JSON.parse(v):v||null},async put(k,v){store.set(k,v)},async delete(k){store.delete(k)}},
 VFINAL_QA_LINE_SESSION_SECRET:crypto.randomUUID(),MEMBER_STATUS_RESOLVER_SECRET:crypto.randomUUID()
 };
 let cookie='';
 const run=async (path, expected,init={})=>{
   const r=await VFinalNativeQa.prototype.fetch.call({env,ctx},new Request(QA+path,{...init,headers:{...(cookie?{cookie}:{}),...init.headers}}));
   if (!signed && r.status===200) {
     const set=r.headers.getAll('Set-Cookie').find(x=>x.startsWith('__Host-mmd_liff_session='));
     if (set){cookie=set.split(';')[0];signed=true}
   }
   if (r.headers.has('location'))throw Error('Unexpected redirect response');
   const text=await r.text();
   console.log(path,r.status,redirect||'',valid?'':'invalid proof');
   if (r.status!==expected) throw Error('expected '+expected+' got '+r.status+' on '+path);
   return text;
 };
 try{
 const b='/my-mmd/sigil/booking';
 await run(b,401);
 await run('/member/api/liff/start',200,{method:'POST',body:new URLSearchParams({id_token:'unit-test-only'}),headers:{origin:'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev','content-type':'application/x-www-form-urlencoded'}});
 if(!signed)throw Error('QA start failed');
 const body=await run(b,200);
 if(!body.includes('data-lane="sigil"')||!body.includes('data-qa="fixture"')||!body.includes('/my-mmd/_vfinal/'+RELEASE+'/'))throw Error('Wrong lane or release');
 for (const a of ['booking.js','booking.css'])await run('/my-mmd/qa-preview/'+a,200);
 for (const a of ['search','catalog']){redirect=a;await run(b,503)}
 redirect=null;valid=false;await run(b,403);
 }finally{globalThis.fetch=orig}
}};
