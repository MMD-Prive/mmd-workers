// Server-side observation only. This is not a payment, entitlement or release authority.
const ORIGIN="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const PREFIX="qa-evidence/payment-2027/v1/";
export const TARGET_PAGES=22;
// Confirmed deployed checkpoints, NOT a claim that these are the approved 22 design pages.
// The original 22-page design manifest must be reconciled before claiming page coverage.
export const CHECKS=Object.freeze([
 ["signup-entry","เปิดหน้าสมัคร"],["line-login","ยืนยัน LINE QA"],["sigil-login","ยืนยันเซสชัน SĪGIL"],
 ["signup-quote","อ่านแพ็กเกจสมัคร"],["signup-start","ออกหรือเปิดรายการสมัคร QA"],
 ["renewal-entry","เปิดหน้าต่ออายุ"],["renewal-read","ตรวจสิทธิ์และยอดต่ออายุ"],["renewal-sample","ตัวอย่างต่ออายุ"],
 ["status-entry","เปิดสถานะสมาชิก"],["status-page","สถานะและ Payment Review"],["membership-read","อ่านสถานะสมาชิก"],
 ["renewal-offer","อ่านข้อเสนอต่ออายุ"],["payment-entry","เปิด Payment Center ผ่าน LIFF"],["payment-center","ประวัติและรายการงาน"],
 ["job-deposit","มัดจำ QA-C"],["job-final","ยอดคงเหลือ QA-A"],["blackcard-status","Black Card · อ่านสิทธิ์ QA"],
 ["blackcard-choice","บันทึก Companion"],["coupons","CARE BACK / คูปอง"],["renewal-tracking","ติดตามผลต่ออายุ"]
].map(([id,label])=>Object.freeze({id,label})));
const ids=new Set(CHECKS.map(x=>x.id));
const outcomes=new Set(["pass","fail","blocked","observed"]);
const reasons=new Set(["page_response","redirect","http_error","authorization","login_verified","quote_ready","receipt_ready","stale_receipt","invalid_contract","not_linked","no_offer","member_read","renewal_ready","qa_job_due","qa_job_review","qa_job_confirmed","blackcard_unavailable","blackcard_pending","blackcard_active","companion_saved","unexpected_error"]);
const accounts=new Set(["primary","secondary","verified","unknown"]);
const logins=new Set(["verified","session_verified","not_verified","unknown"]);
const enabled=env=>env.QA_PAYMENT_EVIDENCE_ENABLED==="true"&&env.QA_ENABLED==="true"&&env.QA_LIFF_ID==="2012247942-w3oDpgpB"&&env.QA_LINE_CHANNEL_ID==="2012247942"&&!!env.QA_STORAGE;
const decodeIntents=url=>{
 const raw=url.searchParams.get("liff.state")||url.searchParams.get("liff_state")||"";
 const nested=new URLSearchParams(raw.includes("?")?raw.slice(raw.indexOf("?")+1):raw);
 const all=[...url.searchParams.getAll("intent"),...nested.getAll("intent")];
 return all.length&&new Set(all).size===1?all[0]:"";
};
export function paymentEvidenceCheck(request){
 const u=new URL(request.url), p=u.pathname.replace(/\/+$/,"")||"/", m=request.method;
 if(u.origin!==ORIGIN||!["GET","POST"].includes(m))return null;
 if(m==="GET"&&p==="/member/liff"){const intent=decodeIntents(u), allowed={signup:"signup-entry",renew:"renewal-entry",status:"status-entry",continue_payment:"payment-entry"};return Object.hasOwn(allowed,intent)?allowed[intent]:null;}
 const routes={
  "POST /member/api/liff/start":"line-login","POST /qa/session":"line-login","POST /qa/sigil-member/session":"sigil-login",
  "POST /qa/kenji-membership/signup/quote":"signup-quote","POST /qa/kenji-membership/signup/start":"signup-start",
  "POST /qa/renewal/current":"renewal-read","GET /qa/renewal/sample":"renewal-sample",
  "GET /liff-payment/index.html":"status-page","GET /qa/sigil-member/membership":"membership-read",
  "GET /qa/sigil-member/renewal-offer":"renewal-offer","GET /qa/kenji-cta/resume/member/payments":"payment-center",
  "GET /qa/kenji-cta/resume/member/payments/job-trial/QA-C":"job-deposit","POST /qa/kenji-cta/resume/member/payments/job-trial/QA-C":"job-deposit",
  "GET /qa/kenji-cta/resume/member/payments/job-trial/QA-A":"job-final","POST /qa/kenji-cta/resume/member/payments/job-trial/QA-A":"job-final",
  "GET /qa/kenji-cta/blackcard":"blackcard-status","POST /qa/kenji-cta/blackcard":"blackcard-choice",
  "GET /api/member/app/coupons":"coupons","GET /my-mmd/renewal-tracking":"renewal-tracking"
 };
 return routes[m+" "+p]??null;
}
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
// Never persist raw references, signed links, tokens, cookies, member IDs or request bodies.
async function maskRef(ref){
 if(typeof ref!=="string"||!/^QA-[A-Za-z0-9-]{1,90}$/.test(ref))return null;
 return "QA#"+(await sha("payment-evidence/v1:"+ref)).slice(0,16);
}
const reverseTime=n=>String(9999999999999-n).padStart(13,"0");
const safeVersion=env=>/^[0-9a-f-]{36}$/.test(env.QA_PAYMENT_EVIDENCE_VERSION?.id||"")?env.QA_PAYMENT_EVIDENCE_VERSION.id:null;
export async function recordPaymentEvidence(env,event,clock=Date.now){
 if(!enabled(env)||!ids.has(event.check)||!outcomes.has(event.outcome)||!reasons.has(event.reason))return false;
 try{
  const now=clock(), at=new Date(now).toISOString();
  const refs=[...new Set((await Promise.all((Array.isArray(event.refs)?event.refs.slice(0,2):[]).map(maskRef))).filter(Boolean))];
  const safe={schema:"kenji-payment-qa-evidence-v1",environment:"isolated_qa",at,workerVersion:safeVersion(env),check:event.check,
   outcome:event.outcome,reason:event.reason,httpStatus:Number.isInteger(event.httpStatus)&&event.httpStatus>=100&&event.httpStatus<=599?event.httpStatus:null,
   login:logins.has(event.login)?event.login:"unknown",account:accounts.has(event.account)?event.account:"unknown",refs};
  // Bounded anonymous/observed chatter. Verified transaction reads keep separate events for retries.
  const coarse=safe.account==="unknown";
  const stamp=coarse?Math.floor(now/60000)*60000:now;
  const suffix=coarse?await sha([safe.check,safe.outcome,safe.reason,safe.httpStatus,safe.account,safe.login,...refs].join("|")):crypto.randomUUID();
  const key=PREFIX+safe.check+"/"+reverseTime(stamp)+"-"+suffix+".json";
  const saved=await env.QA_STORAGE.put(key,JSON.stringify(safe),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
  return !!saved;
 }catch{return false;}
}
function validStored(v,check){
 return v?.schema==="kenji-payment-qa-evidence-v1"&&v.environment==="isolated_qa"&&v.check===check&&ids.has(check)&&outcomes.has(v.outcome)&&reasons.has(v.reason)
  &&typeof v.at==="string"&&Number.isFinite(Date.parse(v.at))&&logins.has(v.login)&&accounts.has(v.account)&&Array.isArray(v.refs)&&v.refs.length<=2&&v.refs.every(r=>/^QA#[0-9a-f]{16}$/.test(r))
  &&(v.httpStatus===null||Number.isInteger(v.httpStatus)&&v.httpStatus>=100&&v.httpStatus<=599)
  &&(v.workerVersion===null||typeof v.workerVersion==="string"&&/^[0-9a-f-]{36}$/.test(v.workerVersion));
}
// Job trials are monotonic within a verified receipt chain. UUIDs identify
// observations but never establish which one is newer within a millisecond.
function jobStage(row, id, version) {
 const a = id === "job-final";
 if (!version || row.workerVersion !== version || row.account !== (a ? "secondary" : "primary") ||
     row.login !== "session_verified" || row.httpStatus !== 200 ||
     row.refs[0] !== (a ? "QA#933528cbffed49dd" : "QA#f81da2fd78d3c46b")) return -1;
 if (row.reason === "qa_job_confirmed" && row.outcome === "pass") {
   if (row.refs.length === 1) return 2;
   return !a && row.refs.length === 2 && row.refs[1] === "QA#d9fa13ad696915b2" ? 3 : -1;
 }
 if (row.refs.length !== 1 || row.outcome !== "observed") return -1;
 return row.reason === "qa_job_review" ? 1 : row.reason === "qa_job_due" ? 0 : -1;
}

async function latestObservation(env, id) {
 const prefix = PREFIX + id + "/";
 const job = id === "job-final" || id === "job-deposit";
 // One extra key tells us if the newest group exceeds the read budget.
 const maxTies = 8;
 const list = await env.QA_STORAGE.list({prefix,limit:job ? maxTies + 1 : 1});
 const objects = list.objects || [];
 if (!objects.length) return null;
 const read = async obj => {
   if (!obj.key.startsWith(prefix) || obj.size > 4096) throw Error("invalid evidence");
   const data = await (await env.QA_STORAGE.get(obj.key))?.json();
   if (!validStored(data,id)) throw Error("invalid evidence");
   return data;
 };
 if (!job) return read(objects[0]);
 const stamp = objects[0].key.slice(prefix.length, prefix.length + 13);
 if (!/^\d{13}$/.test(stamp)) return null;
 const tied = objects.filter(o => o.key.startsWith(prefix + stamp + "-"));
 if (!tied.length || tied.length > maxTies || (list.truncated && tied.length === objects.length)) return null;
 const rows = await Promise.all(tied.map(read));
 if (rows.some(row => reverseTime(Date.parse(row.at)) !== stamp)) return null;
 if (rows.length === 1) return rows[0];
 let best = null, highest = -1;
 for (const row of rows) {
   const stage = jobStage(row, id, safeVersion(env));
   if (stage < 0) return null;
   if (stage > highest) { highest = stage; best = row; }
 }
 return best;
}

// RPC is read-only and has no caller-selected path or storage prefix.
export async function readPaymentEvidence(env){
 if(!enabled(env))return {ok:false,error:"qa_evidence_unavailable"};
 try{
  const rows=await Promise.all(CHECKS.map(async check=>{
   const data=await latestObservation(env,check.id);
   if(!data)return {...check,result:null};
   // Explicit projection, even if storage contains unexpected fields.
   const {schema,environment,at,workerVersion,outcome,reason,httpStatus,login,account,refs}=data;
   return {...check,result:{schema,environment,at,workerVersion,outcome,reason,httpStatus,login,account,refs}};
  }));
  const recentList=await env.QA_STORAGE.list({prefix:PREFIX+"signup-start/",limit:4});
  const recentSignup=await Promise.all((recentList.objects||[]).slice(0,4).map(async obj=>{
   if(!obj.key.startsWith(PREFIX+"signup-start/")||obj.size>4096)throw Error("invalid evidence");
   const data=await (await env.QA_STORAGE.get(obj.key))?.json();
   if(!validStored(data,"signup-start"))throw Error("invalid evidence");
   const {schema,environment,at,workerVersion,outcome,reason,httpStatus,login,account,refs}=data;
   return {schema,environment,at,workerVersion,outcome,reason,httpStatus,login,account,refs};
  }));
  return {ok:true,environment:"isolated_qa",targetPages:TARGET_PAGES,inventoryVerified:false,checkpointCount:CHECKS.length,rows,recentSignup,source:"server_observation",paymentAuthority:false};
 }catch{return {ok:false,error:"qa_evidence_read_unavailable"};}
}
async function limitedJson(response){
 if(!response.headers.get("content-type")?.includes("application/json")||!response.body)return null;
 const reader=response.body.getReader(), decoder=new TextDecoder();
 let bytes=0, text="";
 try{
  while(true){const {done,value}=await reader.read();if(done)break;
   bytes+=value.byteLength;if(bytes>16384){await reader.cancel();return null;}
   text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
 }catch{return null;}
 finally{reader.releaseLock();}
}
function resultFor(check,status,data,account,hasSigilCookie){
 const good=status>=200&&status<300;
 const e={check,httpStatus:status,outcome:good?"observed":status>=300&&status<400?"observed":[401,403,409,422].includes(status)?"blocked":"fail",
  reason:good?"page_response":status>=300&&status<400?"redirect":[401,403].includes(status)?"authorization":"http_error",
  account,login:account==="unknown"?"unknown":"session_verified",refs:[]};
 if(!good){if(status===401||status===403)e.login="not_verified";return e;}
 if(check==="line-login"){return {...e,outcome:account==="unknown"?"blocked":"pass",reason:account==="unknown"?"invalid_contract":"login_verified",login:account==="unknown"?"unknown":"verified"};}
 if(check==="sigil-login"){return {...e,outcome:status===204&&hasSigilCookie?"pass":"blocked",reason:status===204&&hasSigilCookie?"login_verified":"invalid_contract",login:status===204&&hasSigilCookie?"verified":"unknown",account:status===204&&hasSigilCookie?"verified":"unknown"};}
 if(check==="signup-quote"||check==="signup-start"){
  const common=data?.ok===true&&data.simulation===true&&data.production_write===false;
  const plans=check==="signup-quote"?data?.plans:[data?.receipt];
  const valid=common&&Array.isArray(plans)&&plans.length===(check==="signup-quote"?2:1)&&plans.every(p=>p&&["standard","premium"].includes(p.package_code)&&p.amount_thb===(p.package_code==="standard"?1199:2999)&&Number.isSafeInteger(p.total_years)&&p.total_years>0&&Number.isSafeInteger(p.bonus_days)&&p.bonus_days>=0)&&new Set(plans.map(p=>p.package_code)).size===plans.length;
  if(!valid||(check==="signup-start"&&!/^QA-[a-f0-9-]{36}$/.test(plans[0].ref||"")))return {...e,outcome:"fail",reason:"invalid_contract"};
  return {...e,login:"verified",outcome:plans.some(p=>p.review_required===true)?"blocked":"pass",reason:plans.some(p=>p.review_required===true)?"stale_receipt":check==="signup-start"?"receipt_ready":"quote_ready",refs:plans.map(p=>p.ref)};
 }
 if(check==="renewal-read"){
  if(data?.ok===true&&data.state==="not_linked")return {...e,login:"verified",outcome:"blocked",reason:"not_linked"};
  if(data?.ok===true&&data.simulation===true&&["Standard","Premium"].includes(data.tier)&&/^\d{4}-\d{2}-\d{2}$/.test(data.expiresAt||"")){
   return {...e,login:"verified",outcome:Number.isSafeInteger(data.example)&&data.example>0?"pass":"blocked",reason:Number.isSafeInteger(data.example)&&data.example>0?"renewal_ready":"no_offer"};
  }
  return {...e,outcome:"fail",reason:"invalid_contract"};
 }
 if(check==="membership-read"&&["none","active","grace","expired"].includes(data?.state))return {...e,login:"session_verified",outcome:"pass",reason:"member_read"};
 if(check==="renewal-offer"){
  if(data?.available===false)return {...e,outcome:"blocked",reason:"no_offer"};
  if(data?.available===true&&["Standard","Premium"].includes(data.package)&&Number.isSafeInteger(data.amount)&&data.amount>0&&Number.isFinite(Date.parse(data.expiresAt)))return {...e,login:"session_verified",outcome:"pass",reason:"renewal_ready"};
  return {...e,outcome:"fail",reason:"invalid_contract"};
 }
 return e;
}
async function accountFor(request,response,env,verifiedHomeAccount,check){
 try{
  let probe=request;
  if(check==="line-login"&&response.ok){
   const values=response.headers.getSetCookie?.()??(response.headers.get("set-cookie")?[response.headers.get("set-cookie")]:[]);
   const cookie=values.map(x=>x.match(/^(__Host-mmd-qa=[a-f0-9-]{36})(?:;|$)/)?.[1]).filter(Boolean);
   if(cookie.length!==1)return "unknown";
   probe=new Request(ORIGIN+"/qa/member",{headers:{Cookie:cookie[0]}});
  }
  const a=await verifiedHomeAccount(probe,env);
  if(!a?.subject||!a.accountKey)return "unknown";
  return a.subject===env.QA_LINE_SUBJECT?"primary":"secondary";
 }catch{return "unknown";}
}
const jsonChecks=new Set(["signup-quote","signup-start","renewal-read","membership-read","renewal-offer"]);
const typedChecks=new Set(["job-deposit","job-final","blackcard-status","blackcard-choice"]);
export function withPaymentEvidence(entry,verifiedHomeAccount,{clock=Date.now}={}){
 return {...entry,async fetch(request,env,ctx){
  const check=enabled(env)?paymentEvidenceCheck(request):null;
  let response;
  try{response=await entry.fetch(request,env,ctx);}catch(err){
   if(check&&ctx?.waitUntil)ctx.waitUntil(recordPaymentEvidence(env,{check,outcome:"fail",reason:"unexpected_error",httpStatus:500},clock));
   throw err;
  }
  if(!check||!ctx?.waitUntil)return response;
  // Successful typed job/Black Card reads are recorded at their actual server-side owner.
  if(typedChecks.has(check)&&response.ok)return response;
  const clone=jsonChecks.has(check)&&response.ok?response.clone():null;
  const task=(async()=>{
   const account=await accountFor(request,response,env,verifiedHomeAccount,check);
   const data=clone?await limitedJson(clone):null;
   const hasSigilCookie=/(?:^|;\s*)__Host-sigil_qa_liff=/.test(response.headers.get("set-cookie")||"");
   await recordPaymentEvidence(env,resultFor(check,response.status,data,account,hasSigilCookie),clock);
  })().catch(()=>{});
  ctx.waitUntil(task);
  return response;
 }};
}
// Called only after the existing job trial owner has verified account, job and record.
// Proof/confirmation here is explicitly a simulation, never a real transfer.
export async function recordJobTrialEvidence(env,trial,clock=Date.now){
 const id=trial?.slip?.job;
 if(!["QA-A","QA-C"].includes(id)||trial.slip.simulationOnly!==true)return false;
 const expected=id==="QA-A"?"QA-A-final":"QA-C-deposit";
 if(trial.slip.ref!==expected)return false;
 const state=trial.row?.state;
 const reason=state==="confirmed"?"qa_job_confirmed":state==="review"?"qa_job_review":"qa_job_due";
 return recordPaymentEvidence(env,{check:id==="QA-A"?"job-final":"job-deposit",outcome:state==="confirmed"?"pass":"observed",reason,httpStatus:200,login:"session_verified",account:"primary",refs:[expected]},clock);
}
// Called after the existing account-bound Black Card service read or choice.
// An active record means that the QA status was readable, not that payment was made.
export async function recordBlackCardEvidence(env,state,choice=false,clock=Date.now){
 if(!state||typeof state.active!=="boolean")return false;
 const ready=state.active===true;
 return recordPaymentEvidence(env,{check:choice?"blackcard-choice":"blackcard-status",outcome:ready?"pass":"blocked",reason:choice?"companion_saved":ready?"blackcard_active":state.ref?"blackcard_pending":"blackcard_unavailable",httpStatus:200,login:"session_verified",account:"verified",refs:[state.ref]},clock);
}
