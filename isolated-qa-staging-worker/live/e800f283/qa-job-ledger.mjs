import {readBills} from './qa-payments-table.mjs';
import {subjectDigest,qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {BALANCE_FIELDS as F} from './qa-verified-read.mjs';

const client='recQAModeling0001';
const base='app'+'Q'.repeat(14),sessions='tbl'+'S'.repeat(14),payments='tbl'+'P'.repeat(14);
function ensure(ok){if(!ok)throw Error('qa_document_mismatch')}


// Isolated payment history only. Do not add these cases to the booking store,
// the live Payments ledger or the set of jobs returned to a customer.
const digest='e88be3b0641022f72fe4f71d6ec93ff40445798fc762f0361765fdbdfb585cc9';
const objectKey='qa-job-fixtures/modeling-v2-e88be3b0641022f7.json';
const jobKey=(owner,sid)=>subjectDigest('modeling-job-qa-v1:'+owner+':'+sid);

export async function reviewSet(env,jobs) {
  const v1=env.QA_JOB_FIXTURE_LEDGER_V1;
  const owner=env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT;
  ensure(env.QA_ENABLED==='true' && env.PRIVATE_HANDOFF_QA==='true' &&
    env.QA_LIFF_ID==='2012247942-w3oDpgpB' && owner &&
    qaCustomerLinks(env).find(([s])=>s===env.QA_LINE_SUBJECT)?.[1]===owner);
  ensure(v1?.version==='modeling-v1' && v1.sessions.length===2 && v1.credits.length===2 &&
    v1.payments.length===3 && jobs.length===2);
  const keys=await Promise.all(jobs.map(j=>jobKey(owner,j.session_id)));
  ensure(new Set(keys).size===2 && v1.sessions.map(d=>d.id).sort().join(',')==='QA-A,QA-B' &&
    new Set(v1.sessions.map(d=>d.key)).size===2 && v1.sessions.every(d=>d.client===client && keys.includes(d.key)));
  const a=v1.sessions.find(d=>d.id==='QA-A');
  ensure(a.total===12300 && a.terms.deposit_due_thb===4000 && a.receiptCount===1 &&
    v1.payments.some(p=>p.key===a.key && p.job===a.id && p.stage==='deposit' &&
      p.status==='paid' && p.amount===4000 && p.verification==='official_verified'));
  const object=await env.QA_STORAGE.get(objectKey);
  ensure(object && object.size<=16384);
  const raw=await object.text();
  ensure(await subjectDigest(raw)===digest);
  const add=JSON.parse(raw);
  ensure(add.simulationOnly===true && add.extends===v1.version && add.scope==='mmd-isolated-qa-staging');
  const extra=add.sessions.map(d=>({session_id:'qa_simulated_'+d.id}));
  const extraKeys=await Promise.all(extra.map(j=>jobKey(owner,j.session_id)));
  const sessions=[...v1.sessions,...add.sessions.map((d,i)=>({...d,key:extraKeys[i]}))];
  const link=p=>({...p,key:sessions.find(d=>d.id===p.job).key});
  const data={version:add.version,sessions,credits:[...v1.credits,...add.credits.map(link)],
    payments:[...v1.payments,...add.payments.map(link)],proofs:add.proofs.map(link)};
  return {jobs:[...jobs,...extra],data};
}

// Versioned QA snapshots. Match one immutable, owned Create Job before selecting any rows.
// No QA endpoint for changing the snapshot, confirming a payment or spending credits.
export async function fixtureForJob(env,job,data){
  const owner=env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT;
  ensure(owner && qaCustomerLinks(env).find(([s])=>s===env.QA_LINE_SUBJECT)?.[1]===owner);
  const sid=job.session_id;
  const key=await jobKey(owner,sid);
  ensure(data?.version==='modeling-v2' && data.sessions.length===4 && data.credits.length===4);
  const select=rows=>rows.filter(row=>row.key===key);
  const docs=select(data.sessions),credits=select(data.credits),receipts=select(data.payments);
  ensure(docs.length===1 && credits.length===1 && receipts.length>0);
  const [doc]=docs,[credit]=credits;
  ensure(/^QA-[ABCD]$/.test(doc.id) && data.sessions.filter(d=>d.id===doc.id).length===1);
  ensure(doc.client===client && credit.client===client && credit.job===doc.id);
  const bills=receipts.filter(p=>p.status==='pending');
  const proofs=select(data.proofs);
  ensure(bills.length===(doc.id==='QA-B'?0:1) && receipts.length===doc.receiptCount+bills.length);
  ensure(proofs.length===(doc.id==='QA-D'?1:0) && proofs.every(p=>p.job===doc.id &&
    p.client===client && p.payment_ref===bills[0].ref && p.amount===bills[0].amount &&
    p.status==='pending_review' && p.synthetic===true));
  ensure(receipts.every(p=>p.client===client && p.job===doc.id &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.date) && new Date(p.date).toISOString().slice(0,10)===p.date &&
    data.payments.filter(x=>x.ref===p.ref).length===1 &&
    (p.status==='paid' ? p.verification==='official_verified' && p.transaction &&
      data.payments.filter(x=>x.transaction===p.transaction).length===1 :
      p.status==='pending' && p.verification==='pending_review' && p.transaction===null &&
      p.intent===(proofs.length?'pending_review':'pending_confirmation'))));
  return transport(sid,doc,credit,receipts,proofs,client);
}

function transport(sid,doc,credit,receipts,proofs,client){
  const session={id:doc.id,fields:{[F.sessionId]:sid,[F.total]:doc.total,[F.sessionStatus]:doc.state,
    fld6P6if0vDZCeV0C:[doc.client],fldHw5HdDDdkHXMhG:doc.id,fldojgjSQLaO0uQLX:doc.depositRef,
    fldpnqoIsUMfN7y3c:doc.date,fldEcDkF7CH9VixWM:'[SIGIL Pricing v1] '+JSON.stringify(doc.terms)}};
  const records=receipts.map(p=>({id:p.ref,fields:{[F.paymentSession]:sid,[F.amount]:p.amount,
    [F.ref]:p.ref,[F.stage]:p.stage,[F.verification]:p.verification,[F.status]:p.status,
    [F.intent]:p.intent,[F.transaction]:p.transaction,[F.provider]:'qa',fldcrLuJijj7xr0y8:[p.client],qaDate:p.date}}));
  return {
    QA_REVIEW_JOB:{id:doc.id,hasProof:proofs.length===1},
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

// Independent QA-only accounts. No production Client or existing transaction is reassigned.
export function trialOwner(env,subject){
  const links=qaCustomerLinks(env);
  if(links.length!==2 || env.QA_LIFF_ID!=='2012247942-w3oDpgpB' ||
     env.QA_JOB_REVIEW_ENABLED!=='true'||env.QA_JOB_FIXTURE_LEDGER_V1?.version!=='modeling-v1'||
     links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||
     links[0][1]!==env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT)return null;
  if(subject===links[0][0])return {id:'QA-C',account:'primary',fixture:links[0][1],client:'recQATrialM000001',prefix:'QA-M-C'};
  if(subject===links[1][0])return {id:'QA-A',account:'secondary',fixture:links[1][1],client:'recQATrialH000001',prefix:'QA-H-A'};
  return null;
}


export async function trialLedger(env,subject,signal){
  const owner=trialOwner(env,subject);
  ensure(owner);
  const table=await readBills(env,owner,signal);
  const {id,client,prefix}=owner;
  const {total,deposit,sid}=table,date='2026-12-15';
  const doc={id,client,total,date,depositRef:prefix+'-deposit',state:id==='QA-A'?'Completed':'Pending',
    terms:{net_price_thb:total,deposit_due_thb:deposit,deposit_policy:'private_model_v1',deposit_below_minimum:false}};
  const credit={client,job:id,paid:0,bonus:0};
  const payments=table.rows.map(p=>({key:sid,client,job:id,date,ref:p['Payment Reference'],
    stage:p.payment_stage,amount:p.Amount,status:p['Payment Status'].toLowerCase(),
    intent:p['Payment Intent Status'].toLowerCase(),verification:p['Verification Status'],transaction:null}));
  return {job:{session_id:sid},db:transport(sid,doc,credit,payments,[{job:id}],client),
    data:{version:'two-owners-v1',payments,table}};
}
