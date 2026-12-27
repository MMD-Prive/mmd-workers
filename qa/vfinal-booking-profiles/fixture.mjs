import {bookingFixture} from './booking-fixture.mjs';
import fs from 'node:fs';
import {createHash,createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import {QA, RELEASE, STATIC, forwardQA} from './shared.mjs';
import {fixture,deposit,servePreview,VFinalCuratedQaAuthority,createVFinalLineQaEntry,routeProductionNextLv} from './local-api.mjs';
export const mediaRoot=process.env.MMD_QA_LOCAL_MEDIA;
const base=process.env.MMD_VFINAL_ARTIFACT;
const manifest=base?JSON.parse(fs.readFileSync(base+'/manifest.json')):null;
if(manifest)assert.equal(manifest.release,RELEASE);
const blob=file=>mediaRoot?fs.readFileSync(mediaRoot+'/'+file):Buffer.from('test-fixture');

export const stage=QA;
export const synthetic='__Host-mmd_liff_session=synthetic-test';
const types={woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',webp:'image/webp',js:'application/javascript',css:'text/css',html:'text/html'};
export function originFile(request){
 const path=new URL(request.url).pathname;
 if(!manifest) throw Error('Provide the pinned V Final artifact for mobile checks');
 const key=path==='/'?'index.html':path.slice(1);
 const hash=manifest.files[key]?.sha256||manifest.skin[key];
 if(!hash)return new Response(null,{status:404});
 for(const f of [base+'/assets/'+key,(process.env.MMD_QA_SKIN||'skin')+'/'+key,mediaRoot+'/'+key.split('/').at(-1),...(process.env.MMD_QA_FALLBACK?[process.env.MMD_QA_FALLBACK+'/'+key]:[])]){
   if(!fs.existsSync(f))continue;
   const body=fs.readFileSync(f);
   if(createHash('sha256').update(body).digest('hex')!==hash)continue;
   return new Response(body,{headers:{'content-type':types[key.split('.').at(-1)],'x-mmd-next-lv-release':RELEASE}});
 }
 console.log('unavailable locked file',key);return new Response(null,{status:503});
}
export function setup(lane='curated',kind='private_pic',model='recModel000000001'){
 const sigil=lane==='sigil';
 const AUTH=new VFinalCuratedQaAuthority();
 const primary='U'+'a'.repeat(32),other='U'+'b'.repeat(32);
 const subject=sigil?other:primary;
 AUTH.env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_LINE_SUBJECT:primary,PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'public-qa',
 PRIVATE_QA_CLIENT_BY_SUBJECT:{[other]:'private-qa'},QA_LINE_PROFILE:{readHomeAudience:async s=>s===primary?'public':s===other?'sigil':null}};
 const publicFixture=fixture(model);
 const {f,payment,session,issued}=deposit(kind);
 session.fields.model_work_lane=sigil?'private_model':'public_model';
 const tokenSecret=crypto.randomUUID();
 const kvKey='liff:session:'+createHmac('sha256',tokenSecret).update('session:synthetic-test').digest('hex');
 const identity={...publicFixture.session,line_user_id:subject,expires_at:Date.now()+1800000,member_profile:{membership_status:'active'}};
 const sample=blob('portrait-01.webp');
 const publicKey='media_'+'a'.repeat(32);
 const member=publicFixture.media;
 Object.assign(member.fields,{media_id:publicKey,private_original_key:'private-model-media/'+model+'/'+publicKey+'.webp',
   file_type:'image/webp',file_size_bytes:sample.length,private_safe:true,public_safe:false,profile_audience_fixture:'members_only'});
 const protectedFile=kind==='private_pic'?blob('portrait-02.webp'):blob('deposit-demo.mp4');
 if(kind==='private_pic'){f.asset.fields.file_type=f.object.httpMetadata.contentType='image/webp';f.asset.fields.private_original_key=f.asset.fields.private_original_key.replace('.png','.webp')}
 f.asset.fields.file_size_bytes=f.object.size=protectedFile.length;
 f.object.customMetadata.sha256=createHash('sha256').update(protectedFile).digest('hex');
 const obj=(key)=>key===member.fields.private_original_key?
 {size:sample.length,httpMetadata:{contentType:'image/webp'},customMetadata:{media_id:publicKey,model_record_id:model,sha256:'a'.repeat(64)},body:sample}:
 key===f.asset.fields.private_original_key?{...f.object,body:protectedFile}:null;
 const acts=[];
 const inventory=bookingFixture(sigil,model,identity,synthetic);
 const env={fixtureAccess:'granted',VFINAL_QA_LINE_SESSION_SECRET:tokenSecret,VFINAL_QA_SESSIONS:{get:async k=>k===kvKey?identity:null,put:async()=>{}},
 VFINAL_QA_AUTHORITY:AUTH,VFINAL_QA_DEPOSIT_MEDIA:'true',VFINAL_QA_AUDIENCE_FIELD:'profile_audience_fixture',
 VFINAL_QA_PREVIEW_GATE:f.env.PRIVATE_PREVIEW_GATE,VFINAL_QA_SLOT_COORDINATOR:f.env.MODEL_MEDIA_SLOT_COORDINATOR,
 VFINAL_QA_MEDIA:{head:async k=>obj(k),get:async k=>obj(k)},
 VFINAL_QA_CONSOLE:{async fetch(req){
   const u=new URL(req.url);assert.equal(u.origin,'https://model-console-qa.internal');
   const table=decodeURIComponent(u.pathname.split('/')[3]);
   if(table==='Models' && u.pathname.split('/')[4]===model)return Response.json(inventory.record);
   acts.push(req.method+' '+table);
   const record=(...records)=>Response.json({records});
   if(table==='tblVv58TCbwh5j1fS')return record({id:'recClient',fields:{line_user_id:subject}});
   if(table==='MMD — LINE OFC Client Import Staging')return record();
   if(table==='MMD — Member Entitlements')return record({id:'recEntitlement',fields:{line_user_id:subject,capability:'public_member',access_status:'active'}});
   if(table==='MMD — Model Offer Rules')return record({id:'recRule',fields:{Model:[model],status:'Active',offer_type:'companion',audience_scope:['Public Member'],sales_visibility:'on',customer_sell_rate_thb:3500,price_visibility:'visible',version:1}});
   if(table==='tblI4B0bI446vp9GX'&&!u.pathname.split('/')[4])return record({id:model,fields:{fldShiT60bmCxFxRu:'NOVA PV'}});
   if(table==='MMD — Model Media Assets'&&!u.pathname.split('/')[4])return record(member,f.asset);
   if(table==='MMD — Model Media Assets')return Response.json(f.asset);
   return f.env.AIRTABLE_HTTP.fetch(req);
 }},
 VFINAL_QA_BOOKING_SERVICE_KEY:inventory.serviceKey,VFINAL_QA_BOOKING:inventory.worker};
 const QAissuer=createVFinalLineQaEntry({async fetch(req){
   const path=new URL(req.url).pathname;
   if(path.endsWith('/start'))return Response.json({data:{member_resolved:true}},{headers:{'set-cookie':synthetic+'; Secure; HttpOnly; Path=/'}});
   const brand=sigil?'sigil':'public';
   const data=path.endsWith('dashboard')?{}:{brand_audience:brand,authority:'canonical_member_account_v1',status:'active',access:sigil?env.fixtureAccess:'checking',level:sigil?'premium':'public_member',levelVerified:true};
   return Response.json({ok:true,data},{headers:{'x-mmd-brand-authority':'canonical_member_account_v1'}});
 }},async (url,opts)=>Response.json({sub:opts.body.get('id_token')==='qa-sample'?subject:'U'+'d'.repeat(32),aud:'2012247942',exp:Date.now()/1000+600}));
 const gateway={MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',MY_MMD_VFINAL_PREVIEW_RELEASE:RELEASE,
  MY_MMD_VFINAL_PREVIEW_ORIGIN:{fetch:originFile},VFINAL_QA_NATIVE:{fetch:r=>servePreview(r,env,check=>route(check))}};
 const route=async req=>{
   const p=new URL(req.url).pathname;
   const v=forwardQA(req,gateway)||routeProductionNextLv(req,gateway); if(v)return v;
   if(['/api/member/app/dashboard','/api/member/app/membership','/member/api/liff/profile','/member/api/liff/start'].includes(p)){
     return QAissuer(req,{...env,VFINAL_QA_MEMBER_RESOLVER:{fetch:async()=>new Response(null,{status:403})},VFINAL_QA_RESOLVER_SECRET:crypto.randomUUID()},{});
   }
   return new Response(null,{status:404});
 };
 const call=(path,opts={})=>route(new Request(QA+path,{...opts,headers:{cookie:synthetic,...(opts.method==='POST'?{origin:QA,'content-type':'application/json'}:{}),...opts.headers}}));
 return {inventory,env,route,call,payment,session,issued,identity,acts,model,member,f,gateway,AUTH};
}
