// Local only. Keep the full v461 entry (including #3955, #3974 and #3976) as an immutable module.
import { createHash } from 'node:crypto';

export function composePremium90({ versionId, name, source }) {
  if (versionId !== '44f5e598-16c1-4409-8e1a-bcb9747efd10' ||
      name !== 'index.session-paid-projection-wrapper.js' ||
      !Buffer.isBuffer(source) || source.length !== 1015563 ||
      createHash('sha256').update(source).digest('hex') !==
        '4aa5e45a42d4b341175324eaf3759ce1df3e660cc44572b5543adf06b57cb6f2')
    throw new Error('payments_v461_baseline_mismatch');
  return Buffer.concat([source, Buffer.from(
    "\nexport { Premium90Renewals, Premium90Ledger } from './care-back-premium90-rpc.mjs';\n"
  )]);
}
