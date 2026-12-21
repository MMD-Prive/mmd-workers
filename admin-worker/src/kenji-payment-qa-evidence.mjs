// Existing owner-only Kenji Admin endpoint; read-only private RPC to isolated QA.
// No new public route, arbitrary storage reads, payment writes or acceptance gate override.
const result=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store","referrer-policy":"no-referrer"}});
const outcomes=new Set(["pass","fail","blocked","observed"]);
const logins=new Set(["verified","session_verified","not_verified","unknown"]);
const accounts=new Set(["primary","secondary","verified","unknown"]);
const reasons=new Set(["page_response","redirect","http_error","authorization","login_verified","quote_ready","receipt_ready","stale_receipt","invalid_contract","not_linked","no_offer","member_read","renewal_ready","qa_job_due","qa_job_review","qa_job_confirmed","blackcard_unavailable","blackcard_pending","blackcard_active","companion_saved","unexpected_error"]);
const ids=new Set(["signup-entry","line-login","sigil-login","signup-quote","signup-start","renewal-entry","renewal-read","renewal-sample","status-entry","status-page","membership-read","renewal-offer","payment-entry","payment-center","job-deposit","job-final","blackcard-status","blackcard-choice","coupons","renewal-tracking"]);
function projectResult(v){
 if(v===null)return null;
 if(v?.schema!=="kenji-payment-qa-evidence-v1"||v.environment!=="isolated_qa"||!outcomes.has(v.outcome)||!reasons.has(v.reason)||!logins.has(v.login)||!accounts.has(v.account)
  ||typeof v.at!=="string"||!Number.isFinite(Date.parse(v.at))||!Array.isArray(v.refs)||v.refs.length>2||!v.refs.every(r=>typeof r==="string"&&/^QA#[a-f0-9]{16}$/.test(r))
  ||!(v.httpStatus===null||Number.isInteger(v.httpStatus)&&v.httpStatus>=100&&v.httpStatus<=599)
  ||!(v.workerVersion===null||typeof v.workerVersion==="string"&&/^[a-f0-9-]{36}$/.test(v.workerVersion)))throw Error("invalid evidence");
 const {at,workerVersion,outcome,reason,httpStatus,login,account,refs}=v;
 return {at,workerVersion,outcome,reason,httpStatus,login,account,refs};
}
export async function readKenjiPaymentQaEvidence(request,actor,env={},creditOnly=false){
 if(!actor?.id)return result({ok:false,error:"unauthorized"},401);
 if(String(actor.role||"").trim().toLowerCase()!=="owner")return result({ok:false,error:"owner_required"},403);
 if(request.method!=="GET")return result({ok:false,error:"method_not_allowed"},405);
 const u=new URL(request.url);
 if(u.search!=="?view=payment-evidence"||(request.headers.get("origin")&&request.headers.get("origin")!==u.origin))return result({ok:false,error:"invalid_query"},400);
 if(!env.KENJI_PAYMENT_QA_EVIDENCE?.read)return result({ok:false,error:"qa_evidence_binding_unavailable"},503);
 try{
  const data=await env.KENJI_PAYMENT_QA_EVIDENCE.read();
  if(data?.ok!==true||data.environment!=="isolated_qa"||data.source!=="server_observation"||data.paymentAuthority!==false||data.targetPages!==22||data.inventoryVerified!==false||!Array.isArray(data.rows)||data.rows.length!==ids.size||data.checkpointCount!==ids.size||new Set(data.rows.map(x=>x.id)).size!==ids.size)throw Error("invalid evidence envelope");
  if(creditOnly===true){
   const c=data.creditJob;
   if(!c?.amounts||c.job!=="QA-B"||c.account!=="primary"||c.login!=="session_verified")return result({ok:false,error:"qa_job_not_proven"},409);
   const {job,account,login,workerVersion,at}=c;
   const {total,deposit,final,paid,creditPaid,creditBonus,credit,left}=c.amounts;
   return result({creditJob:{job,account,login,workerVersion,at,amounts:{total,deposit,final,paid,creditPaid,creditBonus,credit,left}}});
  }
  const rows=data.rows.map(row=>{
   if(!ids.has(row.id)||typeof row.label!=="string"||!row.label.trim()||row.label.length>100)throw Error("invalid checkpoint");
   return {id:row.id,label:row.label,result:projectResult(row.result)};
  });
  const recentSignup=Array.isArray(data.recentSignup)?data.recentSignup.slice(0,4).map(v=>{if(!v)throw Error("invalid recent evidence");return projectResult(v);}):[];
  return result({ok:true,environment:"isolated_qa",targetPages:22,inventoryVerified:false,checkpointCount:rows.length,rows,recentSignup,paymentAuthority:false,source:"server_observation"});
 }catch{return result({ok:false,error:"qa_evidence_read_unavailable"},503);}
}
