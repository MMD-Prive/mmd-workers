import {trialOwner,trialLedger} from './qa-job-ledger.mjs';
import {stageAccess} from './staging-access.mjs';
import {sessionBoundary} from './qa-session-boundary.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {ownedJobAsset,attachOwnedJobLink} from './my-mmd-owned-job-center.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const routes=['receipt-owner','owned-job-receipts','payment-center-read'].map(x=>'/api/member/app/'+x);
const boundary=sessionBoundary(verifiedHomeAccount);
const send=(status,data={ok:false})=>Response.json(data,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
async function read(req,env,snapshot,i){
 const account=await snapshot();
 if(!account)return send(401);
 const {source,subject}=account;
 const owner=trialOwner(env,subject);
 if(!owner||owner.fixture!==source.fixtureId)return send(403);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['qa3941-v1',source.browserHash,source.epochRef,source.accountKey,owner.fixture])));
 const binding=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 const supplied=req.headers.get('x-mmd-owner-binding');
 if((i!==0||supplied!==null)&&supplied!==binding)return send(401);
 const access=await stageAccess(req,env,true);
 if(access.status!==200||!access.qaDirectoryRecord||access.subject!==subject||access.accountKey!==source.accountKey||
   (owner.id==='QA-C'?access.standard!==true:owner.id!=='QA-A'||access.standard===true||access.privateMember!==true))return send(403);
 let data={ok:true,binding};
 if(i!==0){
   const {data:{table,payments}}=await trialLedger(env,subject,AbortSignal.timeout(5000));
   if(table.member!==access.qaDirectoryRecord||table.sid!==owner.prefix+'-session'||!payments.length||
    payments.some(p=>p.job!==owner.id||p.client!==owner.client||p.key!==table.sid||!Number.isSafeInteger(p.amount)||p.amount<=0||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.date)))return send(403);
   const records=payments.map(p=>{
    const confirmed=p.status==='paid'&&p.verification==='verified'&&p.intent==='confirmed';
    if(!confirmed&&!(p.status==='pending'&&p.verification==='pending_review'&&p.intent==='pending_review'))throw Error('status');
    return {title:p.stage==='deposit'?'มัดจำงานจอง':'ยอดส่วนที่เหลือ',amount_thb:p.amount,official_status:confirmed?'confirmed':'pending_review'};
   });
   const paid=records.filter(r=>r.official_status==='confirmed').reduce((n,r)=>n+r.amount_thb,0);
   if(paid>table.deposit||table.deposit>table.total)return send(503);
   data=i===1?{ok:true,items:[{date:payments[0].date,total:table.total*100,deposit:table.deposit*100,paid:paid*100,received:paid*100,credit:0,left:(table.total-paid)*100,receiptOnly:true}]}:{ok:true,schema:'mmd_member_payments_v1',records};
 }
 return await boundary.isCurrent(env,source,subject)?send(200,data):send(401);
}
export function wrapPayments(worker){
 return {...worker,async fetch(req,env,ctx){
 const u=new URL(req.url),path=u.pathname,i=routes.indexOf(path);
 const enabled=u.origin===origin&&env.QA_ENABLED==='true'&&env.MY_MMD_QA_MEMBER_SESSION==='true'&&env.MY_MMD_VFINAL_STAGING_RELEASE===release;
 if(i>=0){
  if(!enabled||u.search)return send(404);
  if(req.method!=='GET')return send(405);
  if((req.headers.has('origin')&&req.headers.get('origin')!==origin)||!['same-origin','none'].includes(req.headers.get('sec-fetch-site')||'none'))return send(403);
  return boundary.guard(req,env,snapshot=>read(req,env,snapshot,i));
 }
 if(enabled&&path.startsWith('/my-mmd/_owned-job-')){
  return ownedJobAsset(req,{MY_MMD_VFINAL_PREVIEW_RELEASE:release},true)||send(404);
 }
 const out=await worker.fetch(req,env,ctx);
 if(!enabled||req.method!=='GET'||!out.ok||!path.startsWith('/my-mmd/_vfinal/'+release+'/')||!out.headers.get('content-type')?.includes('text/html'))return out;
 const html=await out.text(),h=new Headers(out.headers);
 for(const n of ['content-length','content-encoding','etag','last-modified','content-md5'])h.delete(n);
 h.set('cache-control','private, no-store');
 return new Response(html.includes('src="_qa-points-next-runtime.js"')?attachOwnedJobLink(html):html,{status:out.status,headers:h});
 }};
}