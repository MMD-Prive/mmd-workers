// QA-only simulations, never an authority for real money or customer access.
import {resolveMemberEntitlements} from '../../../auth-worker/src/member-entitlement-resolver.js';
const approved=[
 ['mmd_member','49eee6c7968636d7af3025a281ee9d3012d22b32d6ae3697b07cb7f202f8c099','80a4b8a4c64a917c786c2c4e7a9fd6859118ec5508e91d07ebd229dc40547ae3'],
 ['mmd_member','a160dc97dd6e9092e40b6c5ce3e3e3834424a0d2e08c12e2839c7ddcbfffaa1f','af725594bc064c8d143e6e2431eed9c5773571c7069a9de63b96d60680f68c45'],
 ['standard','7db8897f28e10f7d73db0106efd13e4ca0e5f68117574ef68a881aa8dd1e3e4f','07d041774904d191ae5e814cde0a462f9cc5660df77746deb9461426cba5f68a'],
 ['standard','093632e88c63a67e3c10c5d21c7a57a89a3452b0dd37371a2975e8b04cb5b84b','4dee2cb25ad465b3deb0cf53cd1a17f22424cfd4b9cc9298f1af23509aa21c7e'],
 ['premium','332dc237b32425316d33cc2beaf2fb89d08e6d17e02a7570db257da3954e7773','67700d5a8fe876727c58a98d67000e239db00f9d4ba40497a11a5d76ac5e57cb'],
 ['premium','f0f4d12a446544b057228394963a0a9933bb41188c468b5e2baea038f379c8d2','43415e23c61aa35bfeb84fbf77a2b7eff6acf4029b9eefedce378609b89f2b90']
];
const hex=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
export async function qaGrant(account,plan,proofKey,confirm=false){
 if(plan.review_required||!plan.ref||!plan.proof_pending)return null;
 const {ref,package_code:tier,amount_thb:amount,total_years:years,bonus_days:bonus}=plan;
 // Elite is display-only. Only a previously confirmed, owner-bound QA term
 // and its exact proof can be read. Never add a receipt to the approval list.
 const elite=tier==='elite';
 if(elite&&(confirm||!account.accountKey||plan.review_required!==false||plan.proof_pending!==true||
    !/^QA-[a-f0-9-]{36}$/.test(ref)||proofKey!=='kenji-membership/proof/v1/'+account.accountKey+'/elite/'+ref))return null;
 const hash=await hex(new TextEncoder().encode(ref));
 const match=approved.find(([t,h])=>t===tier&&h===hash);
 if(!elite&&!match)return null;
 const [cost,y,b,capability]={elite:[4990,2,0,'public_member'],mmd_member:[690,1,0,'public_member'],standard:[1199,1,180,'private_standard'],premium:[2999,2,0,'private_premium']}[tier];
 if(cost!==amount||y!==years||b!==bonus)return null;
 const store=account.storage,key='kenji-membership/confirmed/v1/'+account.accountKey+'/'+ref+'.json';
 const read=async()=>await (await store.get(key))?.json();
 let row=await read(),created=false;
 let proofHash=match?.[2];
 if(elite){
   if(!row)return null;
   const file=await store.get(proofKey);
   if(!file||!Number.isSafeInteger(file.size)||file.size<16||file.size>1048576)throw Error('QA proof mismatch');
   const bytes=await file.arrayBuffer();
   if(bytes.byteLength!==file.size)throw Error('QA proof mismatch');
   proofHash=await hex(bytes);
 }
 function terms(start){
   const end=new Date(start);
   end.setUTCFullYear(end.getUTCFullYear()+years);
   end.setUTCDate(end.getUTCDate()+bonus);
   return {environment:'isolated-qa',synthetic:true,member_id:account.accountKey,payment_ref:ref,source_ref:ref,
     amount_thb:amount,package_code:tier,proof_sha256:proofHash,verified:true,entitlement_id:'TERM-'+ref,
     capability,status:'active',start_at:start,expire_at:end.toISOString()};
 }
 if(confirm){
   const file=await store.get(proofKey);
   if(!file||file.size>1048576||await hex(await file.arrayBuffer())!==match[2])throw Error('QA proof mismatch');
   if(!row){
     try{created=!!await store.put(key,JSON.stringify(terms(new Date().toISOString())),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}})}catch{}
     row=await read();if(!row)throw Error('QA confirmation unavailable');
   }
 }
 if(!row)return {count:0};
 if(!row.start_at||Object.entries(terms(row.start_at)).some(([k,v])=>row[k]!==v))throw Error('QA term mismatch');
 const resolved=resolveMemberEntitlements([{fields:row}]);
 if(!resolved.capability_state.active.includes(capability))throw Error('Inactive QA term');
 return {count:1,created,id:row.entitlement_id,start:row.start_at,end:row.expire_at,capability};
}
