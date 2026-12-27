// Local composition root. Every member page and byte goes through the PR's
// session, membership and booking lookup, then through the current Flush policy.
import {createHash} from 'node:crypto';
import {chosenRow} from '../flush/main-asset.mjs';
import {useQaEntry} from './entries.mjs';
import {setup} from '../../qa/vfinal-booking-profiles/fixture.mjs';
import {profileViewer,allowProfile} from '../profile/authority.mjs';
import {STATIC,QA,r5Contract,searchPath} from '../../qa/vfinal-booking-profiles/shared.mjs';
import {memberPage} from '../flush/member-page.mjs';
import {examples} from '../vfinal/examples.mjs';
import {demoReviews} from './ratings-data.mjs';
import {customerReviews} from '../vfinal/approved-reviews.mjs';
const deny=(status=404)=>new Response(null,{status,headers:{'cache-control':'private, no-store',vary:'Cookie'}});
const memberRef=id=>createHash('sha256').update('mmd-discovery-member-v1:'+id).digest('hex');
export function connect(a){
 const {id,side}=a,scope=side==='public'?'public':'private',lane=side==='public'?'curated':'sigil';
 const x=setup(lane,'private_pic',id);
 const profile=examples.get(id),key=side==='public'?'nova-pv':'ray-pn';
 const ratings=demoReviews(id,side);
 const fields=x.inventory.record.fields;
 const province={bangkok:'กรุงเทพมหานคร',chiangmai:'เชียงใหม่'};
 const nationality={thai:'ไทย'};
 const build={athletic:'สมส่วน',slim:'เพรียว'},skin={warm:'ผิวสองสี',tan:'ผิวแทน'};
 Object.assign(fields,{folder_name:profile.folder,working_name:profile.folder,unique_key:key,
   weight_kg:profile.weight_kg,height_cm:profile.height_cm,skin_tone:profile.skin_tone==='warm'?'medium':profile.skin_tone,
   body_type:profile.body_type,public_province:province[profile.province],public_nationality:nationality[profile.nationality],
   customer_lane:profile.customer_lane,private_service_level:profile.work_capabilities.includes('vip')?'vip':'pn'});
 const binding=a.profiles.get(id);
 fields['MMD — Model Media Assets']=binding.assets.map(row=>row.id);
 // This adapter uses the schema contract. Hosted samples stay in a separate environment.
 delete x.env.VFINAL_QA_AUDIENCE_FIELD;
 x.env.PROFILE_MEDIA_AUDIENCE_FIELD='profile_media_audience';
 const originalConsole=x.env.VFINAL_QA_CONSOLE;
 x.env.VFINAL_QA_CONSOLE={async fetch(req){
   const u=new URL(req.url),parts=decodeURIComponent(u.pathname).split('/');
   if(parts[3]!=='MMD — Model Media Assets')return originalConsole.fetch(req);
   if(u.origin!=='https://model-console-qa.internal'||req.method!=='GET'||parts.length!==5||u.search)return deny();
   // A withdrawn or pending main is ineligible, not an outage of the registry.
   if(a.refreshSelection && !a.refreshSelection(id))return deny();
   const hits=binding.assets.filter(row=>row.id===parts[4]);
   return hits.length===1?Response.json(hits[0]):deny();
 }};
 const matchesMain=(model,row,linked)=>{
   if(a.refreshSelection && !a.refreshSelection(id))return false;
   const main=chosenRow(binding,binding.entry.main);
   return model===id&&a.profiles.get(id)===binding&&linked.length===binding.assets.length&&
     main?.id===row.id&&main.fields.media_id===row.fields.media_id&&
     binding.assets.every(asset=>linked.includes(asset.id))&&
     main.fields.private_original_key===row.fields.private_original_key&&
     main.fields.review_status===row.fields.review_status;
 };
 const member=x.identity.member_id,subject=x.identity.line_user_id,ref=memberRef(member);
 a.member.memberRef=ref;
 // Other released mock models do not confer a booking entitlement.
 a.member.eligibleModels=[id];
 // Server fixtures are keyed to the verified member, never request parameters.
 const principal={
   binding:{memberId:member,subject,memberRef:ref,clientId:'client-'+side,verified:true},
   points:{memberId:member,sourceVerified:true,get earnedTotal(){return a.member.earnedTotal}},
   history:{memberId:member,verified:true,get completedServices(){return a.member.completedServices}},
   entitlement:{memberId:member,source_status:'verified',fail_closed:true,member_blocked:false,
     get tier(){return a.member.tier},get tiers(){return a.member.tiers},get exclusive(){return a.member.exclusive}}
 };
 const eligible=(who,world)=>{
   const viewer=profileViewer(who,world,principal.binding,a.member,principal.points,principal.history,principal.entitlement);
   return viewer && principal.binding.clientId===a.member.clientId && a.record.id===id && !x.inventory.controls.hide &&
     (!a.refreshSelection||a.refreshSelection(id)) &&
     allowProfile(viewer,a.record,x.inventory.record,binding.entry);
 };
 const read=async(client,model)=>{
   if(client!=='reader'||model!==id)return null;
   const card=await a.book.read(client,model);
   return card?{...card,reviews:customerReviews(ratings,id,side)}:null;
 };
 const actorOK=who=>x.identity.expires_at>Date.now() && x.identity.member_profile?.membership_status==='active' &&
   who.memberId===member&&who.lineUserId===subject&&
   x.identity.member_id===member&&x.identity.line_user_id===subject&&
   a.member.memberRef===ref&&a.member.verifiedMember===true&&a.member.active===true&&a.member.side===side;
 // Descriptive data may be absent. Never fill it from the skin, URL or another model.
 const optional=(v,w)=>v==null||v===''||w==null||w===''||v===w;
 function project(card,item){
   const p=card.public_profile,f=item.public_profile;
   return {...card,height_cm:item.height_cm&&card.height_cm||null,weight_kg:item.weight_kg&&card.weight_kg||null,
     body_type:item.body_type&&card.body_type,skin_tone:item.skin_tone&&card.skin_tone,
     public_profile:{...p,customer_lane:f.customer_lane&&p.customer_lane,
       province:f.province&&p.province,nationality:f.nationality&&p.nationality}};
 }
 const resolve=async(request,world,who,items,revalidate,deferClip)=>{
   if(world!==lane||!actorOK(who))return deny(403);
   const u=new URL(request.url),p=u.pathname,q=u.searchParams;
   const item=items.length===1?items[0]:null;
   const valid=item?.model_id===id&&item.model_key===key&&item.scope===scope;
   const card=valid&&eligible(who,world)?await read('reader',id):null;
   const visible=card && eligible(who,world) && card.id===id && card.name===item.public_profile.folder_display_name &&
     card.name===item.display_name&&optional(card.public_profile.customer_lane,item.public_profile.customer_lane)&&
     optional(card.height_cm,item.height_cm)&&optional(card.weight_kg,item.weight_kg)&&
     optional(build[card.body_type],item.body_type)&&optional(skin[card.skin_tone],item.skin_tone)&&
     optional(province[card.public_profile.province],item.public_profile.province)&&
     optional(nationality[card.public_profile.nationality],item.public_profile.nationality)&&
     Array.isArray(card.public_profile.work_capabilities)&&card.public_profile.work_capabilities.length>0&&
     JSON.stringify(card.public_profile.work_capabilities)===JSON.stringify(item.public_profile.work_capabilities);
   if(!actorOK(who))return deny(403);
   const lang=q.get('lang')||'th';
   const home=p==='/my-mmd/home'&&[...q.keys()].every(k=>k==='lang');
   if(home)request=new Request(QA+'/my-mmd/home?view=discovery&lang='+lang,{headers:request.headers});
   const listing=home||(p==='/my-mmd/home'&&q.get('view')==='discovery'&&!q.has('new_model_photo'));
   if(!visible&&!listing)return deny();
   if(p===searchPath||p.endsWith('/model-profile')||p.endsWith('/booking')){
     return [{...item,has_private_media:card.hasPrivate,reviews:card.reviews,
       main_photo:{thumbnail:'/my-mmd/home?view=discovery&new_model_photo='+id+'&variant=thumbnail'}}];
   }
   if(p===STATIC+'model-profile.html'){
     if(q.get('model')!==key)return deny();
     request=new Request(QA+'/my-mmd/?model_profile='+id+'&lang='+lang,{headers:request.headers});
   }else{
     for(const k of ['model_profile','model','id','new_model_photo']){
       if(q.has(k)&&q.get(k)!==id)return deny();
     }
   }
   const app={side,book:{...a.book,
     media:(client,model,item,mode)=>a.book.media(client,model,item,mode,revalidate,
       (response,consume)=>deferClip(response,()=>actorOK(who)&&eligible(who,world)&&consume())),
     read:async(client,model)=>{
     const fresh=await read(client,model);
     return fresh&&visible?project(fresh,item):null;
   }},image:a.image,list:async client=>visible?
      (await a.list(client)).filter(v=>v.id===id&&v.name===card.name):[]};
   const res=await memberPage(app,'reader',request);
   if(!actorOK(who))return deny(403);
   if(visible && (!eligible(who,world) || !(await a.profile('reader',id)) || !eligible(who,world)))return deny();
   return res;
 };
 x.env.R5_PROFILE_MODE=x.gateway.R5_PROFILE_MODE=r5Contract;
 x.env.R5_PROFILE_QA={contract:r5Contract,resolve,matchesMain};
 useQaEntry(x);
 // Only the in-process browser harness injects this synthetic member session.
 async function serve(request){
   const u=new URL(request.url);
   if(u.origin!=='http://127.0.0.1:9743')return deny(403);
   const headers={};
   if(request.headers.get('x-profile-preview')==='1')headers['x-profile-preview']='1';
   if(request.method==='POST'&&request.headers.get('origin')!==u.origin)return deny(403);
   if(request.headers.get('sec-fetch-site')==='cross-site')return deny(403);
   return x.call(u.pathname+u.search,{method:request.method,headers});
 }
 return {x,key,ratings,serve,principal};
}
