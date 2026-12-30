// Local only. Keep the full v459 entry (including #3955) as an immutable module.
import { createHash } from 'node:crypto';

export function composePremium90({ versionId, name, source }) {
  if (versionId !== 'a97f18d9-1c49-4eac-8ff2-5986e0f9ebba' ||
      name !== 'index.session-paid-projection-wrapper.js' ||
      !Buffer.isBuffer(source) || source.length !== 1014425 ||
      createHash('sha256').update(source).digest('hex') !==
        '66d79cd72e008e52d0d0982c8b78ca79eca0995d9abea04f6fc69b9111967b48')
    throw new Error('payments_v459_baseline_mismatch');
  return Buffer.concat([source, Buffer.from(
    "\nexport { Premium90Renewals, Premium90Ledger } from './care-back-premium90-rpc.mjs';\n"
  )]);
}
