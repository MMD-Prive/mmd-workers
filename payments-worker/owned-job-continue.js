// Resolve only the existing customer checkout. No intent, reference or link is issued here.
import { verifyConfirmToken } from './index.js';
import { findProofsForUpload, stablePaymentRef } from './unified-payment-proof.js';
import { hasFinishedCuratedWork, readCuratedPaymentTerms } from '../shared/curated-payment-terms.mjs';
import { sessionCreditIdentity } from './double-moment-balance.js';
import { BALANCE_FIELDS as F } from './verified-session-balance.js';

export const linkField = 'fldi9ZdoiUXzSv1rI';
export const sessionMoney = 'fldTY5lE6m0kQf72n';
const review = {state:'review'};

// A test scope only opens this existing navigation gate. Current ownership,
// amounts, signed checkout and proof checks still have to pass on every request.
function ownedJobCheckoutEnabled(env, client, job, sid, stage, ref) {
  if (env.OWNED_JOB_CHECKOUT_ENABLED === 'true') return true;
  const raw = env.OWNED_JOB_CHECKOUT_TEST_SCOPE;
  if (typeof raw !== 'string' || raw.length > 8192) return false;
  let scope;
  try { scope = JSON.parse(raw); } catch { return false; }
  const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
  if (!exact(scope,['issued_at','expires_at','entries'])) return false;
  const now = Date.now();
  if (!Number.isSafeInteger(scope.issued_at) || !Number.isSafeInteger(scope.expires_at)
      || scope.issued_at <= 0 || scope.issued_at > now || scope.expires_at <= now
      || scope.expires_at - scope.issued_at > 3600000) return false;
  if (!Array.isArray(scope.entries) || scope.entries.length < 1 || scope.entries.length > 8) return false;
  const clients = new Set(), seen = new Set();
  let allowed = false;
  for (const entry of scope.entries) {
    if (!exact(entry,['client_record_id','job_id','session_id','stage','payment_ref'])
        || typeof entry.client_record_id !== 'string' || !/^rec[A-Za-z0-9]{14}$/.test(entry.client_record_id)
        || typeof entry.job_id !== 'string' || !/^[-\w]{1,120}$/.test(entry.job_id)
        || typeof entry.session_id !== 'string' || !/^[-\w]{1,220}$/.test(entry.session_id)
        || !['deposit','final'].includes(entry.stage)
        || typeof entry.payment_ref !== 'string' || !/^[-\w]{1,200}$/.test(entry.payment_ref)) return false;
    clients.add(entry.client_record_id);
    const key = JSON.stringify([entry.client_record_id,entry.job_id,entry.session_id,entry.stage]);
    if (clients.size > 2 || seen.has(key)) return false;
    seen.add(key);
    if (entry.client_record_id === client && entry.job_id === job && entry.session_id === sid
        && entry.stage === stage && entry.payment_ref === ref) allowed = true;
  }
  return allowed;
}

// Normally created jobs are listed only for customers who can also pay from the list.
export function ownedJobCheckoutOpen(env, client) {
  return env.OWNED_JOB_CHECKOUT_ENABLED === 'true' ||
    (typeof env.OWNED_JOB_CHECKOUT_TEST_SCOPE === 'string' && env.OWNED_JOB_CHECKOUT_TEST_SCOPE.includes('"'+client+'"'));
}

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
      !['pending','unpaid','partial','partially_paid'].includes(String(fields[sessionMoney]).toLowerCase()))
    return review;
  if (!ownedJobCheckoutEnabled(env,client,job,sid,stage,bill.ref)) return review;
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
