import assert from 'node:assert/strict';
import {test} from 'node:test';
import auth from '../auth-worker/src/index.js';
import fixtures from '../auth-staging-airtable-fixtures-worker/src/index.mjs';
import {personalMainAccess} from './next-lv/personal-main-access-qa.mjs';

const eligible = 'U' + 'a'.repeat(32);
const other = 'U' + 'b'.repeat(32);
const secret = 'local-test-only-resolver-secret-0001';
const url = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/personal-main/access';

async function check(subject, linkedSubject, fixtureFetch = request => fixtures.fetch(request)) {
  const authEnv = {
    MEMBER_STATUS_RESOLVER_SECRET: secret,
    AIRTABLE_API_KEY: 'local-fixture-only',
    AIRTABLE_BASE_ID: 'app_auth_staging_fixture',
    AIRTABLE_MEMBERS_LINE_USER_ID_FIELD: 'line_id',
    AIRTABLE_TABLE_MEMBERS: 'Members',
    AIRTABLE_TABLE_MEMBER_PACKAGES: 'member_packages',
    AIRTABLE_HTTP: {fetch: fixtureFetch},
  };
  const env = {
    QA_ENABLED: 'true',
    QA_PERSONAL_MAIN_CURRENT_SUBJECT: linkedSubject,
    QA_AUTH_RESOLVER_SECRET: secret,
    QA_AUTH: {fetch: (url, init) => auth.fetch(new Request(url, init), authEnv)},
  };
  const response = await personalMainAccess(new Request(url), env, async () => ({subject}));
  return [response.status, await response.json()];
}

test('only the explicitly linked verified subject resolves the current member', async () => {
  assert.deepEqual(await check(eligible, eligible), [200, {allowed:true}]);
  assert.deepEqual(await check(other, eligible), [401, {allowed:false, reason:'membership_not_linked'}]);
  assert.deepEqual(await check(eligible, undefined), [401, {allowed:false, reason:'membership_not_linked'}]);
});

test('a lookup returning a different member fails closed', async () => {
  const swapped = async request => {
    const response = await fixtures.fetch(request);
    if (!new URL(request.url).pathname.endsWith('/Members')) return response;
    const payload = await response.json();
    for (const record of payload.records) record.fields.member_id = 'MMD-STAGING-OTHER';
    return Response.json(payload);
  };
  assert.deepEqual(await check(eligible, eligible, swapped), [503, {error:'qa_profile_unavailable'}]);
});
