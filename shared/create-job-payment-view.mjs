import { readCuratedPaymentTerms } from './curated-payment-terms.mjs';
import {sessionBalanceView} from '../shared/session-balance-view.mjs';
import {sessionCreditIdentity} from '../payments-worker/double-moment-balance.js';

const cents=n=>{
  if(typeof n!=='number'||!Number.isSafeInteger(Math.round(n*100))||n<0||
     Math.abs(n*100-Math.round(n*100))>0.00001)throw Error('invalid_amount');
  return Math.round(n*100);
};
const check=value=>{if(!value)throw Error('job_payment_review')};

function documentTerms(fields) {
  // Same server-authored snapshot as canonical-confirm-link. Never use free text,
  // a template date, the chat, an estimated rate or a new deposit percentage.
  const notes=[fields.fldEcDkF7CH9VixWM,fields.fldwl9Gs5tYlXG5ls].filter(Boolean);
  check(notes.length>0 && new Set(notes).size===1 && !notes[0].includes('[MMD_JOB_HOLD_V1]'));
  const marker='[SIGIL Pricing v1] ';
  const lines=notes[0].split(/\r?\n/).filter(l=>l.startsWith(marker));
  check(lines.length===1);
  const price=JSON.parse(lines[0].slice(marker.length));
  check((['private_model_v1','private_model_v2','public_model_v1'].includes(price.deposit_policy) ||
    readCuratedPaymentTerms(fields)) && price.deposit_below_minimum===false);
  const total=cents(price.net_price_thb), deposit=cents(price.deposit_due_thb);
  check(total>0 && total===cents(fields.fldhwC79ndbnEXSZz) && deposit>0 && deposit<=total);
  return {total,deposit};
}

export function projectJob(session,summary,simulated=false) {
  const identity=sessionCreditIdentity(session);
  const f=session.fields, terms=documentTerms(f);
  const ref=f.fldojgjSQLaO0uQLX;
  const date=f.fldpnqoIsUMfN7y3c;
  check(typeof date==='string' && new Date(date).toISOString().slice(0,10)===date);
  check(typeof ref==='string' && ref.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.fldpnqoIsUMfN7y3c));
  const view=sessionBalanceView(summary,identity.session_id);
  check(cents(view.total_amount_thb)===terms.total && view.overpaid_amount_thb===0);
  const deposits=summary.records.filter(p=>p.stage==='deposit');
  check(deposits.length===1 && deposits[0].ref===ref && cents(deposits[0].amount)===terms.deposit);
  for(const p of summary.records){
    check(['deposit','final'].includes(p.stage) && !p.reversed);
    const owners=p.record.fields.fldcrLuJijj7xr0y8;
    // Bills are found by session. Create Job leaves the client empty; one that is present must agree.
    check(owners===undefined||(Array.isArray(owners)&&(!owners.length||(owners.length===1&&owners[0]===identity.client_record_id))));
  }
  check(summary.records.every(p=>p.verified || (p.status==='pending' && p.verification==='pending_review')));
  check(summary.records.length<=2);
  const paid=cents(view.verified_paid_thb),credit=cents(view.credit_applied_thb);
  const received=cents(view.verified_deposit_thb),left=cents(view.remaining_amount_thb);
  check(received===0||received===terms.deposit);
  check(received>0||(!paid&&!credit&&summary.records.length===1));
  const final=summary.records.find(p=>p.stage==='final');
  if(final)check(final.verified?left===0:cents(final.amount)===left);
  const history=simulated?summary.records.filter(p=>p.verified).map(p=>({
    date:p.record.fields.qaDate,stage:p.stage,amount:cents(p.amount)
  })):[];
  // These keys remain server-side. Conflicts quarantine BOTH documents.
  const keys=['job:'+identity.job_id];
  for(const p of summary.records){
    keys.push('record:'+p.id,'reference:'+p.ref);
    if(p.transaction)keys.push('txn:'+JSON.stringify([p.provider,p.transaction]));
  }
  return {keys,history,creditPaid:cents(view.paid_credit_thb),creditBonus:cents(view.bonus_credit_thb),date:f.fldpnqoIsUMfN7y3c,total:terms.total,deposit:terms.deposit,paid,credit,received,left};
}
