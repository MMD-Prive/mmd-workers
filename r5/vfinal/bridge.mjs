import {profileDepositMatches} from '../../member-pages-worker/src/private-preview.js';
import {chosenRow} from '../flush/main-asset.mjs';
import {examples} from './examples.mjs';
// Local bridge only. The original Flush reader is the gate for EVERY profile and media read.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {photosFor} from '../profile/policy.mjs';
import {readCheckedPhoto} from '../flush/selection.mjs';
import {thumbBytes} from '../profile/thumbnails.mjs';
const load=file=>readFileSync(new URL(file,import.meta.url));
const pins=JSON.parse(load('../r5-lock.json')).r5;
const digest=b=>createHash('sha256').update(b).digest('hex');
const tierName={standard:'Standard',premium:'Premium',gws:'GWs',ems:'EMs'};
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const deny=()=>new Response(null,{status:404,headers});
const known=['demo_dash','demo_opening','demo_ask'];
const extra={intro:['members_only','clip'],portrait:['deposit_only','photo'],film:['deposit_only','clip']};

// These example attributes stand in for the approved MY MMD V Final projection.
// Display name always comes from the approved Flush run, never from this table.
export function makeProfiles({side,id,profiles,members,profile,env}) {
  const details=new Map(),deposits=new Map(),bookings=new Map(),played=new Set(),choices=new Map();
  for(const key of profiles.keys()){
    if(!examples.has(key))continue;
    const {nickname,height_cm,weight_kg,body_type,skin_tone,customer_lane,work_capabilities,nationality,province}=examples.get(key);
    details.set(key,{model_id:key,scope:side==='public'?'public':'private',
      nickname,height_cm,weight_kg,body_type,skin_tone,reviews:structuredClone(examples.get(key).reviews),
      public_profile:{customer_lane,work_capabilities:[...work_capabilities],nationality,province},
      assets:new Map(key===id?[...known.map(k=>[k,['members_only','photo']]),...Object.entries(extra)]
        .map(([k,[audience,kind]])=>[k,{model_id:key,side,approved:true,kind,profile_media_audience:audience}]):[])});
  }
  function memberAsset(binding,k) {
    const photo=photosFor(binding.entry).find(m=>m.media_id===k);
    const proof=binding.approvals.get(k);
    if(!photo || !chosenRow(binding,k) || k===binding.entry.main || proof?.modelId!==binding.recordId || proof.side!==side ||
       proof.mediaId!==k || proof.role!==photo.role || proof.customerApproved!==true ||
       proof.sha256!==pins['tart-'+photo.role+'-'+side+'-r5.png'] || proof.object?.sha256!==proof.sha256)return;
    return {modelId:binding.recordId,mediaId:k===binding.original?binding.originMedia:k,object:{...proof.object}};
  }
  function asset(row,binding,k) {
    const a=row.assets.get(k);
    if(!a || a.approved!==true || a.model_id!==row.model_id || a.side!==side)return;
    const type=known.includes(k)?['members_only','photo']:Object.hasOwn(extra,k)?extra[k]:null;
    if(!type || a.profile_media_audience!==type[0] || a.kind!==type[1])return;
    const source=known.includes(k)?memberAsset(binding,k):null;
    if(known.includes(k)&&!source)return;
    return {k,kind:type[1],restricted:type[0]==='deposit_only',source};
  }
  // The selected booking comes from the member service. A grant cannot select
  // its own booking by supplying two mutually consistent identifiers.
  function paid(view,key) {
    const b=deposits.get(view.memberRef), booking=bookings.get(view.memberRef);
    if (!b || b.verified!==true || b.memberRef!==view.memberRef || b.model_id!==key ||
        b.side!==side || !b.booking || b.booking!==b.paymentBooking || b.status!=='deposit_paid' ||
        booking?.verified!==true || !booking.clientId || booking.clientId!==view.clientId || booking.memberRef!==view.memberRef ||
        booking.modelId!==key || booking.side!==side || booking.current!==b.booking ||
        !Array.isArray(booking.sessions) || booking.sessions.length!==1 ||
        !Array.isArray(booking.payments) || booking.payments.length!==1)return null;
    const [session]=booking.sessions,[payment]=booking.payments;
    if (!b.sessionRecordId || !b.paymentRecordId || !b.verificationRef ||
        session?.fields?.model_work_lane!==(side==='public'?'public_model':'private_model') ||
        !profileDepositMatches({...b,modelId:key,bookingRef:booking.current,workLane:side==='public'?'public_model':'private_model'},booking.clientId,session,payment))return null;
    return {key:JSON.stringify([side,view.memberRef,key,session.id,'film']),
      proof:JSON.stringify([session.id,b.booking,payment.id,b.verificationRef])};
  }
  async function resolve(client,key){
    const view=members.get(client),ref=view?.memberRef;
    const card=await profile(client,key),binding=profiles.get(key),row=details.get(key);
    if(!card || !view || members.get(client)!==view || view.memberRef!==ref || view.verifiedMember!==true ||
       card.id!==key || row?.model_id!==key || row.scope!==(side==='public'?'public':'private') ||
       binding?.entry.side!==side || binding.recordId!==key || !Object.hasOwn(tierName,binding.entry.tier))return;
    const assets=[...row.assets.keys()].map(k=>asset(row,binding,k)).filter(Boolean);
    const receipt=paid(view,key), paidHere=!!receipt, useKey=receipt?.key;
    return {card,view,ref,row,binding,assets,paidHere,useKey,proof:receipt?.proof,rev:binding.entry.revision};
  }
  function project(c){
    const {card,row,binding,assets,paidHere,useKey}=c;
    const choicesForMember=choices.get(c.ref);
    const {average,count,summary}=row.reviews??{};
    const reviews=Number.isSafeInteger(count) && count>0 && Number.isFinite(average) && average>=1 && average<=5
      ? {average:Math.round(average*10)/10,count,summary:Object.fromEntries(['th','en','zh'].map(lang=>
          [lang,typeof summary?.[lang]==='string'?summary[lang].trim():'']))}:null;
    return {id:card.id,name:card.name,reviews,nickname:row.nickname,tier:tierName[binding.entry.tier],
      height_cm:row.height_cm,weight_kg:row.weight_kg,body_type:row.body_type,skin_tone:row.skin_tone,
      public_profile:row.public_profile,media:assets.filter(a=>!a.restricted).map(({k,kind})=>({k,kind})),
      hasPrivate:assets.some(a=>a.restricted),paidHere,
      privateMedia:paidHere?assets.filter(a=>a.restricted).map(({k,kind})=>({k,kind,used:kind==='clip'&&played.has(useKey)})):[],
      fav:!!choicesForMember?.fav.has(card.id),inCart:!!choicesForMember?.cart.has(card.id)};
  }
  async function read(client,key){
    const c=await resolve(client,key);
    if(!c)return null;
    const state=choices.get(c.ref);
    if(!state?.cart.size)return {...project(c),cartCount:0};
    const cart=await visibleCart(client,c,state);
    const fresh=await resolve(client,key);
    return fresh && fresh.ref===c.ref && fresh.view===c.view ? {...project(fresh),cartCount:cart.length}:null;
  }
  async function visibleCart(client,c,state){
    const cart=[];
    for(const item of state.cart){
      const record=await resolve(client,item);
      if(record && record.view===c.view && record.ref===c.ref)cart.push(record.card);
    }
    return cart;
  }
  async function action(client,key,op){
    const c=await resolve(client,key);
    if(!c || !['fav','unfav','cart','remove','list'].includes(op))return deny();
    const state=choices.get(c.ref)??{fav:new Set(),cart:new Set()};
    if(op==='fav')state.fav.add(key);
    if(op==='unfav')state.fav.delete(key);
    if(op==='cart')state.cart.add(key);
    if(op==='remove')state.cart.delete(key);
    choices.set(c.ref,state);
    const cart=await visibleCart(client,c,state);
    return Response.json({cart,fav:state.fav.has(key)},{headers});
  }
  async function media(client,key,k,mode,revalidate,deferClip){
    const start=await resolve(client,key),a=start?.assets.find(i=>i.k===k);
    if(!a || !['thumbnail','media','private'].includes(mode) || a.restricted!==(mode==='private') ||
       (a.restricted && (!start.paidHere || (a.kind==='clip' && played.has(start.useKey)))) ||
       (mode==='thumbnail' && a.kind!=='photo'))return deny();
    let bytes;
    if(a.source){
      const raw=await readCheckedPhoto(env.QA_CURATED_FLUSH_MEDIA,a.source);
      if(raw)bytes=mode==='thumbnail'?thumbBytes(a.source.object.sha256,side):Buffer.from(raw);
    }else if(a.kind==='clip'){
      bytes=load(a.restricted?'assets/deposit-demo.mp4':'assets/public-demo.mp4');
    }else{
      const name='tart-avatar-'+side+'-r5.png';
      bytes=load('../worker/assets/'+name);
      if(digest(bytes)!==pins[name])return deny();
    }
    if(!bytes)return deny();
    const end=await resolve(client,key);
    if(!end || end.ref!==start.ref || end.view!==start.view || end.binding!==start.binding || end.rev!==start.rev ||
       JSON.stringify(end.assets.find(i=>i.k===k))!==JSON.stringify(a))return deny();
    if(revalidate && !await revalidate())return new Response(null,{status:403,headers});
    if(a.restricted && (!end.paidHere||end.proof!==start.proof||end.useKey!==start.useKey))return deny();
    const response=new Response(bytes,{headers:{...headers,'Content-Type':a.kind==='clip'?'video/mp4':'image/png'}});
    if(a.restricted && a.kind==='clip'){
      // Keep the final proof check and debit synchronous in this single-process mock.
      const consume=()=>{
        const receipt=paid(end.view,key);
        if(members.get(client)!==end.view || end.view.memberRef!==end.ref ||
           !receipt || receipt.key!==end.useKey || receipt.proof!==end.proof ||
           profiles.get(key)!==end.binding || end.binding.entry.revision!==end.rev ||
           details.get(key)!==end.row || !asset(end.row,end.binding,k) || played.has(end.useKey))return false;
        played.add(end.useKey);
        return true;
      };
      if(deferClip)deferClip(response,consume);
      else if(!consume())return deny();
    }
    return response;
  }
  return {read,media,action,details,deposits,bookings};
}
