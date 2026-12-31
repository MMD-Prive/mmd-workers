import {sessionCreditIdentity} from './double-moment-balance.js';
import {sessionBalanceView} from '../shared/session-balance-view.mjs';

// This adapter only projects reconciled receipts. It cannot approve a transfer,
// confirm a booking, release a hold, or initiate a charge.
const check=ok=>{if(!ok)throw Error('legacy_review_required')};
const only=(v,id)=>Array.isArray(v)&&v.length===1&&v[0]===id;
const blank=v=>v==null||(Array.isArray(v)&&!v.length);
const cents=n=>{
  check(typeof n==='number'&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.round(n*100)/100===n);
  return Math.round(n*100);
};
const marker='[SIGIL Pricing v1] ';
const proofFields=['fldz3Tg9eOm19h0Jd','fldNAxLhaA1QOBYUc','fldyeyV7aL0dkbLLE','fldqxaVCuSSuDEnFv',
  'fld45QUtZAl3FEmW4','fldpZKEBnKRud4qFu','fldCxpxz5fgLTc9lV','fldiAWyWidvUOXi1q','fldLTgArSK7U0695K','fldQB8ZZ9WSanCNzr'];

export function oldTerms(fields){
  const notes=[...new Set([fields.fldEcDkF7CH9VixWM,fields.fldwl9Gs5tYlXG5ls].filter(Boolean))];
  const lines=notes.flatMap(n=>n.split(/\r?\n/)).filter(l=>l.startsWith(marker));
  if(!lines.length)return null;
  check(lines.length===1);
  const p=JSON.parse(lines[0].slice(marker.length));
  if(Object.hasOwn(p,'deposit_policy'))return null;
  check(!notes.some(n=>/\[MMD_JOB_HOLD_V1\]|\[MMD_PENDING_IDENTITY_V1\]|\[PENDING CLIENT LINK\]/i.test(n)));
  check(p.discount_mode==='none'&&p.discount_thb===0&&p.full_price_thb===p.net_price_thb&&
    p.deposit_basis_thb===p.net_price_thb&&p.net_price_thb===fields.fldhwC79ndbnEXSZz);
  const total=cents(p.net_price_thb),deposit=cents(p.deposit_due_thb);
  check(deposit>0&&deposit<=total&&cents(p.balance_thb)===total-deposit);
  check((!Object.hasOwn(p,'deposit_below_minimum')||p.deposit_below_minimum===false)&&
    (!Object.hasOwn(p,'deposit_shortfall_thb')||p.deposit_shortfall_thb===0));
  if(p.deposit_minimum_thb!=null)check(cents(p.deposit_minimum_thb)<=deposit);
  check(p.deposit_received_thb===0||cents(p.deposit_received_thb)===deposit);
  return {p,total,deposit};
}

function oneMatch(note,pattern){
  const hits=[...String(note??'').matchAll(pattern)];
  check(hits.length===1);
  return hits[0][1];
}

async function receipt(rows,env,s,client,payment){
  const [id,...rest]=payment.record.fields.fldCjauctZIE5sYc9??[];
  check(!rest.length&&/^rec[A-Za-z0-9]{14}$/.test(id)&&/^[-\w]{1,220}$/.test(payment.ref));
  const found=await rows(env,'tblfJfM4Sqag9zrLi',
    "OR(RECORD_ID()='"+id+"',{payment_ref}='"+payment.ref+"')",proofFields);
  check(found.length===1&&found[0].id===id);
  const f=found[0].fields;
  check(f.fld45QUtZAl3FEmW4==='verified'&&f.fldCxpxz5fgLTc9lV==='payments-worker'&&
    Number.isFinite(Date.parse(f.fldpZKEBnKRud4qFu))&&f.fldyeyV7aL0dkbLLE===payment.ref&&
    only(f.fldLTgArSK7U0695K,payment.id)&&/^[-\w]{1,220}$/.test(f.fldz3Tg9eOm19h0Jd));
  const note=f.fldqxaVCuSSuDEnFv;
  const hashes=[...String(note).matchAll(/\bevidence_sha256["\s]*[:=]["\s]*([a-f0-9]{64})\b/gi)].map(m=>m[1].toLowerCase());
  check(new Set(hashes).size===1);
  const hash=hashes[0];
  if(blank(f.fldiAWyWidvUOXi1q)&&blank(f.fldQB8ZZ9WSanCNzr)){
    // An old reviewed slip may have only the reciprocal Payment link.
    const evidence=JSON.parse(note),review=evidence.manual_evidence_review;
    const last=evidence.evidence_corrections?.at(-1);
    check(!['rejected','revoked','disputed','reversed'].includes(evidence.review_state));
    check(evidence.schema==='mmd_admin_slip_upload_v1'&&evidence.match?.ambiguous===false&&
      review?.reviewed_by==='per'&&Number.isFinite(Date.parse(review.reviewed_at))&&
      last?.corrected_at===review.reviewed_at&&last?.after?.payment_ref===payment.ref&&last.after.amount_thb===f.fldNAxLhaA1QOBYUc&&
      evidence.payments_worker_handoff?.proof_id===f.fldz3Tg9eOm19h0Jd&&
      evidence.payments_worker_handoff?.evidence_sha256===hash);
  }else check(only(f.fldiAWyWidvUOXi1q,s.id)&&only(f.fldQB8ZZ9WSanCNzr,client));
  return {amount:cents(f.fldNAxLhaA1QOBYUc),keys:['proof:'+id,'receipt:'+f.fldz3Tg9eOm19h0Jd,'sha:'+hash]};
}

function correction(p,proof,first,last,total,deposit){
  // The original receipt covers the initial overpayment, not a second deposit.
  const refund=cents(p.refund_thb);
  check(cents(p.deposit_received_thb)===deposit&&proof.amount===total&&refund>0&&proof.amount-refund===deposit&&cents(last.amount)===refund);
  const a=first.record.fields.fldjsZIKoJPawlb2u,b=last.record.fields.fldjsZIKoJPawlb2u;
  check(/\[ADMIN CORRECTION \d{4}-\d{2}-\d{2}\]/.test(a)&&/\bcorrected_by=owner(?:_via_[a-z]+)?\b/.test(a));
  for(const [key,value] of [['original_amount_thb',total],['corrected_amount_thb',deposit],['refund_thb',refund]]){
    check(cents(Number(oneMatch(a,new RegExp('\\b'+key+'=(\\d+(?:\\.\\d{1,2})?)(?=;|\\s|$)','g'))))===value);
  }
  check(/\[OWNER VERIFIED \d{4}-\d{2}-\d{2} .+?\]\s*owner confirmed payment received/i.test(b));
  check(cents(Number(oneMatch(b,/\bamount_thb=(\d+(?:\.\d{1,2})?)(?=;|\s|$)/g)))===refund);
  return 'slip:'+oneMatch(b,/\bslip_ref=([^;\s]+)/g);
}

export async function legacyView(rows,env,{id,s,job},summary,terms){
  const f=s.fields,{client_record_id:client,session_id:sid,job_id:jid}=sessionCreditIdentity(s);
  const {p,total,deposit}=terms,view=sessionBalanceView(summary,sid);
  const date=f.fldpnqoIsUMfN7y3c;
  check(/^\d{4}-\d{2}-\d{2}$/.test(date)&&new Date(date).toISOString().slice(0,10)===date);
  check(!job.fldHKEaM4TuXKUhVq&&!job.fldgjajJ8hYV6Ddmh&&!view.credit_applied_thb&&!view.overpaid_amount_thb);
  check(Array.isArray(job.fldeZyprPfsxDO68t));
  const paid=cents(view.verified_paid_thb),left=cents(view.remaining_amount_thb);
  check(total===cents(view.total_amount_thb)&&cents(view.verified_deposit_thb)===deposit&&
    paid===cents(job.fldXr5dLdOsUk7aSc)&&paid+left===total);
  const confirmed=summary.records.filter(r=>r.verified),keys=['job:'+jid];
  const first=confirmed.find(r=>r.stage==='deposit'),last=confirmed.find(r=>r.stage==='final');
  check(confirmed.length===(last?2:1)&&first&&first.ref===f.fldojgjSQLaO0uQLX&&cents(first.amount)===deposit);
  check(job.fldeZyprPfsxDO68t?.length===confirmed.length&&summary.records.length<=2);
  for(const r of summary.records){
    const fields=r.record.fields;
    keys.push('record:'+r.id,'reference:'+r.ref);
    check(!r.reversed&&fields.fld0aatroI5poWOSo===r.verification&&blank(fields.fld1qxPYLNZsRco6n));
    if(!r.verified){
      check(r.stage==='deposit'&&r.status==='pending'&&r.verification==='pending_review'&&
        cents(r.amount)===deposit&&!r.transaction&&blank(fields.fldCjauctZIE5sYc9)&&
        blank(fields.fldcrLuJijj7xr0y8)&&blank(fields.fldVR9a8setA4lBFZ));
      continue;
    }
    check(r.status==='paid'&&r.verification==='verified'&&r.intent==='confirmed'&&
      only(fields.fldcrLuJijj7xr0y8,client)&&only(fields.fldVR9a8setA4lBFZ,id)&&job.fldeZyprPfsxDO68t.includes(r.id));
    if(r.transaction){check(r.provider);keys.push('txn:'+JSON.stringify([r.provider,r.transaction]))}
  }
  const proof=await receipt(rows,env,s,client,first);
  keys.push(...proof.keys);
  if(last){
    check(f.fldmwuvOaiCFdzzRa!=='Pending'&&f.fldTY5lE6m0kQf72n==='paid'&&
      cents(f.fldAdtXEaedGdfOKc)===total&&f.fldvJowquu8RrsOMc===0&&!left&&blank(last.record.fields.fldCjauctZIE5sYc9));
    keys.push(correction(p,proof,first,last,total,deposit));
  }else{
    check(proof.amount===deposit&&!p.refund_thb&&paid===deposit&&f.fldTY5lE6m0kQf72n==='partial'&&
      (f.fldAdtXEaedGdfOKc==null||cents(f.fldAdtXEaedGdfOKc)===paid)&&
      (f.fldvJowquu8RrsOMc==null||cents(f.fldvJowquu8RrsOMc)===left));
  }
  return {keys,receiptOnly:true,sessionPending:f.fldmwuvOaiCFdzzRa==='Pending',
    date,total,deposit,paid,received:deposit,left,credit:0,creditPaid:0,creditBonus:0};
}
