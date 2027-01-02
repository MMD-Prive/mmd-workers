// Server-owned evidence only. No account-wide denylist or duration heuristic.
// QA-P08 predates explicit tagging. Match its audited manual Premium window
// at millisecond precision, including snapshots normalized to ISO strings.
export function isTemporaryQa(row) {
  const f = row?.fields ?? row ?? {};
  if (row?.eventReview?.type === "temporary_qa_access") return true;
  if (f.access_purpose === 'temporary_qa' || f.source === 'temporary_qa' ||
      f.temporary_qa === true || f.type === 'temporary_qa_access') return true;
  return f.source === 'manual' &&
    (f.package_code === 'premium' || f.capability === 'private_premium') &&
    Date.parse(f.start_at) === Date.parse('2026-12-01T23:00:50.567Z') &&
    Date.parse(f.expire_at) === Date.parse('2026-12-02T01:00:50.567Z');
}

// Unrelated paid rows may coexist with QA. Never remove reversal, block,
// nonpayment or conflicting receipt evidence to manufacture eligibility.
export function paidCandidateSnapshot(snapshot) {
  if (!Array.isArray(snapshot?.entitlements)) return null;
  const excluded = snapshot.entitlements.filter(isTemporaryQa);
  if (!excluded.length) return snapshot;
  const keep = snapshot.entitlements.filter(row => !isTemporaryQa(row));
  for (const row of excluded) {
    const f = row?.fields ?? row;
    if (f.payment_ref || [f.member_status,f.member_lifecycle_status,f.access_status]
        .some(s=>/blocked|suspended|revoked|cancelled|refunded|reversed/i.test(s)) ||
        keep.some(r => (row.id && r?.id === row.id) ||
          (f.entitlement_id && r?.fields?.entitlement_id === f.entitlement_id))) return null;
  }
  return keep.length ? {...snapshot,entitlements:keep} : null;
}
