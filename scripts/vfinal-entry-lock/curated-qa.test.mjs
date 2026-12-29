import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseline, release, composeCuratedEntry, patchAccess, patchEntry } from './curated-qa.mjs';

test('Curated QA patch requires the exact staging version, V Final pin and source hashes', () => {
  const pin = JSON.parse(readFileSync(new URL('../../my-mmd-vfinal-origin/release.json', import.meta.url)));
  assert.equal(release, pin.release);
  const target = {worker:'mmd-isolated-qa-staging', version:baseline, releaseId:release, modules:{}};
  for (const key of ['worker','version','releaseId'])
    assert.throws(() => composeCuratedEntry({...target,[key]:'wrong'}), /Wrong QA/);
  assert.throws(() => composeCuratedEntry(target), /module drift/);
});

// Exercise the actual inserted branch with a synthetic session and directory, never a live binding.
const fixture = `
const verifiedHomeAccount = (request,env) => env.fresh;
const readQaDirectory = (env,account,view) => env.read(view);
export async function stageAccess(request, env, membershipView = false, mark = null, startLoad = null, gallery = false) {
    const account = env.account;
    return await readQaDirectory(env, account, membershipView, mark, startLoad, gallery);
}
export async function route(r,e) {
    const access = await stageAccess(r,e);
    if (access.status !== 200) return access.status;
    try {
      const account = await verifiedHomeAccount(r,e);
      let audience;
      if (access.privateMember) {
        audience='sigil';
      } else {
        // Keep the primary Home within the QA directory. A membership alias never changes its audience.
        const local = await stageAccess(r,e,true);
        audience = local.status===200 && local.standard && local.subject===account?.subject ? 'public' : null;
      }
      return audience;
    } catch { return 503; }
}
`;
const {route,stageAccess} = await import('data:text/javascript,' + encodeURIComponent(patchEntry(patchAccess(fixture))));
const account = {fixtureId:'qa-private-line-fixture',subject:'a',accountKey:'k'};
const valid = {...account,status:200,standard:true,privateMember:true};
const transient = {status:503,step:'member-read'};

function directory(results, fresh = account) {
  const views = [];
  return {account,fresh,views,read(view) {
    views.push(view);
    return results[views.length - 1];
  }};
}

test('one verified read enters Curated despite the private membership alias', async () => {
  const env = directory([valid]);
  assert.equal(await route({},env),'public');
  assert.deepEqual(env.views,[true]);
});

test('private and non-entry reads keep the original directory mode', async () => {
  const env = directory([{status:200,privateMember:true}]);
  env.account = {...account,fixtureId:'qa-private-line-second-fixture'};
  assert.equal(await route({},env),'sigil');
  assert.deepEqual(env.views,[false]);
  const other = directory([valid]);
  assert.equal(await stageAccess({},other),valid);
  assert.deepEqual(other.views,[false]);
});

test('deny wrong owner, invalid alias or denied access without retry', async () => {
  for (const result of [{...valid,subject:'b'},{...valid,accountKey:'other'},{...valid,standard:false},{status:403}]) {
    const env = directory([result]);
    assert.equal(await route({},env),403);
    assert.equal(env.views.length,1);
  }
});

test('one bounded retry requires the same live owner and fixture', async () => {
  await Promise.all([
    [valid,account,'public',2], [transient,account,503,2], [valid,null,403,1],
    ...['subject','accountKey','fixtureId'].map(key => [valid,{...account,[key]:'other'},403,1]),
  ].map(async ([second,fresh,expected,count]) => {
    const env = directory([transient,second],fresh);
    assert.equal(await route({},env),expected);
    assert.equal(env.views.length,count);
  }));
});
