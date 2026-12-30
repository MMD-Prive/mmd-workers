import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TARGET as URGENT } from './admin-line-signup-approval-release.mjs';
import { editStage, STAGES } from './admin-read-fields-overlay.mjs';
import { main, OUTSIDE, readRequest, sourceReady, STAGE } from './admin-read-fields-release.mjs';

const VERSION = '11111111-1111-4111-8111-111111111111', DEPLOYMENT = '22222222-2222-4222-8222-222222222222';
const env = { RELEASE_STAGE: 'phase1', EXPECTED_VERSION: VERSION, EXPECTED_DEPLOYMENT: DEPLOYMENT };

test('the stages run in order, each from the reviewed result before it', () => {
  assert.deepEqual(Object.keys(STAGE), ['phase1', 'two-models', 'read-fields']);
  assert.deepEqual(Object.keys(STAGES), Object.keys(STAGE));
  assert.equal(STAGE['read-fields'].from, STAGE.phase1.to);
  assert.equal(STAGE['two-models'].from, STAGE.phase1.to);
  assert.equal(OUTSIDE.phase1, URGENT.edited);
  for (const value of Object.values(OUTSIDE)) assert.match(value, /^[a-f0-9]{64}$/);
  assert.throws(() => editStage('other', ''), /unknown stage/);
});

test('a request names the active version, and read-fields needs the owner confirmation', async () => {
  assert.deepEqual(readRequest(env), { stage: 'phase1', version: VERSION, deployment: DEPLOYMENT, active: '' });
  for (const change of [{ RELEASE_STAGE: 'x' }, { EXPECTED_VERSION: '' }, { EXPECTED_DEPLOYMENT: 'latest' }, { EXPECTED_VERSION: URGENT.version }, { ACTIVE_SHA256: 'latest' }]) assert.throws(() => readRequest({ ...env, ...change }));
  for (const value of [undefined, 'false']) assert.throws(() => readRequest({ ...env, RELEASE_STAGE: 'read-fields', OLD_LEVELS_CONFIRMED: value }), /owner must confirm/);
  assert.equal(readRequest({ ...env, RELEASE_STAGE: 'read-fields', OLD_LEVELS_CONFIRMED: 'true' }).stage, 'read-fields');
  assert.throws(() => readRequest({ ...env, RELEASE_STAGE: 'two-models' }), /payments-worker and the member pages first/);
  assert.equal(readRequest({ ...env, RELEASE_STAGE: 'two-models', TWO_MODEL_SERVICES_RELEASED: 'true' }).stage, 'two-models');
  await assert.rejects(main({}));
  await assert.rejects(main({ ...env, PRODUCTION_APPROVED: 'false' }));
});

test('read-fields waits for the source change', () => {
  const old = 'import { parsePerRenameDateSuffix } from "./per-rename-date-suffix.js";';
  assert.deepEqual([sourceReady('phase1', old), sourceReady('read-fields', old), sourceReady('read-fields', '')], [true, false, true]);
});

test('the workflow is manual, owner approved and hands over every input', () => {
  const text = readFileSync(new URL('../.github/workflows/deploy-admin-read-fields-code-only.yml', import.meta.url), 'utf8');
  assert.match(text, /^  workflow_dispatch:/m);
  assert.match(text, /inputs\.production_approved == true/);
  assert.match(text, /environment: mmd-production-mutation/);
  for (const [name, input] of [['RELEASE_STAGE', 'stage'], ['OLD_LEVELS_CONFIRMED', 'old_levels_confirmed'], ['EXPECTED_VERSION', 'expected_version'], ['TWO_MODEL_SERVICES_RELEASED', 'two_model_services_released'], ['ACTIVE_SHA256', 'active_sha256'], ['EXPECTED_DEPLOYMENT', 'expected_deployment']])
    assert.ok(text.includes(`${name}: \${{ inputs.${input} }}`), name);
  assert.match(text, /node scripts\/admin-read-fields-release\.mjs --execute-approved/);
  assert.equal((text.match(/secrets\.[A-Z_]+/g) || []).filter(s => s !== 'secrets.CLOUDFLARE_API_TOKEN').length, 0);
});
