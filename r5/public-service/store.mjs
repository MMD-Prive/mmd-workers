import {signMarker,validMarker} from './marker.mjs';
const base = 'https://api.airtable.com/v0/appTHAbI1W34FPxUg/';
const bookings = 'tblyoWmq4mmUG1y1T', jobs = 'tblZU6gaBh7FDaCeB';
const boss = 'recNvTOpeNI3W4m5d';
function validId(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value); }
async function api(env, table, suffix, options = {}) {
  if (env.QA_ENABLED !== 'true' || !env.AIRTABLE_API_KEY) throw Error('qa_unavailable');
  const response = await fetch(base + table + suffix, {...options, redirect:'manual', headers:{Authorization:'Bearer '+env.AIRTABLE_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('airtable_' + response.status);
  return response.json();
}
async function rows(env, table, field, id) {
  if (!validId(id)) throw Error('invalid_id');
  const query = new URLSearchParams({filterByFormula:"{"+field+"}='"+id+"'", maxRecords:'2'});
  return (await api(env,table,'?'+query)).records;
}
export async function permissions(env) {
  for (const [table,field] of [[bookings,'booking_ref'],[jobs,'session_id']]) await rows(env,table,field,'qa-read-probe');
  return {read:200};
}
async function unique(env, table, ref, fields) {
  const prior=await rows(env,table,'booking_ref',ref);
  if (prior.length>1) throw Error('multiple_rows');
  if (prior.length===1) return prior[0];
  const marker='public-booking-3256/v1/'+table+'/'+ref;
  const reserved=await env.QA_STORAGE.put(marker,'creating',{onlyIf:{etagDoesNotMatch:'*'}});
  if (!reserved) throw Error('creation_pending');
  const saved=await api(env,table,'',{method:'POST',body:JSON.stringify({fields})});
  if (!saved.id) throw Error('creation_pending');
  return saved;
}
export async function submit(env, client, input) {
  if (!validId(client)||!validId(input.request_id)||input.model_id!==boss||input.public_format!=='dining'||input.duration_minutes!==240||input.budget_thb!==6000||input.city!=='กรุงเทพฯ') throw Error('invalid_request');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['public',client,input.request_id])));
  const ref='mmdreq_'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const secret=env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES;
  if(!secret) throw Error('signing_unavailable');
  const details={public_format:'dining',duration_minutes:240,budget_thb:6000};
  const marker={schema:'member_booking_owner_v2',scope:'public',owner:await digest('my-mmd-booking-owner-v1:'+client+':'+client),fingerprint:await digest(JSON.stringify([client,boss,input.city,details])),model_id:boss,client_id:client,publicDetails:details,state:'submitted'};
  marker.signature=await signMarker(secret,ref,marker);
  const fields={'Request ID':ref,booking_ref:ref,'Request Status':'submitted',lane:'public','Selected Model ID':boss,'Selected Model Name':'Boss Y',line_or_member_id:client,resolver_payload_json:JSON.stringify({my_mmd_owner:marker,city:input.city})};
  const row=await unique(env,bookings,ref,fields);
  if (Object.entries(fields).some(([k,v])=>k!=='Request Status'&&row.fields[k]!==v)) throw Error('request_conflict');
  return {booking_ref:ref};
}
export async function create(env,client,ref) {
  const found=await rows(env,bookings,'booking_ref',ref);
  const b=found.length===1?found[0]:null;
  if (!b||b.fields.line_or_member_id!==client||b.fields.lane!=='public'||b.fields['Selected Model ID']!==boss) throw Error('request_unavailable');
  const {my_mmd_owner:m,city}=JSON.parse(b.fields.resolver_payload_json);
  if(!env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES || !await validMarker(env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES,ref,m) || m.client_id!==client || m.model_id!==boss || m.scope!=='public') throw Error('signature_invalid');
  const d={...m.publicDetails,city};
  if(d.public_format!=='dining'||d.city!=='กรุงเทพฯ'||d.duration_minutes!==240||d.budget_thb!==6000) throw Error('rate_unavailable');
  const session='qa_'+ref;
  const fields={session_id:session,'Booking Request':[b.id],booking_ref:ref,client_id:client,model_id:boss,public_format:'dining',city:d.city,duration_minutes:240,customer_rate_thb:6000,model_fee_thb:3500,model_session_state:'offered'};
  const job=await unique(env,jobs,ref,fields);
  if(Object.entries(fields).some(([k,v])=>k!=='model_session_state'&&JSON.stringify(job.fields[k])!==JSON.stringify(v))) throw Error('job_conflict');
  return {session_id:session};
}
export async function jobView(env,actor,identity,ref) {
  const matches=await rows(env,jobs,'booking_ref',ref);
  if(matches.length>1) throw Error('multiple_rows');
  const f=matches[0]?.fields;
  if(!f||f[actor==='model'?'model_id':'client_id']!==identity) return [];
  return [{session_id:f.session_id,booking_ref:f.booking_ref,status:f.model_session_state,public_format:f.public_format,duration_minutes:f.duration_minutes,city:f.city,...(actor==='model'?{model_fee_thb:f.model_fee_thb}:{customer_rate_thb:f.customer_rate_thb})}];
}

async function digest(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)); return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('')}

export async function confirm(env,model,ref) {
  const visible=await jobView(env,'model',model,ref);
  if(visible.length!==1) throw Error('job_unavailable');
  if(visible[0].status==='confirmed') return visible[0];
  if(visible[0].status!=='offered') throw Error('transition_unavailable');
  const [row]=await rows(env,jobs,'booking_ref',ref);
  if(row.fields.model_id!==model||row.fields.model_session_state!=='offered') throw Error('transition_unavailable');
  await api(env,jobs,'/'+row.id,{method:'PATCH',body:JSON.stringify({fields:{model_session_state:'confirmed'}})});
  return (await jobView(env,'model',model,ref))[0];
}
export async function jobsFor(env,actor,id) {
  if(!validId(id))throw Error('invalid_identity');
  const field=actor==='model'?'model_id':'client_id';
  const query=new URLSearchParams({filterByFormula:"{"+field+"}='"+id+"'",pageSize:'100'});
  const results=[];
  do {
    const page=await api(env,jobs,'?'+query);
    for(const {fields:f} of page.records){
      if(f[field]!==id)throw Error('identity_mismatch');
      let lane;
      if(actor==='model' && validId(f.booking_ref) && validId(f.client_id) &&
         typeof f.session_id==='string' && f.session_id==='qa_'+f.booking_ref &&
         Array.isArray(f['Booking Request']) && f['Booking Request'].length===1) {
        try {
          const matches=await rows(env,bookings,'booking_ref',f.booking_ref);
          const booking=matches.length===1?matches[0]:null;
          const fields=booking?.fields;
          const marker=JSON.parse(fields?.resolver_payload_json || '{}').my_mmd_owner;
          const secret=env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES;
          if(booking?.id===f['Booking Request'][0] && fields.booking_ref===f.booking_ref &&
             fields.lane==='public' && fields.line_or_member_id===f.client_id &&
             fields['Selected Model ID']===id && marker?.scope==='public' &&
             marker.model_id===id && marker.client_id===f.client_id && secret &&
             await validMarker(secret,f.booking_ref,marker)) lane='public_model';
        } catch { /* Missing or unreadable evidence leaves the lane unknown. */ }
      }
      results.push({session_id:f.session_id,booking_ref:f.booking_ref,status:f.model_session_state,public_format:f.public_format,city:f.city,duration_minutes:f.duration_minutes,...(actor==='model'?{model_fee_thb:f.model_fee_thb,...(lane?{model_work_lane:lane}:{})}:{customer_rate_thb:f.customer_rate_thb})});
    }
    if(!page.offset)break;
    query.set('offset',page.offset);
  }while(true);
  return results;
}
