import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const patch = JSON.parse(readFileSync(new URL('./sigil-patch.json', import.meta.url), 'utf8'));
const digest = source => createHash('sha256').update(source).digest('hex');

// Offline exact-artifact composition. This function never fetches or deploys.
export function composeSigilMediaConsent(source) {
  assert.equal(typeof source, 'string');
  assert.equal(digest(source), patch.baseline_sha256, 'SIGIL baseline drift');
  assert.equal(digest(patch.before), patch.before_sha256, 'before patch drift');
  assert.equal(digest(patch.after), patch.after_sha256, 'after patch drift');
  const at = source.indexOf(patch.before);
  assert.ok(at >= 0 && source.indexOf(patch.before, at + 1) < 0, 'unique function anchor required');
  const candidate = source.slice(0, at) + patch.after + source.slice(at + patch.before.length);
  assert.equal(digest(candidate), patch.candidate_sha256, 'candidate drift');
  assert.equal(candidate.slice(0, at) + patch.before + candidate.slice(at + patch.after.length), source, 'inverse mismatch');
  return candidate;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 4, 'Usage: node compose-sigil.mjs BASELINE OUTPUT');
  const result = composeSigilMediaConsent(readFileSync(process.argv[2], 'utf8'));
  writeFileSync(process.argv[3], result);
  console.log(JSON.stringify({ worker: 'sigil-booking-worker', sha256: digest(result), bytes: Buffer.byteLength(result) }));
}
