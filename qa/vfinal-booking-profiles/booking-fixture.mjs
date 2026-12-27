// Test storage only. All outbound fetches are rejected except this in-memory GET data.
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {bookingWorker} from './local-api.mjs';
import assert from 'node:assert/strict';
const scopeEnv=new AsyncLocalStorage();
// Only chain the other in-memory harness. Never forward to the native fetch.
const otherFixture=globalThis.fetch?.mockScopeOnly===true?globalThis.fetch:null;
globalThis.fetch=async(input,init)=>{
 const local=scopeEnv.getStore();
 if(!local && otherFixture)return otherFixture(input,init);
 if(!local)throw Error('I/O disabled');
 return local(input,init);
};
globalThis.fetch.mockScopeOnly=true;
export function bookingFixture(sigil,model,identity,cookie){
 const controls={entitled:true,hide:false,verified:true,actions:[],denied:0};
 const member='recFilterMember001',entitlement='recFilterEntitle01';
 const record={id:model,fields:{status:'active',can_work_private:sigil,can_work_public:!sigil,
  body_type:'athletic',skin_tone:'medium',height_cm:182,weight_kg:73,working_name:'NOVA PV',folder_name:'NOVA PV',unique_key:'nova-pv',
  public_province:'กรุงเทพฯ',public_nationality:'ไทย',customer_lane:sigil?'gay':'straight',private_service_level:'vip',access_folder:'premium',...(sigil?{private_tier:'premium'}:{})}};
 const serviceKey=crypto.randomUUID();
 const answer=async(input,init={})=>{
  const u=new URL(input.url||input);
  if(u.origin!=='https://api.airtable.com'||!u.pathname.startsWith('/v0/qa_local_only/')||(init.method||input.method||'GET')!=='GET'){
    controls.denied++;throw Error('test read only');
  }
  const table=decodeURIComponent(u.pathname.split('/').at(-1));
  const list=(...records)=>Response.json({records});
  if(table==='Members')return list({id:member});
  if(table===member)return Response.json({id:member,fields:{member_id:identity.member_id,'MMD — Member Entitlements':controls.entitled?[entitlement]:[]}});
  if(table==='MMD — Member Entitlements')return list({id:entitlement,fields:{member:[member],capability:'private_premium',member_status:'active',access_status:'active'}});
  if(table==='Models'||table===model){
   const row={id:model,fields:{...record.fields,status:controls.hide?'hidden':'active'}};
   return table===model?Response.json(row):list(row);
  }
  return list();
 };
 const workerEnv={AIRTABLE_API_KEY:'test-only',AIRTABLE_BASE_ID:'qa_local_only',AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES:serviceKey,
  MEMBER_PAGES_WORKER:{async fetch(r){
    assert.ok(r.headers.get('cookie')===cookie);
    assert.equal(new URL(r.url).pathname,'/__internal/booking/discovery-viewer');
    const memberRef=createHash('sha256').update('mmd-discovery-member-v1:'+identity.member_id).digest('hex');
    return Response.json({ok:true,identity_binding_verified:controls.verified,memberRef});
  }}};
 const worker={async fetch(req){
   const action=(await req.clone().json()).operation;
   assert.equal(action,'search');controls.actions.push(action);
   return scopeEnv.run(answer,async()=>bookingWorker.fetch(req,workerEnv,{}));
 }};
 return {worker,serviceKey,record,controls};
}
