import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {build, checkBindings, checkImports} from './scripts/build-artifact.mjs';

const manifest = JSON.parse(readFileSync(new URL('./artifact.json', import.meta.url), 'utf8'));

test('git builds the recorded 167-module staging Worker with entry3250.mjs as main', () => {
  const {modules, main} = build();
  assert.equal(modules, 167);
  assert.equal(main, 'entry3250.mjs');
  assert.equal(new Set(manifest.modules.map(module => module.name)).size, 167);
  const entry = readFileSync(new URL('./dist/entry3250.mjs', import.meta.url), 'utf8');
  assert.equal((entry.match(/^export default /mg) || []).length, 1, 'one default export');
  assert.match(entry, /export \{ VFinalCuratedQaAuthority \} from "\.\/vfinal-qa-authority\.mjs";/);
  assert.match(entry, /export \{BookingQa, CreateJobQa, ModelJobQa\} from '\.\/entrypoints\.mjs'/);
  assert.match(entry, /export \{PrivateBookingOwnerQa, PrivateBookingModelQa\} from '\.\/private-handoff\/private-binding\.mjs'/);
});

test('every import in the built Worker resolves inside the module set', () => {
  build();
  assert.deepEqual(checkImports(), []);
});

test('deploy guard: wrangler.toml must declare every service, R2 and KV binding and keep dashboard vars', () => {
  const {services, r2, kv} = manifest.bindings;
  const declare = names => names.map(name => `binding = "${name}"`).join('\n');
  assert.deepEqual(checkBindings(`keep_vars = true\n${declare([...services, ...r2, ...kv])}`), {missing: [], keepVars: true, ok: true});
  assert.equal(checkBindings(declare([...services, ...r2, ...kv])).ok, false, 'keep_vars missing');
  assert.deepEqual(checkBindings(`keep_vars = true\n${declare(['QA_AUTH', 'QA_STORAGE'])}`).missing,
    [...services, ...r2, ...kv].filter(name => !['QA_AUTH', 'QA_STORAGE'].includes(name)));
  const toml = readFileSync(new URL('./wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^main = "dist\/entry3250\.mjs"$/m);
  assert.match(toml, /^no_bundle = true$/m);
  assert.match(toml, /^workers_dev = true$/m, 'staging is served on workers.dev');
  assert.deepEqual(checkBindings(toml), {missing: [], keepVars: true, ok: true}, 'wrangler.toml carries every required binding');
  assert.deepEqual(Object.keys(manifest.bindings.optional).filter(key => !key.startsWith('$')), [
    'MY_MMD_VFINAL_STAGING_ORIGIN', 'MY_MMD_VFINAL_STAGING_RELEASE', 'PRIVATE_BOOKING_QA', 'LIFF_IDENTITY_KV',
  ]);
});

test('the module set is the byte-exact 0636379f live export pinned in #4015', () => {
  const digest = x => createHash('sha256').update(x).digest('hex');
  const lines = manifest.modules.map(m => m.name + ' ' + digest(readFileSync(new URL('./' + m.source, import.meta.url)))).sort();
  assert.equal(manifest.recordedFrom.version, '0636379f-a53d-487d-a310-8215b95762a1');
  assert.equal(digest(lines.join('\n')), '7c47b94aaf266418ff44d42813bbad9f1cbb6b5e7fef4a3f26c9c908fcd94ada');
});
