import { withRenewalTracking } from './renewal-tracking-qa.mjs';

const stages = new Set(['received', 'review', 'complete']);

// Local release preparation only. The normal entry and deployment manifest do
// not import this file. A future staging release must supply an approved map
// keyed by verified QA account keys; nothing is selected via request input.
export function prepareRenewalPreview(entry, { enabled = false, cases = [] } = {}) {
  if (enabled !== true) return entry;
  if (!Array.isArray(cases) || cases.length < 1 || cases.length > 3) {
    throw new Error('renewal QA requires a bounded account allowlist');
  }
  const allowed = new Map();
  for (const { account, stage } of cases) {
    if (typeof account !== 'string' || !/^[a-f0-9]{64}$/.test(account)
      || !stages.has(stage) || allowed.has(account)) throw new Error('invalid renewal QA case');
    allowed.set(account, stage);
  }
  return withRenewalTracking(entry, async account => {
    const stage = allowed.get(account);
    if (!stage) return null;
    const link = { member: account, ref: 'qa-renewal-fixture', payment: 'qa-payment-fixture' };
    return {
      ...link, fixture: true,
      evidence: { ...link, status: stage === 'complete' ? 'verified' : 'received' },
      result: stage === 'received' ? null : {
        ...link, status: stage === 'complete' ? 'paid' : 'pending_review', verified: stage === 'complete',
      },
      entitlement: stage === 'complete'
        ? { ...link, status: 'materialized', expiresOn: '2030-12-31' } : null,
    };
  });
}
