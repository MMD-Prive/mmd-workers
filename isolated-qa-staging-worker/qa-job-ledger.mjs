import {subjectDigest,qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {BALANCE_FIELDS as F} from '../payments-worker/verified-session-balance.js';

const client='recQAModeling0001';
const base='app'+'Q'.repeat(14),sessions='tbl'+'S'.repeat(14),payments='tbl'+'P'.repeat(14);
function ensure(ok){if(!ok)throw Error('qa_document_mismatch')}

// Versioned QA snapshots. Match one immutable, owned Create Job before selecting any rows.
// No QA endpoint for changing the snapshot, confirming a payment or spending credits.
export async function fixtureForJob(env,job){
  const owner=env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT;
  ensure(owner && qaCustomerLinks(env).find(([s])=>s===env.QA_LINE_SUBJECT)?.[1]===owner);
  const sid=job.session_id;
  const key=await subjectDigest('modeling-job-qa-v1:'+owner+':'+sid);
  const data=env.QA_JOB_FIXTURE_LEDGER_V1;
  ensure(data?.version==='modeling-v1' && data.sessions.length===2 && data.credits.length===2);
  const select=rows=>rows.filter(row=>row.key===key);
  const docs=select(data.sessions),credits=select(data.credits),receipts=select(data.payments);
  ensure(docs.length===1 && credits.length===1 && receipts.length>0);
  const [doc]=docs,[credit]=credits;
  ensure(/^QA-[AB]$/.test(doc.id) && data.sessions.filter(d=>d.id===doc.id).length===1);
  ensure(doc.client===client && credit.client===client && credit.job===doc.id);
  ensure(receipts.length===doc.receiptCount && receipts.every(p=>p.client===client && p.job===doc.id &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.date) && new Date(p.date).toISOString().slice(0,10)===p.date &&
    data.payments.filter(x=>x.ref===p.ref).length===1 && data.payments.filter(x=>x.transaction===p.transaction).length===1));
  const session={id:doc.id,fields:{[F.sessionId]:sid,[F.total]:doc.total,[F.sessionStatus]:doc.state,
    fld6P6if0vDZCeV0C:[doc.client],fldHw5HdDDdkHXMhG:doc.id,fldojgjSQLaO0uQLX:doc.depositRef,
    fldpnqoIsUMfN7y3c:doc.date,fldEcDkF7CH9VixWM:'[SIGIL Pricing v1] '+JSON.stringify(doc.terms)}};
  const records=receipts.map(p=>({id:p.ref,fields:{[F.paymentSession]:sid,[F.amount]:p.amount,
    [F.ref]:p.ref,[F.stage]:p.stage,[F.verification]:p.verification,[F.status]:p.status,
    [F.transaction]:p.transaction,[F.provider]:'qa',fldcrLuJijj7xr0y8:[p.client],qaDate:p.date}}));
  return {
    QA_MODELING_CLIENT_RECORD_ID:client,QA_JOB_BASE_ID:base,QA_JOB_SESSIONS:sessions,QA_JOB_PAYMENTS:payments,
    QA_JOB_READER_KEY:'local-fixture-only',
    QA_JOB_AIRTABLE_HTTP:{fetch:async req=>{
      const url=new URL(req.url);
      ensure(req.method==='GET' && url.origin==='https://api.airtable.com' &&
        url.searchParams.get('filterByFormula')==="{session_id}='"+sid+"'" && !url.searchParams.has('offset'));
      const path='/v0/'+base+'/';
      ensure(url.pathname===path+sessions||url.pathname===path+payments);
      return Response.json({records:url.pathname===path+sessions?[session]:records});
    }},
    QA_JOB_CREDITS:{readBalance:async id=>{
      ensure(id.session_id===sid && id.job_id===credit.job && id.client_record_id===credit.client);
      return {ok:true,...id,paid_credit_thb:credit.paid,bonus_credit_thb:credit.bonus};
    }}
  };
}
