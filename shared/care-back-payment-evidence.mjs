// Pure payment evidence checks shared by the offline reconciler and LIFF reader.
import {premium90Window, PHASE2_CONFIRMED_BEFORE_MS} from '../scripts/care-back-phase2-premium-preview.mjs';

const END = PHASE2_CONFIRMED_BEFORE_MS;
const review = reason => ({ status: 'review', reason });
function iso(s) {
  if (typeof s !== 'string') return NaN;
  const m = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(s);
  if (!m) return NaN;
  const day = new Date(m[1] + 'T00:00:00Z');
  return Number.isFinite(+day) && day.toISOString().slice(0, 10) === m[1] ? Date.parse(s) : NaN;
}
const fields = r => r?.fields ?? {};
const norm = value => {
  const s = typeof value === 'object' && value ? value.name : value;
  return typeof s === 'string' ? s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_') : '';
};
function paidLowerBound(payment, proof) {
  const canonical = payment['Payment Date'] || payment.paid_at;
  const exact = iso(canonical);
  if (Number.isFinite(exact)) return exact;
  // Airtable Payment Date and proof paid_at are date-only. Require both verified
  // sources to agree. Bangkok day start is earlier than UTC day start, so use
  // that only as a lower bound. Never use it as a confirmation timestamp.
  if (typeof canonical !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(canonical) ||
      proof.paid_at !== canonical) return NaN;
  return iso(canonical + 'T00:00:00+07:00');
}
const ref = f => f.payment_ref || f['Payment Reference'] || f.transaction_ref;
const matches = (rows, pred) => rows.filter(r => pred(fields(r),r));
const one = (rows, pred) => { const r = matches(rows,pred); return r.length === 1 ? r[0] : null; };
function parse(s) {
  try { const x = JSON.parse(s); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch { return {}; }
}
function linkExactly(ids, id) { return Array.isArray(ids) && ids.length === 1 && ids[0] === id; }
// Signup and renewal both persist their server-verified LIFF intent in this table.
const sessionAction = f => ({ renew:'renewal', signup:'signup' })[norm(f.liff_intent)];
const sessionRefs = f => [f.renewal_session_id, f.payment_intent_session_id].filter(Boolean);
const provided = value => value != null && !(typeof value === 'string' && !value.trim());
function amountSatang(value) {
  if (!['number','string'].includes(typeof value)) return NaN;
  if (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return NaN;
  const amount = Number(value);
  const satang = Math.round(amount * 100);
  return satang > 0 && Number.isSafeInteger(satang) && Math.abs(amount * 100 - satang) < 1e-8 ? satang : NaN;
}
function consistentAmounts(...amounts) {
  const known = amounts.filter(provided).map(amountSatang);
  return known.every(Number.isFinite) && new Set(known).size <= 1;
}

function evidenceFor(payment, snapshot, member, asOf) {
  const p = fields(payment);
  const key = ref(p);
  const session = p.session_id || p['Session ID'];
  const m = fields(member);
  if (!key || !session || !m.member_id || !member.id) return review('payment_identity_incomplete');
  const renew = one(snapshot.renewals, f => sessionRefs(f).includes(session));
  if (!renew) return review('renewal_session_not_unique');
  const rf = fields(renew);
  const action = sessionAction(rf);
  if (!action || norm(rf.requested_package || rf.package_code) !== 'premium' ||
      rf.line_user_id !== (m.line_id || m.line_user_id) ||
      !rf.line_user_id || !renew.id ||
      ['rejected','cancelled','canceled','blocked','suspended','revoked'].includes(norm(rf.renewal_flow_status))) {
    return review('liff_member_or_package_mismatch');
  }
  const proof = one(snapshot.proofs,f => ref(f) === key && norm(f.status) === 'verified');
  if (snapshot.proofs.some(r => ref(fields(r)) === key &&
      ['reversed','refunded','chargeback'].includes(norm(fields(r).status)))) {
    return { status:'conflict', reason:'premium_payment_reversal_in_review' };
  }
  if (!proof || !proof.id || !linkExactly(fields(proof)['MMD — LIFF Renewal Sessions'],renew.id) ||
      !linkExactly(fields(proof).member,member.id)) return review('verified_proof_link_not_unique');
  const pf = fields(proof);
  const links = pf.payment;
  // Older snapshots may omit the reciprocal projection. Its absence does not
  // prove linkage, but a populated link must identify the canonical row only.
  if (provided(links) && (!Array.isArray(links) || (links.length &&
      (!payment.id || !linkExactly(links.map(link => typeof link === 'string' ? link : link?.id),payment.id) ||
       !one(snapshot.payments, (_, row) => row.id === payment.id))))) {
    return { status:'conflict', reason:'verified_proof_payment_link_conflict' };
  }
  if (!consistentAmounts(p.Amount,pf.amount_thb,rf.renewal_amount_thb)) {
    return { status:'conflict', reason:'verified_renewal_amount_conflict' };
  }
  const paidAt = paidLowerBound(p,pf);
  // Paid time is a lower bound only; the successful journal is the upper bound.
  // A day alone or an audit after cutoff never proves on-time verification.
  if (!Number.isFinite(paidAt)) return review('payment_lower_bound_unproven');
  const events = snapshot.audits.flatMap(a => {
    const f = fields(a);
    const before = parse(f['Before JSON']);
    const after = parse(f['After JSON']);
    const at = iso(f['Created At (ISO)']);
    if (f.Action !== 'payment_review_decision' || f.Target !== 'payment_proof' ||
        norm(f.Result) !== 'success' || f.Reason !== 'approve' || !String(f['Event ID'] || '').startsWith('mmdpr_') ||
        !String(f['Source Ref'] || '').startsWith('payment-review:') ||
        before.proof_record_id !== proof.id || before.payment_ref !== key || after.payment_ref !== key ||
        before.payment_stage !== 'membership' || after.payment_stage !== 'membership' ||
        after.authority !== 'payments-worker' || after.money_truth_changed !== true ||
        (before.renewal_session_id && !sessionRefs(rf).includes(before.renewal_session_id)) ||
        !sessionRefs(rf).includes(after.session_id) ||
        !Number.isFinite(at) || at < paidAt || at > asOf) return [];
    return [{ at, receipt:after.membership_write_through }];
  });
  if (events.length === 0) return paidAt >= END
    ? { status:'skip', reason:'payment_after_campaign' }
    : review('original_confirmation_not_proven_by_cutoff');
  const upperBound = Math.min(...events.map(e => e.at));
  // Standard write-through need not project the reciprocal LIFF term link.
  // Only a matching, durable materialization receipt for this audited signup
  // or renewal may replace an absent projection; never override a bad link.
  const receipts = events.flatMap(({receipt}) => {
    if (receipt?.status !== 'materialized' || receipt?.action !== action || receipt?.package_code !== 'premium' ||
        receipt?.capability !== 'private_premium' || receipt?.manual_reconciliation_required === true ||
        !Number.isFinite(iso(receipt.start_at)) || !Number.isFinite(iso(receipt.expire_at))) return [];
    return [JSON.stringify([iso(receipt.start_at),iso(receipt.expire_at)])];
  });
  const window = premium90Window({ action, paidLowerBoundMs:paidAt, confirmedUpperBoundMs:upperBound });
  return { status:'verified_term', qualifies:window === 'qualified', timingUncertain:window === 'review',
    paidTermLinks:rf['Member Entitlement'], canonicalTermReceipts:[...new Set(receipts)], evidence:{ memberId:m.member_id, paymentRef:key, action, tier:'premium',
    disposition:'confirmed', authoritative:true, provenPaidLowerBoundAt:new Date(paidAt).toISOString(),
    earliestProvenConfirmedAt:new Date(upperBound).toISOString() } };
}

export { review, iso, fields, norm, ref, matches, one, sessionAction, sessionRefs, linkExactly, provided, evidenceFor };
