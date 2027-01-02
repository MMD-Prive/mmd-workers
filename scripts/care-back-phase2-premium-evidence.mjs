import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fields, iso } from '../shared/care-back-payment-evidence.mjs';
import { createHash } from 'node:crypto';
import { planWithFingerprint } from '../shared/care-back-premium-plan.mjs';
export function previewCanonicalPremium90(snapshot, options) {
  return planWithFingerprint(snapshot, options, (input, finish) => finish(createHash('sha256').update(input).digest('hex')));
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
