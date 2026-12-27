// Staging-only named service bindings. No public routes, no Airtable credentials.
// All model and deposit data below are synthetic. Only QA grants have durable state.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {model,keyFor,fixtureSet} from './hosted-bindings.mjs';
import {assets} from './qa-assets.mjs';
export {ModelMediaSlotCoordinator} from '../../shared/model-media-slot-coordinator.mjs';
const json=o=>Response.json(o,{headers:{'cache-control':'no-store'}});
const deny=(status=403)=>new Response(null,{status});
const rows=(...records)=>json({records});
const grants='MMD — Private Flash Preview Grants',audit='tblcjjCW0pXvlhNQQ';
const guard=(req,env)=>{
 const actor=req.headers.get('x-qa-actor'),lane=req.headers.get('x-qa-lane');
 if(env.FIXTURE_SET!==fixtureSet||!(env.SERVICE_KEY?.length>=32)||req.headers.get('x-qa-internal')!==env.SERVICE_KEY||
    !/^[a-f0-9]{64}$/.test(actor||'')||!['curated','sigil'].includes(lane)||req.headers.has('cookie'))return null;
 return {actor,lane,client:'rec'+actor.slice(0,14),alias:'U'+actor.slice(0,32)};
};
const catalog=({lane})=>({id:model,fields:{
 working_name:'NOVA PV',folder_name:'NOVA PV',unique_key:'nova-pv',status:'active',access_folder:'premium',
 public_province:'กรุงเทพฯ',public_nationality:'ไทย',private_service_level:'vip',customer_lane:lane==='curated'?'straight':'gay',
 body_type:'athletic',skin_tone:'medium',height_cm:182,weight_kg:73,fldShiT60bmCxFxRu:'NOVA PV'
}});
const gallery=assets.map((a,i)=>({id:a.rid,fields:{Model:[model],media_id:a.media,file_type:a.type,file_size_bytes:a.size,
 media_type:'private_gallery',private_original_key:keyFor(a),r2_bucket:'mmd-private-model-media',
 public_safe:false,private_safe:true,review_status:'approved',profile_audience_fixture:i?'deposit_only':'members_only'}}));
// r2_bucket is the policy's logical label. The only storage binding is the private QA bucket.
export class Booking extends WorkerEntrypoint{
 async fetch(req){
  const caller=guard(req,this.env);
  if(!caller||req.method!=='POST'||req.url!=='https://sigil-booking.internal/__internal/member-booking')return deny();
  const scope=caller.lane==='sigil'?'private':'public',input=await req.json().catch(()=>null);
  if(input?.operation!=='search'||input.scope!==scope||typeof input.q!=='string')return deny();
  return json({ok:true,scope,items:['',model].includes(input.q)?[{model_id:model,scope,display_name:catalog(caller).fields.working_name}]:[]});
 }
}
export class Console extends WorkerEntrypoint{
 async fetch(req){
  const caller=guard(req,this.env),url=new URL(req.url);
  if(!caller||url.origin!=='https://model-console-qa.internal'||!url.pathname.startsWith('/v0/qa_local_only/'))return deny();
  const parts=decodeURIComponent(url.pathname).split('/'),[, , ,table,id]=parts;
  if(parts.length>5)return deny();
  const filter=url.searchParams.get('filterByFormula')||'';
  const {actor,alias,client}=caller;
  if(table===grants||table===audit){
   const store=this.env.QA_GRANTS;
   return store.get(store.idFromName(actor)).fetch(new Request(req.url,{method:req.method,body:req.body,duplex:'half',headers:{'x-client':client}}));
  }
  if(req.method!=='GET')return deny(405);
  const session={id:'recSession0000000',fields:{session_id:'booking-1',model_work_lane:caller.lane==='sigil'?'private_model':'public_model',Client:[client],'Canonical Model':[model],confirmation_status:'confirmed',payment_status:'deposit_paid'}};
  const receipt={id:'recPayment0000000',fields:{session_id:'booking-1',Client:[client],payment_stage:'deposit','Payment Status':'Paid','Verification Status':'verified',Amount:500,'Payment Reference':'qa-only',official_verification_ref:'qa-test-only'}};
  switch(table){
   case 'Models':case 'tblI4B0bI446vp9GX':return id? id===model?json(catalog(caller)):deny(404):rows(catalog(caller));
   case 'tblVv58TCbwh5j1fS':return filter.includes(alias)?rows({id:client,fields:{line_user_id:alias}}):rows();
   case 'MMD — Member Entitlements':return rows({id:'recQaEntitlement1',fields:{line_user_id:alias,capability:'public_member',access_status:'active'}});
   case 'MMD — Model Offer Rules':return rows({id:'recQaOffer0000000',fields:{Model:[model],status:'Active',offer_type:'companion',audience_scope:['Public Member'],sales_visibility:'on',customer_sell_rate_thb:3500,price_visibility:'visible',version:1}});
   case 'MMD — Model Media Assets':return id?gallery.some(a=>a.id===id)?json(gallery.find(a=>a.id===id)):deny(404):rows(...gallery);
   case 'tblk0NqOj3NM5tEjs':return rows({id:'recQaPolicy000000',fields:{Model:[model],status:'Active',deposit_preview_gate:'None',photo_visibility_policy:'Active eligible only'}});
   case 'tblC98mKWbzmPuNzX':case 'tblWGGJJOx5eBvBZJ':{
    const record=table==='tblC98mKWbzmPuNzX'?session:receipt;
    if(id)return id===record.id?json(record):deny(404);
    return filter==="{session_id}='booking-1'"?rows(record):rows();
   }
   default:return rows();
  }
 }
}
export class QaGrants {
 constructor(ctx){this.db=ctx.storage}
 async alarm(){await this.db.deleteAll()}
 async fetch(req){
  const u=new URL(req.url),[, , ,table,id]=decodeURIComponent(u.pathname).split('/');
  const client=req.headers.get('x-client');
  if(!/^rec[a-f0-9]{14}$/.test(client||''))return deny();
  if(req.method==='GET'&&table===grants&&!id){
   const token=/^\{preview_token_hash\}='([a-f0-9]{64})'$/.exec(u.searchParams.get('filterByFormula')||'')?.[1];
   const rec=token?await this.db.get('grant:'+token):null;
   return rec&&rec.fields.Client[0]===client?rows(rec):rows();
  }
  const f=(await req.json().catch(()=>null))?.fields;
  if(!f)return deny();
  if(req.method==='POST'&&table===audit&&f.outcome==='consumed'&&f.Client?.[0]===client){
   await this.db.put('last-audit',{at:Date.now(),kind:f.media_kind});
   return json({id:'recQaAudit0000000',fields:f});
  }
  if(table!==grants)return deny();
  if(req.method==='POST'&&!id&&f.Client?.[0]===client&&f.Model?.[0]===model&&f.required_gate==='profile_booking_deposit'&&
   f.deposit_verified===true&&f.official_verification_ref==='qa-test-only'&&/^[a-f0-9]{64}$/.test(f.preview_token_hash)){
   const rec={id:'rec'+crypto.randomUUID().replaceAll('-','').slice(0,14),fields:f};
   await this.db.setAlarm(Date.now()+86400000);
   await this.db.put({['grant:'+f.preview_token_hash]:rec,[rec.id]:f.preview_token_hash});
   return json(rec);
  }
  if(req.method==='PATCH'&&/^rec[a-f0-9]{14}$/.test(id)&&f.grant_status==='consumed'&&f.view_count===1){
   const token=await this.db.get(id);
   const rec=token?await this.db.get('grant:'+token):null;
   if(!rec||rec.fields.Client[0]!==client)return deny();
   Object.assign(rec.fields,{grant_status:'consumed',view_count:1,signed_url_status:'consumed'});
   await this.db.put('grant:'+token,rec);
   return json(rec);
  }
  return deny();
 }
}
// Deliberately omit the production resume path. One atomic decision per grant or booked clip.
export class QaPreviewGate {
 constructor(ctx){this.db=ctx.storage}
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(req.method==='GET'&&path==='/status')return deny(await this.db.get('used')?410:204);
  if(req.method!=='POST'||path!=='/consume')return deny(405);
  const {expiresAt,kind}=await req.json();
  if(!['private_clip','private_pic'].includes(kind)||!(Date.parse(expiresAt)>Date.now()))return deny(410);
  return this.db.transaction(async txn=>{
   if(await txn.get('used'))return deny(410);
   await txn.put('used',true);return deny(204);
  });
 }
}
export default {fetch(){return deny(404)}};
