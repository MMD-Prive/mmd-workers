// QA only. Use the member Booking operation, which binds the session to the
// current entitlement. Standalone /models/search cannot resolve a private member.
import {handleMemberBooking} from './qa-booking-search.mjs';
import {publicProfileFields} from '../../../sigil-booking-worker/src/model-image-policy-worker.js';
import {inferCustomerModelFolder} from '../../../sigil-booking-worker/src/customer-search-policy.js';
import {profileMediaConsent} from './private-preview.js';
import {QA} from './shared.mjs';

const validId = id=>/^rec[a-zA-Z0-9]{14}$/.test(id||'');
async function readConsole(media,path) {
 const result=await media.AIRTABLE_HTTP.fetch(new Request('https://api.airtable.com/v0/qa_local_only/'+path,{redirect:'error'}));
 if(!result.ok)throw Error('QA profile read unavailable');
 return result.json();
}
async function project(media,row,key) {
 const id=row.model_id;
 const record=await readConsole(media,'Models/'+id);
 if(record.id!==id||!record.fields)return null;
 const f=record.fields;
 const slug=String(f.unique_key||f.canonical_slug||f.model_key||'').trim().toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug)||key&&slug!==key)return null;
 const q=new URLSearchParams({filterByFormula:"FIND('"+id+"',ARRAYJOIN({Model}))",pageSize:"100"});
 const mediaList=await readConsole(media,encodeURIComponent('MMD — Model Media Assets')+'?'+q);
 if(!Array.isArray(mediaList.records))throw Error('QA registry unavailable');
 const privateAllowed=mediaList.records.some(({fields:a})=>a?.review_status==='approved'&&a.private_safe===true&&
   Array.isArray(a.Model)&&a.Model.length===1&&a.Model[0]===id&&['flash_preview','private_gallery'].includes(a.media_type)&&
   /^(image\/(jpeg|png|webp)|video\/mp4)$/.test(a.file_type)&&profileMediaConsent(a,media));
 const profile=publicProfileFields(f);
 return {scope:row.scope,model_key:slug,model_id:id,display_name:profile.folder_display_name||row.display_name,
   has_private_media:privateAllowed,public_profile:profile,access_folder:inferCustomerModelFolder(f),
   height_cm:Number(f.height_cm),weight_kg:Number(f.weight_kg),
   body_type:new Map([['lean','เพรียว'],['athletic','สมส่วน'],['muscular','มีกล้าม'],['slim','ผอมบาง'],['soft','ท้วม']]).get(f.body_type),
   skin_tone:new Map([['fair','ผิวขาว'],['light','ผิวขาวเหลือง'],['medium','ผิวสองสี'],['tan','ผิวแทน'],['deep','ผิวเข้ม']]).get(f.skin_tone)};
}
export async function searchQA(env,media,who,scope,cookie,key,selected=''){
 if(!media||!env.VFINAL_QA_BOOKING?.fetch||!media.PROFILE_MEDIA_AUDIENCE_FIELD||
    typeof env.VFINAL_QA_BOOKING_SERVICE_KEY!=='string'||env.VFINAL_QA_BOOKING_SERVICE_KEY.length<32)return null;
 if(selected&&!validId(selected))return [];
 const url=new URL('/member/api/liff/booking/search',QA);
 url.search=new URLSearchParams({scope,q:selected||''});
 const request=new Request(url,{headers:{cookie},redirect:'error'});
 const res=await handleMemberBooking(request,{
   ...media,AIRTABLE_TABLE_CLIENTS:'tblVv58TCbwh5j1fS',
   AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES:env.VFINAL_QA_BOOKING_SERVICE_KEY,
   SIGIL_BOOKING_WORKER:{async fetch(req){
    // Only allow member search, even if the caller code changes in the future.
    if(req.url!=='https://sigil-booking.internal/__internal/member-booking'||req.method!=='POST')throw Error('QA read only');
    const input=await req.clone().json();
    if(input.operation!=='search'||input.scope!==scope||input.member_id!==who.memberId||input.q!==(selected||''))throw Error('QA scope');
    return env.VFINAL_QA_BOOKING.fetch(req);
   }}
 },{readSession:async()=>who});
 if(res.status===403||res.status===401)return [];
 if(!res.ok)return null;
 const body=await res.json();
 if(body.ok!==true||body.scope!==scope||!Array.isArray(body.items))return null;
 const rows=body.items.filter(r=>r?.scope===scope&&validId(r.model_id)&&(!selected||r.model_id===selected));
 if(selected)return rows.length===1?rows:[];
 if(rows.length>8||new Set(rows.map(r=>r.model_id)).size!==rows.length)return null;
 const items=await Promise.all(rows.map(row=>project(media,row,key)));
 return items.filter(Boolean);
}
