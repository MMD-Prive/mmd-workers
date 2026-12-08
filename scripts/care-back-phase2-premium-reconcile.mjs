import { previewCanonicalPremium90 } from './care-back-phase2-premium-evidence.mjs';

// Internal rehearsal entry point. The caller must supply a complete server-owned
// snapshot, reconciled grant history, and the current durable term revision.
export function reconcileCanonicalPremium90(
  authority, snapshot, { memberId, asOf, grantState, expectedRevision } = {},
) {
  const plan = previewCanonicalPremium90(snapshot, { memberId, asOf, grantState });
  if (plan.status !== 'preview') return plan;
  return authority.apply({ member: memberId, expectedRevision, plan });
}
