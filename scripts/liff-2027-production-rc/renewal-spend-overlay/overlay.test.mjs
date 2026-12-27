import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {overlay} from './apply-renewal-spend-overlay.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('overlay files match their recorded hashes', () => {
  for (const m of manifest.modules) assert.equal(sha256(readFileSync(join(here, 'files', m.name))), m.after_sha256, m.name);
});

test('renewal-offer.js in the overlay is the merged main source', () => {
  const main = readFileSync(join(here, '../../../member-pages-worker/src/renewal-offer.js'));
  assert.equal(sha256(readFileSync(join(here, 'files/member-pages-worker/src/renewal-offer.js'))), sha256(main));
});

test('the overlay refuses an input that is not the recorded Production module', () => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  for (const m of manifest.modules) {
    mkdirSync(dirname(join(dir, m.name)), {recursive: true});
    writeFileSync(join(dir, m.name), 'not production');
  }
  assert.throws(() => overlay(dir, join(dir, 'out')), /Refusing to apply the overlay/);
});
