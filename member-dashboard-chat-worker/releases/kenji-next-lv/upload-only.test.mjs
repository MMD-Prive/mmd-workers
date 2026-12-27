import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cloudflareRequest, inheritLiveBindings, checkReadback, paths, run } from './upload-only.mjs';
import { pins } from './validate.mjs';

const inactive = '747a4e20-e2c0-4774-bb6b-4d88eab9b28a';
const fixture = {
  id: pins.id,
  bindings: [
    { name: 'EXAMPLE_SECRET', type: 'secret_text' },
    { name: 'EXAMPLE_SERVICE', type: 'service', service: 'sample-worker' },
    { name: 'EXAMPLE_PLAIN', type: 'plain_text', text: 'sample' },
    { name: 'EXAMPLE_BUCKET', type: 'r2_bucket', bucket_name: 'sample-bucket' },
    { name: 'EXAMPLE_NAMESPACE', type: 'durable_object_namespace', namespace_id: 'fixture' },
  ],
};

test('all binding types inherit from the exact active version by name, without values', () => {
  const inherited = inheritLiveBindings(fixture);
  assert.equal(inherited.length, fixture.bindings.length);
  for (const base of fixture.bindings) {
    assert.deepEqual(inherited.find(b => b.name === base.name), { name: base.name, type: 'inherit', version_id: pins.id });
  }
  assert.throws(() => inheritLiveBindings({ ...fixture, id: inactive }), /binding source/);
  assert.throws(() => inheritLiveBindings({ ...fixture, bindings: [fixture.bindings[0], fixture.bindings[0]] }), /Duplicate/);
});

test('the only writable endpoint creates an inactive version, with no latest fallback', async () => {
  const calls = [];
  const fake = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success: true, result: { id: inactive } }));
  };
  const reads = cloudflareRequest('synthetic-token', fake);
  await reads(paths.artifact(pins.id));
  await assert.rejects(reads(paths.upload, { method: 'POST', payload: { bindings: inheritLiveBindings(fixture) } }), /outside/);
  const write = cloudflareRequest('synthetic-token', fake, true);
  const payload = { bindings: inheritLiveBindings(fixture) };
  await assert.rejects(write(paths.upload.replace('false', 'true'), { method: 'POST', payload }), /outside/);
  await assert.rejects(write(paths.deployments, { method: 'POST', payload }), /outside/);
  await assert.rejects(write(paths.settings, { method: 'PATCH', payload }), /outside/);
  await assert.rejects(write(paths.upload, { method: 'POST', payload: { bindings: [{ name: 'X', type: 'inherit', version_id: inactive }] } }), /outside/);
  await write(paths.upload, { method: 'POST', payload });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(new URL(calls[1].url).searchParams.get('deploy'), 'false');
  assert.deepEqual(JSON.parse(calls[1].options.body), payload);
});

test('a production traffic change stops the operation before artifact reads or upload', async () => {
  const called = [];
  const request = async (path, options) => {
    called.push([path, options]);
    return { deployments: [{ id: pins.deployment, versions: [{ version_id: inactive, percentage: 100 }] }] };
  };
  await assert.rejects(run({ request, upload: true }), assert.AssertionError);
  assert.deepEqual(called, [[paths.deployments, undefined]]);
});

const entry = 'guide-notification-entry.js';
const module = (name, content, content_type = 'application/javascript+module') => ({
  name, content_type, content_base64: Buffer.from(content).toString('base64'),
});
const expected = {
  main_module: entry,
  compatibility_date: '2026-07-02',
  compatibility_flags: [],
  usage_model: 'standard',
  bindings: inheritLiveBindings(fixture),
  annotations: { 'workers/message': 'candidate receipt' },
  modules: [
    module(entry, 'export default {};'),
    module(entry + '.map', '{"version":3,"names":[],"mappings":""}', 'application/source-map'),
  ],
};

test('readback accepts only exact JS and equivalent full source maps, without a preview URL', () => {
  const uploaded = {
    ...expected, urls: [],
    modules: [expected.modules[0], module(entry + '.map', '{ "mappings": "", "names": [], "version": 3 }', 'application/source-map')],
  };
  assert.deepEqual(checkReadback(expected, uploaded), { exactModules: 1, canonicalSourceMaps: 1 });
  assert.throws(() => checkReadback(expected, { ...uploaded, urls: ['https://preview.invalid'] }), /routable URLs/);
  assert.throws(() => checkReadback(expected, { ...uploaded, compatibility_flags: ['nodejs_compat'] }), /runtime settings/);
  assert.throws(() => checkReadback(expected, { ...uploaded, modules: [module(entry, 'different module'), uploaded.modules[1]] }), /entry.js/);
  assert.throws(() => checkReadback(expected, { ...uploaded, modules: [uploaded.modules[0], module(entry + '.map', '{"version":3,"names":[],"mappings":"AAAA"}', 'application/source-map')] }), /entry.js.map/);
});

test('workflow separates offline checks from owner-approved inactive version creation', () => {
  const yaml = readFileSync(new URL('../../../.github/workflows/kenji-next-lv-pinned-upload.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(yaml, /^\s+(push|schedule|workflow_run):/m);
  assert.match(yaml, /upload_approved:[\s\S]*?default: false/);
  assert.match(yaml, /needs\.owner-approval\.result == 'success'/);
  assert.match(yaml, /environment: mmd-production-mutation/);
  assert.match(yaml, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(yaml, /node upload-only\.mjs --upload/);
});
