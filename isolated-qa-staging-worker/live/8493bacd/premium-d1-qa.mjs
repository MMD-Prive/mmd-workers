import {checkoutPremiumOffer} from './premium-official-verify-sandbox.mjs';
import {CAMPAIGN, FINAL_CALL_START_MS, PHASE2_CONFIRMED_BEFORE_MS as cutoff} from './scripts/care-back-phase2-premium-preview.mjs';

const bonusMs = 90 * 86400000;
// The existing QA-only confirmation path uses the immutable audit. Never
// reinterpret an old boundary fixture as a new approval on replay.
const grantSql = `INSERT INTO qa_grant_history(member_id,campaign,audit_id,receipt_id,entitlement_id,revision_before,expiry_before_ms,expiry_after_ms)
SELECT e.member_id,?,a.id,?,e.id,e.revision,e.expire_ms,e.expire_ms+?
FROM qa_verify_audits a JOIN qa_entitlements e ON e.id=a.entitlement_id AND e.member_id=a.member_id
WHERE a.id=? AND a.member_id=? AND a.payment_ref=? AND a.entitlement_id=? AND a.approved=1
  AND a.confirmed_ms=? AND a.confirmed_ms>=? AND a.confirmed_ms<? AND e.revision=1
ON CONFLICT(member_id,campaign) DO NOTHING`;

const readSql = `SELECT a.id AS audit_id,a.confirmed_ms,e.id,e.expire_ms,e.revision,
  g.receipt_id,g.audit_id AS grant_audit,g.entitlement_id AS grant_term,g.member_id AS grant_owner,
  g.revision_before,g.expiry_before_ms,g.expiry_after_ms
FROM qa_entitlements e JOIN qa_verify_audits a
  ON a.entitlement_id=e.id AND a.member_id=e.member_id AND a.approved=1
LEFT JOIN qa_grant_history g ON g.campaign=? AND
  (g.member_id=e.member_id OR g.audit_id=a.id OR g.entitlement_id=e.id)
WHERE e.id=? AND e.member_id=? AND a.payment_ref=? AND a.id=?`;
const iso = value => new Date(value).toISOString();

export function premiumD1Qa(db, accountKey, record, afterCutoff) {
  const checkoutOffer = checkoutPremiumOffer(record);
  if (!db || !checkoutOffer || !/^[a-f0-9]{64}$/.test(accountKey || '') ||
      typeof afterCutoff !== 'boolean' || !Number.isSafeInteger(cutoff)) return null;
  const ref = record.ref;
  const member = (afterCutoff ? 'qa-after-' : 'qa-before-') + accountKey;
  const confirmedAt = cutoff - (afterCutoff ? 0 : 1);
  const auditId = 'QA-VERIFY-' + ref.slice(3);
  const receiptId = 'QA-GRANT-' + ref.slice(3);

  // MY STATUS does not run confirmation or write a replay record.
  async function status() {
    const {results} = await db.prepare(readSql).bind(CAMPAIGN,ref,member,ref,auditId).all();
    if (results?.length !== 1) return null;
    const [row] = results;
    if (!Number.isSafeInteger(row.confirmed_ms) || !Number.isSafeInteger(row.expire_ms)) return null;
    const granted = row.receipt_id !== null;
    if (granted) {
      if (row.grant_owner !== member || row.grant_term !== ref || row.grant_audit !== auditId ||
          row.receipt_id !== receiptId || row.revision_before !== 1 || row.revision !== 2 ||
          row.expiry_after_ms !== row.expire_ms || row.expiry_after_ms - row.expiry_before_ms !== bonusMs ||
          afterCutoff || row.confirmed_ms < FINAL_CALL_START_MS || row.confirmed_ms >= cutoff) return null;
    } else if (row.revision !== 1) return null;
    return {checkoutOffer,
      audit:{id:row.audit_id,paymentRef:ref,entitlementId:row.id,confirmedAt:row.confirmed_ms},
      term:{id:row.id,baseExpiry:iso(row.expiry_before_ms ?? row.expire_ms),effectiveExpiry:iso(row.expire_ms)},
      grant:granted ? {id:row.receipt_id,days:90} : null,revision:row.revision};
  }

  async function confirm() {
    const expiry = new Date(cutoff - 60000);
    expiry.setUTCFullYear(expiry.getUTCFullYear()+2);
    await db.batch([
      db.prepare('INSERT INTO qa_entitlements VALUES (?,?,?,1) ON CONFLICT DO NOTHING')
        .bind(ref,member,+expiry),
      db.prepare(`INSERT INTO qa_verify_audits
        SELECT ?,?,?,?, ?,1 FROM qa_entitlements WHERE id=? AND member_id=?
        ON CONFLICT DO NOTHING`).bind(auditId,ref,ref,member,confirmedAt,ref,member),
      db.prepare(grantSql).bind(CAMPAIGN,receiptId,bonusMs,auditId,member,ref,ref,confirmedAt,FINAL_CALL_START_MS,cutoff)
    ]);
    const result = await status();
    if (!result || (afterCutoff ? result.grant : !result.grant)) return null;
    return result;
  }
  return {status,confirm};
}
