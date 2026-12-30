// Named RPC only: admin's existing PREMIUM90_RENEWALS after a successful audit.
// No fetch route, payment write, bootstrap, or implicit grant-history reset.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { approvalSnapshotReader } from '../shared/care-back-renewal-source.mjs';
import { premium90Digest as digest } from '../shared/premium90-digest.mjs';
import { iso, one, ref, linkExactly, norm, sessionRefs } from '../shared/care-back-payment-evidence.mjs';
import { createPremium90Authority, PREMIUM90_CAMPAIGN } from './care-back-premium90-authority.mjs';
import { verifiedRenewalService } from './care-back-verified-renewal.mjs';

const review = () => ({ status: 'review' });
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s);

// Private deployment input, never supplied by the caller. A non-match is NOT
// proof of absence: a reconciled account is still required even for review.
async function historyAllowsCheck(env, snapshot) {
  const raw = env.PREMIUM90_HOLDS;
  if (typeof raw !== 'string' || !raw || await digest(raw) !== env.PREMIUM90_HOLDS_SHA256) return false;
  const index = JSON.parse(raw);
  if (index.campaign !== PREMIUM90_CAMPAIGN || index.mode !== 'deny_only' || index.coverageComplete !== false ||
      !Array.isArray(index.holds) || !index.holds.length) return false;
  const held = new Set();
  for (const row of index.holds) {
    if (!['legacy_plus90','linked_member_incomplete_history','renewal_missing_session'].includes(row.reason) ||
        !Array.isArray(row.hashes) || row.hashes.length !== 4 ||
        !row.hashes.every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))) return false;
    for (const h of row.hashes) {
      if (held.has(h)) return false;
      held.add(h);
    }
  }
  const match = async (kind, id) => id && held.has(await digest(PREMIUM90_CAMPAIGN + ':' + kind + ':' + id));
  const account = snapshot.members[0];
  if (await match('member', account.fields.member_id) || await match('record', account.id)) return false;
  for (const {fields:f} of snapshot.entitlements)
    if (await match('term', f.entitlement_id) || await match('payment', ref(f))) return false;
  for (const {fields:f} of snapshot.payments)
    if (await match('payment', ref(f))) return false;
  return true;
}

// Admin stores a projection. Bind its audit to one paid row, proof, LIFF
// session and entitlement. Never synthesize IDs into the immutable receipt.
function matchesSource(snapshot, audit, paymentRef) {
  const before = JSON.parse(audit['Before JSON']);
  const after = JSON.parse(audit['After JSON']);
  const receipt = after?.membership_write_through;
  const account = snapshot.members[0];
  const term = one(snapshot.entitlements, f => ref(f) === paymentRef);
  const paid = one(snapshot.payments, f => ref(f) === paymentRef);
  const proof = one(snapshot.proofs, f => ref(f) === paymentRef && norm(f.status) === 'verified');
  if (!receipt || !term?.id || !paid?.id || !proof?.id || !account.id ||
      before.payment_ref !== paymentRef || after.payment_ref !== paymentRef ||
      before.proof_record_id !== proof.id || !key(paid.fields.session_id) ||
      after.session_id !== paid.fields.session_id) return false;
  const session = one(snapshot.renewals, f => sessionRefs(f).includes(after.session_id));
  const f = term.fields;
  if (!session?.id || !linkExactly(proof.fields['MMD — LIFF Renewal Sessions'], session.id) ||
      !linkExactly(proof.fields.payment, paid.id) || !linkExactly(proof.fields.member, account.id) ||
      !linkExactly(paid.fields.Member, account.id) || !linkExactly(f.member, account.id) ||
      f.member_id !== account.fields.member_id || !key(f.entitlement_id) ||
      one(snapshot.entitlements, t => t.entitlement_id === f.entitlement_id)?.id !== term.id ||
      f.benefit_reversed_at || iso(receipt.start_at) !== iso(f.start_at) ||
      iso(receipt.expire_at) !== iso(f.expire_at)) return false;
  const ids = {member_id:f.member_id, entitlement_id:f.entitlement_id, entitlement_record_id:term.id};
  const keys = Object.keys(ids);
  if (keys.some(k => Object.hasOwn(receipt,k)) && !keys.every(k => receipt[k] === ids[k])) return false;
  // Same two routes as the canonical planner. An explicit bad link never falls back.
  const links = session.fields['Member Entitlement'];
  if (links != null && !(Array.isArray(links) && links.length === 0)) return linkExactly(links,term.id);
  return f.source_ref === 'payment:' + paymentRef && !!account.fields.line_id &&
    f.line_user_id === account.fields.line_id;
}
function enabled(env, input) {
  const start = iso(env.PREMIUM90_ACTIVATED_AT);
  return env.PREMIUM90_MODE === 'review_only' && env.PREMIUM90_ENABLED === 'false' &&
    Number.isFinite(start) && start <= Date.now() &&
    key(input?.eventId) && input.eventId.startsWith('mmdpr_') && key(input.paymentRef) &&
    Object.keys(input).length === 2;
}

export class Premium90Renewals extends WorkerEntrypoint {
  async settleRenewal(input) {
    const env = this.env;
    if (!enabled(env, input) || !env.PREMIUM90_LEDGER) return review();
    try {
      const snapshot = await approvalSnapshotReader(env)(input);
      const member = snapshot?.members?.[0]?.fields?.member_id;
      if (!snapshot?.complete || snapshot.members.length !== 1 || !key(member)) return review();
      // Only this private binding passes a server-read snapshot, never the client.
      const ledger = env.PREMIUM90_LEDGER.getByName(member);
      const result = await ledger.settleVerified(input, snapshot);
      return result?.status === 'already_applied'
        ? { status: result.status } : review();
    } catch {
      return review();
    }
  }
}

export class Premium90Ledger extends DurableObject {
  async settleVerified(input, snapshot) {
    if (!enabled(this.env, input) || snapshot?.complete !== true || snapshot.members?.length !== 1)
      return review();
    const member = snapshot.members[0]?.fields?.member_id;
    if (!key(member) || this.ctx.id.name !== member) return review();
    const audits = snapshot.audits?.filter(row => row.fields?.['Event ID'] === input.eventId);
    const reviewed = iso(audits?.[0]?.fields?.['Created At (ISO)']);
    if (audits?.length !== 1 || !Number.isFinite(reviewed) || reviewed > Date.now()) return review();
    let paymentHash, eventHash;
    try {
      if (!await historyAllowsCheck(this.env,snapshot) ||
          !matchesSource(snapshot,audits[0].fields,input.paymentRef)) return review();
      [paymentHash,eventHash] = await Promise.all([
        digest(PREMIUM90_CAMPAIGN + ':payment:' + input.paymentRef),
        digest(PREMIUM90_CAMPAIGN + ':event:' + input.eventId)
      ]);
    } catch { return review(); }
    // The verifier gets no grant capability. A valid plan can only reserve
    // one private review slot; neither the expiry nor grant receipt is written.
    const storage = this.ctx.storage;
    const {read} = createPremium90Authority(storage);
    const authority = {
      read,
      apply: ({member: account, expectedRevision, plan}) => storage.transactionSync(() => {
        if (account !== member || plan?.action !== 'renewal' || plan.tier !== 'premium' ||
            plan.days !== 90 || plan.grantKey !== PREMIUM90_CAMPAIGN + ':' + member) return review();
        const current = storage.sql.exec(
          'SELECT 1 FROM premium90_terms WHERE member=? AND revision=? AND entitlement=? AND source_fingerprint=? AND expiry=? AND eligibility=? AND grant_history_complete=1 AND NOT EXISTS (SELECT 1 FROM premium90_grants WHERE member=? AND campaign=?)',
          member, expectedRevision, plan.entitlementId, plan.expectedRevision, plan.before,
          'premium', member, PREMIUM90_CAMPAIGN).toArray();
        if (current.length !== 1) return review();
        storage.sql.exec(`CREATE TABLE IF NOT EXISTS premium90_manual_review (
          campaign TEXT PRIMARY KEY, payment_hash TEXT NOT NULL, event_hash TEXT NOT NULL,
          revision INTEGER NOT NULL, state TEXT NOT NULL CHECK(state='pending_review'))`);
        storage.sql.exec(`INSERT INTO premium90_manual_review VALUES(?,?,?,?,'pending_review')
          ON CONFLICT(campaign) DO NOTHING`, PREMIUM90_CAMPAIGN,
          paymentHash, eventHash, expectedRevision);
        return review();
      }),
    };
    return verifiedRenewalService({
      authority, activatedAt: this.env.PREMIUM90_ACTIVATED_AT,
      loadSnapshot: async () => snapshot,
    }).settleRenewal(input);
  }
}
