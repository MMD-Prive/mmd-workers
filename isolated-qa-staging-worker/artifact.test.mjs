import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build, checkBindings, checkImports} from './scripts/build-artifact.mjs';

const manifest = JSON.parse(readFileSync(new URL('./artifact.json', import.meta.url), 'utf8'));

test('git builds the recorded 67-module staging Worker with entry3250.mjs as main', () => {
  const {modules, main} = build();
  assert.equal(modules, 67);
  assert.equal(main, 'entry3250.mjs');
  assert.equal(new Set(manifest.modules.map(module => module.name)).size, 67);
  const entry = readFileSync(new URL('./dist/entry3250.mjs', import.meta.url), 'utf8');
  assert.match(entry, /export default \{async fetch\(/);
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
