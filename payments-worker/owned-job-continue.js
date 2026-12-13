// Resolve only the existing customer checkout. No intent, reference or link is issued here.
import { verifyConfirmToken } from './index.js';
import { findProofsForUpload, stablePaymentRef } from './unified-payment-proof.js';
import { hasFinishedCuratedWork, readCuratedPaymentTerms } from '../shared/curated-payment-terms.mjs';
import { sessionCreditIdentity } from './double-moment-balance.js';
import { BALANCE_FIELDS as F } from './verified-session-balance.js';

export const linkField = 'fldi9ZdoiUXzSv1rI';
export const sessionMoney = 'fldTY5lE6m0kQf72n';
const review = {state:'review'};

async function customerDestination(env, fields, sid, ref) {
  // Canonical Create Job stores the customer confirmation, using the same customer
  // authorization as /sigil/pay. Never navigate to the stored origin or model path.
  const original = new URL(fields[linkField]);
  if (!['https://mmdbkk.com','https://www.mmdbkk.com'].includes(original.origin) ||
      original.username || original.password || original.hash ||
      !/^\/(?:sigil\/)?confirm\/job-confirmation\/?$/.test(original.pathname) ||
      [...original.searchParams.keys()].join() !== 't') return null;
  const token = original.searchParams.get('t');
  if (!/^[a-zA-Z0-9_-]+\.[0-9a-f]{64}$/.test(token)) return null;
  const claims = await verifyConfirmToken(env,token,{expectedRole:'customer'});
  if (claims.session_id !== sid || claims.payment_ref !== ref || claims.payment_type !== 'deposit') return null;
  return 'https://mmdbkk.com/sigil/pay?t=' + encodeURIComponent(token);
}

// A selection is a fingerprint, never an authorization. Rebuild it from live data
// on every click so a different job, new bill, credit, or stage cannot be substituted.
async function fingerprint(parts) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
}

export async function jobAction(env, session, summary, item, selection) {
  if (item.left === 0) return {state:'paid'};
  const fields = session.fields;
  const {session_id:sid,job_id:job,client_record_id:client} = sessionCreditIdentity(session);
  const stage = item.received ? 'final' : 'deposit';
  const bill = summary.records.find(p=>p.stage===stage);
  if (!bill) return {state:'waiting'};
  // New Create Job intents also start with verification=pending_review.
  // Only the exact untouched intent AND a successful empty proof lookup qualify.
  if (bill.status !== 'pending' || bill.verification !== 'pending_review' ||
      bill.intent !== 'pending_confirmation' || bill.transaction || bill.verified ||
      bill.record.fields.fld42LJQsJZgnbNnL ||
      !['pending','unpaid','partially_paid'].includes(String(fields[sessionMoney]).toLowerCase()))
    return review;
  if (env.OWNED_JOB_CHECKOUT_ENABLED !== 'true') return review;
  const amount = stage==='deposit' ? item.deposit : item.left;
  if (amount<=0 || Math.round(bill.amount*100)!==amount || amount>item.left ||
      (stage==='deposit' && fields[F.sessionStatus]==='Completed')) return review;
  const terms = readCuratedPaymentTerms(fields);
  if (stage==='final') {
    if (terms?.balance_due_when==='after_work' && !hasFinishedCuratedWork(fields,env)) return {state:'waiting'};
    if (bill.ref !== await stablePaymentRef(sid,'final') || !item.received) return review;
  }
  if (typeof bill.ref!=='string' || !/^[-\w]{1,200}$/.test(bill.ref)) return review;
  try {
    const key = await fingerprint([client,job,sid,item.date,item.total,item.deposit,item.paid,item.credit,
      fields.fldojgjSQLaO0uQLX,stage,bill.id,bill.ref,amount]);
    if (selection && key!==selection) return review;
    const url = await customerDestination(env,fields,sid,fields.fldojgjSQLaO0uQLX);
    if (!url || (await findProofsForUpload(env,bill.ref)).length) return review;
    return selection ? {state:'due',key,stage,amount,url} : {state:'due',key,stage,amount};
  } catch { return review; }
}
