import { formulaValue } from './lib/payment-primitives.js';
import { liffPaidPackage } from '../shared/liff-signup-package.mjs';

const clean = value => String(value ?? '').trim();
const code = value => clean(value).toLowerCase();
const ids = value => Array.isArray(value) ? value.map(v => clean(typeof v === 'string' ? v : v?.id)).filter(Boolean) : [];

// Bookkeeping only: canonical Payment and Proof are the authority. This never
// settles money, grants membership, or changes the LIFF business state.
export async function syncLiffProofProjection(env, proof) {
  const fields = proof?.fields || {};
  const ref = clean(fields.payment_ref);
  if (!proof?.id || !ref) return { status: 'not_applicable' };
  try {
    const { payments, renewals, proofs } = projectionTables(env);
    const request = projectionRequest(env);
    const paymentRows = (await request(payments, '', {}, `{Payment Reference}='${formulaValue(ref)}'`)).records;
    if (paymentRows.length !== 1) throw Error('liff_projection_payment_ambiguous');
    const payment = paymentRows[0];
    const pf = payment.fields || {};
    if (code(pf.payment_stage) !== 'membership') return { status: 'not_applicable' };
    const session = clean(pf.session_id);
    if (!session) throw Error('liff_projection_session_missing');
    const rows = (await request(renewals, '', {}, `OR({renewal_session_id}='${formulaValue(session)}',{payment_intent_session_id}='${formulaValue(session)}')`)).records;
    if (!rows.length) return { status: 'not_applicable' };
    if (rows.length !== 1) throw Error('liff_projection_session_ambiguous');
    const renewal = rows[0];
    const rf = renewal.fields || {};
    if (['blocked', 'cancelled', 'revoked', 'suspended'].includes(code(rf.renewal_flow_status))) throw Error('liff_projection_session_blocked');
    const packageCode = code(liffPaidPackage(rf));
    if (!packageCode || packageCode !== code(pf['Package Code'])) throw Error('liff_projection_package_mismatch');
    const amount = Number(pf.Amount);
    if (!(amount > 0) || Number(fields.amount_thb) !== amount || Number(rf.renewal_amount_thb) !== amount) throw Error('liff_projection_amount_mismatch');
    const linkedPayments = ids(fields.payment);
    const linkedRenewals = ids(fields['MMD — LIFF Renewal Sessions']);
    if (linkedPayments.some(id => id !== payment.id) || linkedRenewals.some(id => id !== renewal.id)) throw Error('liff_projection_proof_link_conflict');
    const paid = code(pf['Payment Status']) === 'paid' && code(pf['Verification Status']) === 'verified' && code(fields.status) === 'verified';
    if (['rejected', 'blocked', 'revoked'].includes(code(fields.status))) throw Error('liff_projection_proof_blocked');
    // The reciprocal Payment Proof field is maintained by Airtable. Never
    // replace its array here: concurrent uploads could otherwise lose a link.
    await request(proofs, proof.id, { method: 'PATCH', body: JSON.stringify({ fields: { payment: [payment.id], 'MMD — LIFF Renewal Sessions': [renewal.id] } }) });
    const projection = {};
    if (!rf.proof_uploaded_at) projection.proof_uploaded_at = proof.createdTime || fields.created_at || new Date().toISOString();
    if (paid && !rf.verified_at) projection.verified_at = fields.verified_at || new Date().toISOString();
    if (Object.keys(projection).length) await request(renewals, renewal.id, { method: 'PATCH', body: JSON.stringify({ fields: projection }) });
    return { status: 'linked', verified: paid, renewal_record_id: renewal.id };
  } catch (error) {
    // The proof or payment may already be saved. Report repair work without
    // telling the customer their successful evidence upload failed.
    return { status: 'review_required', reason: clean(error.message), retry_on_replay: true };
  }
}

function projectionRequest(env) {
  const base = clean(env.AIRTABLE_BASE_ID);
  const token = clean(env.AIRTABLE_API_KEY);
  if (!base || !token) throw Error('airtable_not_ready');
  return async function request(table, record = '', init = {}, formula = '') {
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(base)}/${encodeURIComponent(table)}${record ? '/' + encodeURIComponent(record) : ''}`);
    if (formula) { url.searchParams.set('filterByFormula', formula); url.searchParams.set('pageSize', '100'); }
    const req = new Request(url, { ...init, signal: AbortSignal.timeout(8000), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
    const data = await response.json();
    if (!response.ok) throw Error(`airtable_${response.status}`);
    if (formula && (data.offset || !Array.isArray(data.records))) throw Error('liff_projection_candidates_incomplete');
    return data;
  };
}
const projectionTables = env => ({
  payments: env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || 'tblWGGJJOx5eBvBZJ',
  renewals: env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS_ID || env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS || 'tblXjQFwo0A2cHseh',
  proofs: env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || env.AIRTABLE_TABLE_PAYMENT_PROOFS || 'tblfJfM4Sqag9zrLi',
  members: env.AIRTABLE_TABLE_MEMBERS_ID || env.AIRTABLE_TABLE_MEMBERS || 'tblgWc5VRon5o8Mhk',
  entitlements: env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || 'tblNImdF9PKAxhXGi',
});


const SIGNUP_PACKAGES = new Set(['mmd_member', 'elite', 'standard', 'premium']);
const PENDING_SIGNUP = new Set(['renewal_pending_payment', 'payment_proof_uploaded', 'renewal_pending_review', 'renewal_verified']);
const only = (values, id) => ids(values).length === 1 && ids(values)[0] === id;
const timestamp = value => Number.isFinite(Date.parse(clean(value))) ? new Date(value).toISOString() : '';
function entitlementPackage(ef) {
  if (code(ef.capability) === 'public_member' && code(ef.entitlement_level) === 'public' && !code(ef.package_code)) {
    return code(ef.target_package_label) === 'mmd member' ? 'mmd_member'
      : code(ef.target_package_label) === 'elite membership' ? 'elite' : '';
  }
  if (code(ef.package_code) === 'standard' && code(ef.capability) === 'private_standard' && code(ef.entitlement_level) === 'standard_basic') return 'standard';
  if (code(ef.package_code) === 'premium' && code(ef.capability) === 'private_premium' && code(ef.entitlement_level) === 'premium') return 'premium';
  return '';
}

// A post-approval projection only. The exact verified payment, verified proof,
// existing entitlement and member are read back; the only possible write is
// to the original LIFF signup session. Never replay payment or create rights.
// Default dry-run makes historical reconciliation safe to inspect.
export async function syncLiffSignupMaterialization(env, input = {}) {
  const ref = clean(input.payment_ref);
  const proofId = clean(input.proof_record_id);
  const entitlementId = clean(input.entitlement_record_id);
  const renewalId = clean(input.renewal_record_id);
  const dryRun = input.dry_run !== false;
  if (!ref || !proofId || !entitlementId || !renewalId) return { status: 'not_applicable' };
  try {
    const table = projectionTables(env), request = projectionRequest(env);
    const payments = (await request(table.payments, '', {}, `{Payment Reference}='${formulaValue(ref)}'`)).records;
    if (payments.length !== 1) throw Error('liff_materialization_payment_ambiguous');
    const payment = payments[0], pf = payment.fields || {};
    const pkg = code(pf['Package Code']), session = clean(pf.session_id), amount = Number(pf.Amount);
    if (code(pf.payment_stage) !== 'membership' || !SIGNUP_PACKAGES.has(pkg)) return { status: 'not_applicable' };
    if (code(pf['Payment Status']) !== 'paid' || code(pf['Verification Status']) !== 'verified' || code(pf['Payment Intent Status']) !== 'confirmed') throw Error('liff_materialization_payment_not_confirmed');
    if (!session || !Number.isFinite(amount) || amount <= 0) throw Error('liff_materialization_payment_context');
    const [sessions, proof, entitlements] = await Promise.all([
      request(table.renewals, '', {}, `OR({renewal_session_id}='${formulaValue(session)}',{payment_intent_session_id}='${formulaValue(session)}')`),
      request(table.proofs, proofId),
      request(table.entitlements, '', {}, `{payment_ref}='${formulaValue(ref)}'`),
    ]);
    if (sessions.records.length !== 1 || sessions.records[0].id !== renewalId) throw Error('liff_materialization_session_ambiguous');
    if (entitlements.records.length !== 1 || entitlements.records[0].id !== entitlementId) throw Error('liff_materialization_entitlement_ambiguous');
    const renewal = sessions.records[0], rf = renewal.fields || {}, ef = entitlements.records[0].fields || {}, sf = proof.fields || {};
    if (code(rf.liff_intent) !== 'signup') return { status: 'not_applicable' };
    if (code(liffPaidPackage(rf)) !== pkg || Number(rf.renewal_amount_thb) !== amount) throw Error('liff_materialization_session_mismatch');
    if (['manual_review', 'blocked'].includes(code(rf.hype_decision_status))) throw Error('liff_materialization_session_held');
    if (proof.id !== proofId || clean(sf.payment_ref) !== ref || code(sf.status) !== 'verified' || Number(sf.amount_thb) !== amount || !only(sf.payment, payment.id) || !only(sf['MMD — LIFF Renewal Sessions'], renewalId) || !ids(rf['Payment Proof']).includes(proofId)) throw Error('liff_materialization_proof_mismatch');
    if (clean(ef.payment_ref) !== ref || entitlementPackage(ef) !== pkg || !['active','expiring_soon'].includes(code(ef.member_status)) || !['active','expiring_soon'].includes(code(ef.member_lifecycle_status)) || code(ef.access_status) !== 'active' || !timestamp(ef.expire_at)) throw Error('liff_materialization_entitlement_mismatch');
    const memberIds = ids(pf.Member), line = clean(rf.line_user_id);
    if (memberIds.length !== 1 || !/^U[0-9a-f]{32}$/i.test(line) || clean(ef.line_user_id) !== line || !clean(ef.member_id)) throw Error('liff_materialization_member_mismatch');
    const memberRows = await request(table.members, '', {}, `{line_id}='${formulaValue(line)}'`);
    const member = memberRows.records[0], mf = member?.fields || {};
    if (memberRows.records.length !== 1 || member?.id !== memberIds[0] || clean(mf.line_id) !== line || clean(mf.member_id) !== clean(ef.member_id) || code(mf['Membership Status']) !== 'active') throw Error('liff_materialization_member_mismatch');
    const memberEntitlements = ids(mf['MMD — Member Entitlements']);
    if (!only(ef.member, member.id) || !memberEntitlements.includes(entitlementId)) throw Error('liff_materialization_member_entitlement_missing');
    const originalTime = timestamp(entitlements.records[0].createdTime || ef.created_at);
    if (!originalTime || !timestamp(rf.verified_at || sf.verified_at)) throw Error('liff_materialization_timestamp_missing');
    const desired = { renewal_flow_status: 'materialized', 'Member Entitlement': [entitlementId], materialized_at: originalTime };
    // Do not replace an existing or conflicting result; read again immediately
    // before the write and require the same immutable identity/order state.
    const fresh = (await request(table.renewals, renewalId)).fields || {};
    const match = clean(fresh.line_user_id) === line && code(fresh.liff_intent) === 'signup' && clean(fresh.renewal_session_id) === clean(rf.renewal_session_id) && clean(fresh.payment_intent_session_id) === clean(rf.payment_intent_session_id) && code(liffPaidPackage(fresh)) === pkg && Number(fresh.renewal_amount_thb) === amount && ids(fresh['Payment Proof']).includes(proofId) && !['manual_review','blocked'].includes(code(fresh.hype_decision_status));
    if (!match) throw Error('liff_materialization_session_changed');
    if (code(fresh.renewal_flow_status) === 'materialized') {
      if (only(fresh['Member Entitlement'], entitlementId) && timestamp(fresh.materialized_at)) return { status: 'materialized', duplicate: true, renewal_record_id: renewalId };
      throw Error('liff_materialization_existing_conflict');
    }
    if (!PENDING_SIGNUP.has(code(fresh.renewal_flow_status)) || ids(fresh['Member Entitlement']).length || clean(fresh.materialized_at)) throw Error('liff_materialization_session_not_pending');
    if (dryRun) return { status: 'ready', dry_run: true, renewal_record_id: renewalId, fields: desired };
    await request(table.renewals, renewalId, { method: 'PATCH', body: JSON.stringify({ fields: desired }) });
    const saved = (await request(table.renewals, renewalId)).fields || {};
    if (code(saved.renewal_flow_status) !== 'materialized' || !only(saved['Member Entitlement'], entitlementId) || timestamp(saved.materialized_at) !== originalTime) throw Error('liff_materialization_readback_failed');
    return { status: 'materialized', duplicate: false, renewal_record_id: renewalId };
  } catch (error) {
    return { status: 'review_required', reason: clean(error.message), retry_on_replay: true };
  }
}
