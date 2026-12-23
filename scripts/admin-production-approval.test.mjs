import assert from 'node:assert/strict';
import test from 'node:test';
import { adminWorkerSoloEnvironmentName, environmentName, secondReviewer, soloReviewer, verifyProductionApproval } from './admin-production-approval.mjs';

const sha = 'a'.repeat(40);
const base = {
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: sha, APPROVED_SHA: sha, APPROVAL_REF: 'owner-approved-specific-workflow',
  GITHUB_REPOSITORY: 'MMD-Prive/mmd-workers', GH_TOKEN: 'fixture-not-a-real-token',
};
const protectedEnvironment = (name = environmentName) => ({
  name, can_admins_bypass: false,
  protection_rules: [{ type: 'required_reviewers', prevent_self_review: false,
    reviewers: [{ type: 'User', reviewer: { ...soloReviewer } }] }],
});
const response = (value, status = 200) => async () => ({ status, json: async () => value });

for (const [name, override] of [
  ['push', { GITHUB_EVENT_NAME: 'push' }],
  ['pull_request', { GITHUB_EVENT_NAME: 'pull_request' }],
  ['workflow_run', { GITHUB_EVENT_NAME: 'workflow_run' }],
  ['schedule', { GITHUB_EVENT_NAME: 'schedule' }],
  ['non-main', { GITHUB_REF: 'refs/heads/feature' }],
  ['tag', { GITHUB_REF: 'refs/tags/main' }],
  ['different SHA', { APPROVED_SHA: 'b'.repeat(40) }],
  ['short SHA', { GITHUB_SHA: 'aaaaaaa', APPROVED_SHA: 'aaaaaaa' }],
  ['blank approval', { APPROVAL_REF: '  ' }],
  ['missing approval', { APPROVAL_REF: undefined }],
  ['missing token', { GH_TOKEN: undefined }],
]) test(`reject ${name} before any network request`, async () => {
  let calls = 0;
  await assert.rejects(verifyProductionApproval({ ...base, ...override }, async () => { calls++; }));
  assert.equal(calls, 0);
});

for (const status of [401, 403, 404, 429, 500]) test(`fail closed on protection HTTP ${status}`, async () => {
  await assert.rejects(verifyProductionApproval(base, response({}, status)));
});

for (const [name, change] of [
  ['unprotected environment', x => { x.protection_rules = []; }],
  ['wrong environment', x => { x.name = 'other'; }],
  ['self review still prohibited', x => { x.protection_rules[0].prevent_self_review = true; }],
  ['admin bypass', x => { x.can_admins_bypass = true; }],
  ['unknown bypass', x => { delete x.can_admins_bypass; }],
  ['no reviewers', x => { x.protection_rules[0].reviewers = []; }],
  ['ambiguous rules', x => { x.protection_rules.push(x.protection_rules[0]); }],
]) test(`reject ${name}`, async () => {
  const value = protectedEnvironment(); change(value);
  await assert.rejects(verifyProductionApproval(base, response(value)));
});

test('network and malformed response errors stop approval', async () => {
  await assert.rejects(verifyProductionApproval(base, async () => { throw new Error('offline'); }));
  await assert.rejects(verifyProductionApproval(base, async () => ({ status: 200, json: async () => { throw new Error('invalid JSON'); } })));
});

test('valid protection uses exactly one GET, with no production writes', async () => {
  let calls = 0;
  const result = await verifyProductionApproval(base, async (url, options) => {
    calls++;
    assert.equal(url, `https://api.github.com/repos/MMD-Prive/mmd-workers/environments/${environmentName}`);
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    return { status: 200, json: async () => protectedEnvironment() };
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { environment: environmentName, approved_sha: sha });
});

test('shared environment allows only Per to self-approve with no admin bypass', async () => {
  const result = await verifyProductionApproval(base, async url => {
    assert.equal(url, `https://api.github.com/repos/MMD-Prive/mmd-workers/environments/${environmentName}`);
    return { status: 200, json: async () => protectedEnvironment() };
  });
  assert.deepEqual(result, { environment: environmentName, approved_sha: sha });
});

test('admin-worker solo environment requires only Per and permits self-review', async () => {
  const env = { ...base, PRODUCTION_ENVIRONMENT_NAME: adminWorkerSoloEnvironmentName };
  const result = await verifyProductionApproval(env, async url => {
    assert.equal(url, `https://api.github.com/repos/MMD-Prive/mmd-workers/environments/${adminWorkerSoloEnvironmentName}`);
    return { status: 200, json: async () => protectedEnvironment(adminWorkerSoloEnvironmentName) };
  });
  assert.deepEqual(result, { environment: adminWorkerSoloEnvironmentName, approved_sha: sha });
});

for (const targetEnvironment of [environmentName, adminWorkerSoloEnvironmentName]) {
  for (const [name, change] of [
    ['wrong reviewer login', rule => { rule.reviewers[0].reviewer.login = 'someone-else'; }],
    ['wrong reviewer identity', rule => { rule.reviewers[0].reviewer.id = 1; }],
    ['team reviewer', rule => { rule.reviewers[0].type = 'Team'; }],
    ['multiple reviewers', rule => { rule.reviewers.push({ type: 'User', reviewer: { login: 'other', id: 2 } }); }],
    ['self-review forbidden', rule => { rule.prevent_self_review = true; }],
  ]) test(`${targetEnvironment} rejects ${name}`, async () => {
    const env = { ...base, PRODUCTION_ENVIRONMENT_NAME: targetEnvironment };
    const protection = protectedEnvironment(targetEnvironment);
    change(protection.protection_rules[0]);
    await assert.rejects(verifyProductionApproval(env, response(protection)));
  });
}

for (const targetEnvironment of [environmentName, adminWorkerSoloEnvironmentName]) {
  const check = reviewers => {
    const protection = protectedEnvironment(targetEnvironment);
    protection.protection_rules[0].reviewers = reviewers.map(reviewer => ({ type: 'User', reviewer }));
    return verifyProductionApproval({ ...base, PRODUCTION_ENVIRONMENT_NAME: targetEnvironment }, response(protection));
  };
  test(`${targetEnvironment} accepts Per with the named team account in any order`, async () => {
    await check([soloReviewer, secondReviewer]);
    await check([secondReviewer, soloReviewer]);
  });
  for (const [name, reviewers] of [
    ['team account without Per', [secondReviewer]],
    ['team account listed twice', [secondReviewer, secondReviewer]],
    ['Per listed twice', [soloReviewer, soloReviewer]],
    ['team login with another id', [soloReviewer, { ...secondReviewer, id: 1 }]],
    ['a third reviewer', [soloReviewer, secondReviewer, { login: 'other', id: 2 }]],
  ]) test(`${targetEnvironment} rejects ${name}`, async () => { await assert.rejects(check(reviewers)); });
}

test('reject unapproved environment before network request', async () => {
  let calls = 0;
  await assert.rejects(verifyProductionApproval({ ...base, PRODUCTION_ENVIRONMENT_NAME: 'other' }, async () => { calls++; }));
  assert.equal(calls, 0);
});
