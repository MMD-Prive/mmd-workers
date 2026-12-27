// Staging only. No Worker environment, credentials or caller data enters the fixture.
import { evaluateRenewalSpend } from '../member-pages-worker/src/renewal-offer.js';
import { fixture, linked } from '../admin-worker/test/owner-receive-fixture.mjs';
import { calculateVerifiedSessionBalance } from '../payments-worker/verified-session-balance.js';
import { readPaymentCashReceipt } from '../shared/payment-cash-receipt.mjs';
import { inspectPaymentProof } from '../shared/payment-proof-precheck.mjs';
import { privateRenewalTiming } from '../shared/membership-promotion-policy.mjs';
import { handlePaymentReviewRequest } from '../admin-worker/src/payment-review-runtime.js';
import { suggestPaymentJobs } from './.build/suggest.mjs';

const check = (ok, code) => { if (!ok) throw Error(code); };
const row = (id, stage, Amount, txn=id) => ({id,fields:{session_id:'sess_QA08',
  'Payment Reference':id, payment_stage:stage, Amount, provider_txn_id:txn,
  'Verification Status':'verified','Payment Status':'paid'}});
const job = {id:'recQA08',fields:{session_id:'sess_QA08',amount_thb:8000}};
const remaining = entries => calculateVerifiedSessionBalance(job,entries).remaining_amount_thb;
const proofQueue = async (rows, payouts=[]) => {
  const f=linked();
  f.env.AIRTABLE_HTTP.fetch=async req=>{
    check(req.method==='GET','read_only');
    const table=decodeURIComponent(new URL(req.url).pathname.split('/').pop());
    return Response.json({records:table==='Proofs'?rows:table==='Payout Evidence'?payouts:[]});
  };
  const result=await handlePaymentReviewRequest(new Request('https://example.invalid/v1/admin/payments/review-queue?limit=101'), f.env,{role:'owner',id:'fixture'});
  check(result.ok,'queue_error');
  return result.json();
};

function linkMember(f) {
  f.proof.fields.member=['recFixtureMember'];
  f.env.AIRTABLE_TABLE_MEMBERS_ID='Members';
  const original=f.env.AIRTABLE_HTTP.fetch;
  f.env.AIRTABLE_HTTP.fetch=async req=>new URL(req.url).pathname.endsWith('/Members')
    ? Response.json({records:[{id:'recFixtureMember',fields:{'Membership Status':'Active'}}]})
    : original(req);
}

const bankEvents = [
  ['web_pay','signup',1199],['web_pay','renew',1000],['web_pay','deposit',3000],['web_pay','final',5000],
  ['line_ofc','signup',1199],['line_ofc','renew',1000],['line_ofc','deposit',3000],['line_ofc','final',5000]
].map(([channel,kind,amount],index)=>({
  ref:'qa_'+channel+'_'+kind,amount,recipient:'QA-MMD',at:'2026-12-01T00:00:00Z',transaction:'qa_bank_'+index
}));
const matches=(b,order,proof)=>b?.ref===order['Payment Reference']&&b.amount===order.Amount&&
  b.amount===proof.amount_thb&&b.at===proof.paid_at&&b.recipient==='QA-MMD'&&!!b.transaction;

async function order(channel, kind, owner=false) {
  const id='qa_'+channel+'_'+kind+(owner?'_owner':'');
  const member=['signup','renew'].includes(kind), f=linked();
  const amount=({signup:1199,renew:1000,deposit:3000,final:5000})[kind];
  Object.assign(f.proof.fields,{proof_id:id,channel,payment_ref:id,amount_thb:amount});
  const target=f.orders[0].fields;
  Object.assign(target,{'Payment Reference':id,Amount:amount,payment_stage:member?'membership':kind});
  if(member){
    linkMember(f);delete f.proof.fields.session;
    Object.assign(target,{session_id:'',package_code:'standard',member_email:'fixture@example.invalid',
      Notes:'source=line_liff;intent='+kind+';requested_stage=membership;'});
  } else f.job.fields.amount_thb=kind==='deposit'?8000:5000;
  const p=await f.call();
  check(p.ok && p.summary.amount===amount && !f.payments.length,'preview_'+id);
  if(owner){
    const denied=await f.call('owner_receive',p.summary.snapshot,'admin');
    check(denied.error==='owner_required'&&!f.payments.length,'wrong_actor');
  }
  // A synthetic bank event is matched separately. Never label it as an actual bank verification.
  const bank=bankEvents.find(b=>b.ref===id);
  if(!owner)check(matches(bank,target,f.proof.fields),'missing_bank');
  check(!matches({...bank,recipient:'OTHER'},target,f.proof.fields),'wrong_recipient');
  let payment;
  if(bank){
    payment=row(id,target.payment_stage,bank.amount,bank.transaction);
  }else{
    const first=await f.call('owner_receive',p.summary.snapshot);
    const retry=await f.call('owner_receive',p.summary.snapshot);
    check(first.money_truth_changed && retry.money_truth_already_changed && f.payments.length===1,'owner_replay');
    payment=row(id,f.payments[0].payment_stage,f.payments[0].amount_thb);
  }
  const cash=readPaymentCashReceipt(payment);
  check(cash.status==='verified'&&cash.amount_thb===amount,'receipt_amount');
  const receipt={id:'SIGIL-QA-'+id,recipient:'fixture@example.invalid',amount:cash.amount_thb,kind};
  return {id,channel,kind,source:owner?'owner_receive':'simulated_bank_match',ownerClicks:owner?1:0,
    transaction:payment.fields.provider_txn_id,amount,receipt,notification:{destination:'mock-inbox',receipt:receipt.id},
    target:member?'recFixtureMember':f.job.fields.session_id,before:'pending',after:'simulated_paid'};
}

export async function runSuite() {
  const results=[], ledger=[];
  async function test(id,fn){
    try{results.push({id,ok:true,observed:await fn()})}
    catch(e){results.push({id,ok:false,error:String(e.message).slice(0,110)})}
  }
  await test('T01',async()=>{
    for(const channel of ['web_pay','line_ofc'])for(const kind of ['signup','renew','deposit','final'])
      ledger.push(await order(channel,kind));
    check(new Set(ledger.map(x=>x.transaction)).size===8,'duplicate');
    return '8 bank simulations · 0 owner clicks';
  });
  await test('T02',async()=>{
    const f=linked(), a=f.proof;
    delete a.fields.payment_ref;
    a.fields.note=JSON.stringify({schema:'line_payment_evidence_v3',evidence_sha256:'a'.repeat(64)});
    const b={id:'recCopy',fields:{...a.fields,proof_id:'qa_copy',channel:'line_ofc'}};
    f.env.AIRTABLE_HTTP.fetch=async()=>Response.json({records:[a,b]});
    const result=await inspectPaymentProof(f.env,a);
    a.fields.note='{}';
    check(result.duplicate_count===1&&(await inspectPaymentProof(f.env,a)).status==='insufficient_evidence'&&!f.payments.length,'duplicate');
    return 'duplicate 1 · OCR only held';
  });
  await test('T03',async()=>{ledger.push(await order('line_ofc','deposit',true));return 'staff blocked · owner 1 · replay 0 extra'});
  await test('T04',async()=>{
    const f=linked();linkMember(f);
    const p=await f.call();
    check(p.ok&&!f.payments.length&&!f.writes.length,'member_job_preview');
    return 'member + job preview · 0 writes';
  });
  await test('T05',async()=>{
    const rows=['in','out','group'].map(id=>({id:'rec'+id,fields:{...fixture().proof.fields,proof_id:'line_qa05_'+id,note:id==='group'?'{"source_type":"group"}':'{}'}}));
    const q=await proofQueue(rows,[{id:'recOut',fields:{amount:4000,notes:'Original proof_id: line_qa05_out',payout_status:'payout_under_review'}}]);
    check(q.items.length===1&&q.items[0].proof_id==='line_qa05_in'&&q.separated_proofs.map(x=>x.direction).sort().join()==='outgoing,review','direction');
    return '4000 × 3 · incoming 1 · outgoing 1 · review 1';
  });
  const jobs=Array.from({length:101},(_,i)=>({session_id:'sess_'+i,client_record_id:'rec'+i,payments:[{expected_amount_thb:i===0||i===100?3000:20000,payment_stage:'deposit',state:'waiting_proof',has_evidence:false,payment_ref:'ref_'+i}]}));
  await test('T06',async()=>{const matches=suggestPaymentJobs(jobs,3000);check(matches.length===2,'matches');return matches.map(x=>x.session_id)});
  await test('T07',async()=>{
    for(const amount of [2900,3100,null]){
      const f=linked();f.orders[0].fields.Amount=3000;f.proof.fields.amount_thb=amount;
      check(!(await f.call()).ok&&!f.payments.length,'mismatch');
      if(amount)check(suggestPaymentJobs(jobs,amount)[0]?.difference_thb===amount-3000,'difference');
    }
    return '−100 / +100 / missing · held';
  });
  const entries=[row('recM','membership',1199,'qa08'),row('recD','deposit',3000,'qa08'),row('recF','final',5000)];
  await test('T08',async()=>{
    const allocation=amount=>entries[0].fields.Amount+entries[1].fields.Amount===amount;
    check(!allocation(4198)&&!allocation(4200)&&allocation(4199),'allocation');
    const balances=[1,2,3].map(n=>remaining(entries.slice(0,n)));
    check(balances.join()==='8000,5000,0','balance');return balances;
  });
  await test('T09',async()=>{
    const f=linked(),p=await f.call();
    await Promise.all([1,2].map(()=>f.call('owner_receive',p.summary.snapshot)));
    check(f.payments.length===1,'concurrent');return '2 requests · 1 settlement';
  });
  await test('T10',async()=>{
    const now=new Date('2026-12-21T00:00:00+07:00');
    const timing=d=>privateRenewalTiming(new Date(+now-d*86400000).toISOString(),now);
    check(timing(-1).active&&timing(90).expired_within_90_days&&!timing(91).expired_within_90_days&&!privateRenewalTiming('',now).expiry_known,'expiry');
    for(const tier of ['standard','premium']) for(const spend of [0,9999,10000,10001,19999,20000,20001,null]){
      const projection={member_id:'recM',identity:{member_linked:true,member_match_count:1,state:'ready'},
        eligible_service_spend_365d_thb:spend,history_backfill_status:'reconciled',completed_service_count:1,
        unresolved_history_reviews:0,unqueued_legacy_history_count:0,private_history_candidate_count:0,
        amount_anomaly_count:0,missing_or_unverified_amount_count:0};
      const result=evaluateRenewalSpend(tier,{available:true,projection},{memberId:'recM'});
      check(result.eligibility===(spend===null?'unverified':spend>=(tier==='standard'?10000:20000)?'eligible':'below_threshold'),'threshold');
    }
    return 'active / 90 / 91 / unknown · 16 spend checks';
  });
  await test('T11',async()=>{
    const cancelled={...job,fields:{...job.fields,'Session Status':'cancelled'}};
    try{calculateVerifiedSessionBalance(cancelled,entries)}catch(e){if(e.message==='balance_session_not_payable')return e.message}
    throw Error('cancelled');
  });
  await test('T12',async()=>{
    const q=await proofQueue(jobs.map((_,i)=>({id:'recQ'+i,fields:{proof_id:'qa_'+i,status:'pending',channel:'web_pay',amount_thb:100,note:'{}'}})));
    check(q.items.length===100,'limit');return '101 → 100';
  });
  return {mode:'isolated-component-simulation',endToEnd:false,results,ledger};
}
