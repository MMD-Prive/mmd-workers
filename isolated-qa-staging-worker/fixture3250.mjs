import {keys,readable} from './booking-keys.mjs';
import {signMarker} from './marker3250.mjs';
const path='/qa/3250/fixture', client='recPublicClient0001', member='MMD-STAGING-CURRENT-01';
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
export async function bookingFixture(req,env){
 const secret=keys(env)?.service;
 if(new URL(req.url).origin!=='https://booking-3250.invalid'||!secret||req.headers.get('x-qa-service')!==secret||env.QA_ENABLED!=='true')return new Response(null,{status:403});
 const key='public-booking-pr3250/v1/white-dining', bucket=env.QA_STORAGE;
 if(req.method==='POST'){
 const unavailable = stage => Response.json(
   { ok:false, error:'booking_fixture_unavailable', stage },
   { status:503, headers:{'cache-control':'no-store'} }
 );
 let row, ref;
 try {
 ref='mmdreq_'+await hash('pr3250-agent-white-v1:'+client);
 const details={public_format:'dining',duration_minutes:90,budget_thb:10000};
 const m={schema:'member_booking_owner_v2',owner:await hash('my-mmd-booking-owner-v1:'+client+':'+member),scope:'public',fingerprint:await hash(JSON.stringify({model:'White',...details})),state:'submitted',publicDetails:details,client_id:client};
 m.signature=await signMarker(keys(env).signing,ref,m);
 row={fields:{booking_ref:ref,lane:'public',line_or_member_id:member,'Selected Model Name':'White',resolver_payload_json:JSON.stringify({my_mmd_owner:m})}};
 } catch {
   return unavailable('fixture_seed_build');
 }
 try {
   const written=await bucket.put(key,JSON.stringify(row),{onlyIf:{etagDoesNotMatch:'*'}});
   return Response.json({ref,created:!!written});
 } catch {
   return unavailable('fixture_seed_r2_write');
 }
 }
 if(req.method!=='GET')return new Response(null,{status:405});
 const o=await bucket.get(key);return Response.json({records:o?[await o.json()]:[]});
}
