// Read-only adapter for server-owned Airtable snapshots. No network and no writes.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolveMemberEntitlements } from '../auth-worker/src/member-entitlement-resolver.js';
import { previewPremium90 } from './care-back-phase2-premium-preview.mjs';

import { review, iso, fields, norm, ref, matches, one, sessionAction, sessionRefs, linkExactly, provided, evidenceFor } from '../shared/care-back-payment-evidence.mjs';

// grantState is deliberately a separate repository-owned input. Absence or applied
// must be explicitly proven by that repository, not inferred from the expiry or an
// empty export. There is intentionally no production ledger adapter in this PR.
export function previewCanonicalPremium90(snapshot, { memberId, asOf, grantState } = {}) {
  if (!['members','payments','proofs','renewals','entitlements','audits'].every(k => Array.isArray(snapshot?.[k])) ||
      snapshot.complete !== true || !Number.isFinite(iso(asOf))) return review('incomplete_authoritative_snapshot');
  if (typeof memberId !== 'string' || !memberId) return review('canonical_member_missing');
  const member = one(snapshot.members,f => f.member_id === memberId);
  if (!member?.id) return review('canonical_member_not_unique');
  const mf = fields(member);
  const line = mf.line_id || mf.line_user_id;
  if (!line || !one(snapshot.members,f => (f.line_id || f.line_user_id) === line)) return review('member_line_identity_not_unique');
  const rows = matches(snapshot.entitlements,f => f.member_id === memberId);
  const resolved = resolveMemberEntitlements(rows, { now: iso(asOf) });
  if (resolved.member_blocked || ['blocked','suspended','revoked'].includes(norm(mf['Membership Status'] || mf.status))) return { status:'skip', reason:'membership_not_adjustable' };
  if (['vip','svip','blackcard','black_card'].includes(norm(mf['Membership Tier'] || mf.tier)) ||
      resolved.access.protected_allowlist_required) return { status:'skip', reason:'membership_not_adjustable' };
  const ownSessions = new Set(matches(snapshot.renewals,f => f.line_user_id === line && sessionAction(f)).flatMap(r => sessionRefs(fields(r))));
  const candidates = matches(snapshot.payments,p => ownSessions.has(p.session_id || p['Session ID']) &&
    norm(p['Payment Status']) === 'paid' && norm(p['Verification Status']) === 'verified' &&
    norm(p.payment_stage || p.payment_type || p.stage) === 'membership' &&
    norm(p.package_code || p['Package Code'] || p.package) === 'premium');
  const evidence = [];
  const paidTermEvidence = new Map();
  let needsReview = false;
  for (const p of candidates) {
    if (!one(snapshot.payments, f => ref(f) === ref(fields(p)))) return review('payment_reference_not_unique');
    const outcome = evidenceFor(p,snapshot,member,iso(asOf));
    if (outcome.status === 'conflict') return review(outcome.reason);
    if (outcome.status === 'verified_term') {
      if (outcome.qualifies) evidence.push(outcome.evidence);
      else if (outcome.timingUncertain) needsReview = true;
      paidTermEvidence.set(outcome.evidence.paymentRef, outcome);
    }
    else if (outcome.status === 'review') needsReview = true;
  }
  if (!evidence.length) return needsReview
    ? review('original_confirmation_not_proven_by_cutoff')
    : { status:'skip', reason:'no_qualifying_premium_payment' };
  const current = ['active','expiring_soon'];
  const premium = resolved.entitlements
    .filter(e => e.capability === 'private_premium' &&
      [...current,'pending','grace','expired'].includes(e.lifecycle))
    .sort((a,b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const canonicalRow = e => one(rows,f => f.entitlement_id === e.entitlement_id);
  const paidLink = (r, paidRef) => {
    const proven = paidTermEvidence.get(paidRef);
    const f = fields(r);
    if (!proven || !r?.id || !paidRef || !linkExactly(f.member,member.id) ||
        !one(snapshot.entitlements, (_, candidate) => candidate.id === r.id) ||
        one(snapshot.entitlements, v => ref(v) === paidRef)?.id !== r.id) return false;
    if (provided(proven.paidTermLinks) &&
        (!Array.isArray(proven.paidTermLinks) || proven.paidTermLinks.length)) {
      return linkExactly(proven.paidTermLinks,r.id);
    }
    return f.source_ref === 'payment:' + paidRef && f.line_user_id === line &&
      proven.canonicalTermReceipts.length === 1 &&
      proven.canonicalTermReceipts[0] === JSON.stringify([iso(f.start_at),iso(f.expire_at)]);
  };
  const liveStart = premium.findIndex(e => current.includes(e.lifecycle));
  if (liveStart < 0) return review('canonical_expiry_not_unique');

  // An approved payment is not proof its earned term was written. Anchor every
  // qualifying payment to an exact, unique canonical Premium entitlement.
  // Include an earned historical term past handoff when it still connects to
  // today's paid chain; never substitute the current (possibly pre-renewal) row.
  let start = premium.findIndex(e => [...current,'pending'].includes(e.lifecycle));
  for (const qualifying of evidence) {
    const paidRef = qualifying.paymentRef;
    const matches = premium.map((e,i) => ({ i, r:canonicalRow(e) }))
      .filter(({r}) => r && ref(fields(r)) === paidRef && paidLink(r,paidRef));
    if (matches.length !== 1) return review('qualifying_earned_term_not_proven');
    start = Math.min(start,matches[0].i);
  }
  const chain = premium.slice(start);
  for (let k=0;k<chain.length;k++) {
    const e=chain[k], r=canonicalRow(e);
    if (!r?.id || !linkExactly(fields(r).member,member.id)) return review('canonical_entitlement_member_link_missing');
    if (!Number.isFinite(iso(e.start_at)) || !Number.isFinite(iso(e.expire_at)) ||
        iso(e.expire_at) <= iso(e.start_at) ||
        (k > 0 && iso(e.start_at) !== iso(chain[k-1].expire_at))) {
      return review('paid_term_chain_not_contiguous');
    }
    if (k > 0 && !paidLink(r,ref(fields(r)))) return review('paid_successor_not_proven');
  }
  const terminal=chain.at(-1);
  if (!terminal || ![...current,'pending'].includes(terminal.lifecycle)) return review('canonical_expiry_not_unique');
  // A diagnostic fingerprint only; do not use it as a storage CAS.
  const fingerprint = createHash('sha256').update(JSON.stringify(chain.map(e => [canonicalRow(e).id,e.entitlement_id,e.start_at,e.expire_at]))).digest('hex');
  const plan = previewPremium90({ memberId, memberState:'premium', grantState, evidence,
    entitlement:{id:terminal.entitlement_id, memberId, tier:'premium', uniqueCurrentTerm:true,
      expireAt:terminal.expire_at, revision:fingerprint} });
  return plan;
}

// Local-only aggregate mode. Export provenance/completeness must be checked by
// the operator; unknown grant state is forced and no PII is printed to stdout.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const snapshot = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const asOf = process.argv[3];
    if (!snapshot.complete || !Number.isFinite(iso(asOf))) throw new Error('incomplete snapshot');
    const counts = {};
    for (const memberId of new Set(snapshot.members.map(m => fields(m).member_id).filter(Boolean))) {
      const plan = previewCanonicalPremium90(snapshot,{ memberId,asOf,grantState:'unknown' });
      const bucket = plan.reason || plan.status;
      counts[bucket] = (counts[bucket] || 0) + 1;
    }
    process.stdout.write(JSON.stringify({ mode:'offline_read_only_unknown_grant_state', counts }) + '\n');
  } catch { process.stderr.write('Preview unavailable: check restricted snapshot shape and as-of time.\n'); process.exitCode = 1; }
}
