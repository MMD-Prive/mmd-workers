import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalMemberLiffRedirect} from '../src/liff-canonical-entry.js';

test('www CARE BACK entry redirects before rendering to the registered LINE origin', () => {
  const r = canonicalMemberLiffRedirect(new Request('https://www.mmdbkk.com/member/liff?intent=status&world=public'));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://mmdbkk.com/member/liff?intent=status&world=public');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
test('retains opaque LINE callback and nested liff.state without re-encoding', () => {
  const suffix='?code=opaque%2Bcode&state=opaque%26state&liff.state=%3Fintent%3Drenew%26world%3Dpublic#return';
  const r=canonicalMemberLiffRedirect(new Request('https://www.mmdbkk.com/member/liff'+suffix));
  assert.equal(r.headers.get('location'), 'https://mmdbkk.com/member/liff'+suffix);
});
test('apex and staging entries do not loop or leave their own environment', () => {
  for (const host of ['mmdbkk.com','member-pages-worker-staging.malemodel-bkk.workers.dev','mmd-isolated-qa-staging.malemodel-bkk.workers.dev','evil.example'])
    assert.equal(canonicalMemberLiffRedirect(new Request('https://'+host+'/member/liff')), null);
});
test('API, POST, and unrelated pages are unaffected', () => {
  for (const path of ['/member/api/liff/start','/member/liff-other','/sigil/model/dashboard'])
    assert.equal(canonicalMemberLiffRedirect(new Request('https://www.mmdbkk.com'+path)),null);
  assert.equal(canonicalMemberLiffRedirect(new Request('https://www.mmdbkk.com/member/liff',{method:'POST'})),null);
});
test('HEAD and trailing slash use the same canonical endpoint', () => {
  const r=canonicalMemberLiffRedirect(new Request('https://www.mmdbkk.com/member/liff/?intent=renew',{method:'HEAD'}));
  assert.equal(r.headers.get('location'),'https://mmdbkk.com/member/liff/?intent=renew');
});
