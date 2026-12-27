// Harness for the isolated QA observer. The overlay reuses these helpers from the pinned module.
const PREFIX="qa-evidence/payment-2027/v1/";
const enabled=env=>env.QA_PAYMENT_EVIDENCE_ENABLED==="true"&&env.QA_ENABLED==="true"&&env.QA_LIFF_ID==="2012247942-w3oDpgpB"&&env.QA_LINE_CHANNEL_ID==="2012247942"&&!!env.QA_STORAGE;
const safeVersion=env=>/^[0-9a-f-]{36}$/.test(env.QA_PAYMENT_EVIDENCE_VERSION?.id||"")?env.QA_PAYMENT_EVIDENCE_VERSION.id:null;

// Sanitized QA observation from the owner's rendered history. No customer identifiers or receipts.
const creditKey=env=>PREFIX+"job-credit/"+safeVersion(env)+".json";
function projectCredit(v){
 if(!v||v.total!==2500000||v.deposit!==500000||v.final!==650000||
    v.paid!==v.deposit+v.final||v.creditPaid!==1000000||v.creditBonus!==350000||
    v.credit!==v.creditPaid+v.creditBonus||v.left!==0||v.total!==v.paid+v.credit)return null;
 const {total,deposit,final,paid,creditPaid,creditBonus,credit,left}=v;
 return {total,deposit,final,paid,creditPaid,creditBonus,credit,left};
}
export async function observeCreditB(env,subject,items){
 if(!enabled(env)||!safeVersion(env)||!subject||subject!==env.QA_LINE_SUBJECT||
    env.QA_JOB_REVIEW_ENABLED!=="true"||env.QA_JOB_FIXTURE_LEDGER_V1?.version!=="modeling-v1")return false;
 try{
  const matches=items.filter(i=>i?.review?.id==="QA-B");
  const b=matches[0],h=b?.history;
  const ok=matches.length===1&&b.review.hasProof===false&&b.review.due===0&&
    h?.length===2&&b.received===b.deposit&&h.find(x=>x.stage==="deposit")?.amount===b.deposit;
  const amounts=ok?projectCredit({...b,final:h.find(x=>x.stage==="final")?.amount}):null;
  const record={schema:"qa-credit-b-v1",environment:"isolated_qa",job:"QA-B",account:"primary",
    login:"session_verified",workerVersion:safeVersion(env),at:new Date().toISOString(),amounts};
  // Only replace the per-version QA observation. Never update the job, payments or credit ledger.
  return !!await env.QA_STORAGE.put(creditKey(env),JSON.stringify(record),{httpMetadata:{contentType:"application/json"}});
 }catch{return false;}
}
async function readCreditB(env){
 if(!safeVersion(env)||env.QA_JOB_REVIEW_ENABLED!=="true")return null;
 try{
  const obj=await env.QA_STORAGE.get(creditKey(env));
  if(!obj||obj.size>1024)return null;
  const v=await obj.json(),amounts=projectCredit(v?.amounts);
  if(!amounts||v.schema!=="qa-credit-b-v1"||v.environment!=="isolated_qa"||v.job!=="QA-B"||
     v.account!=="primary"||v.login!=="session_verified"||v.workerVersion!==safeVersion(env)||
     typeof v.at!=="string"||new Date(v.at).toISOString()!==v.at)return null;
  const {job,account,login,workerVersion,at}=v;
  return {job,account,login,workerVersion,at,amounts};
 }catch{return null;}
}

export {readCreditB};
