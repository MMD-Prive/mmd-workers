import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { composeMemberFlushGateway, MEMBER_FLUSH_GATEWAY_BASELINES } from '../../../scripts/member-flush-profile-link/gateway-compose.mjs';
import { composeVerifyReturn } from './verify-return.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const baseline = Object.fromEntries(Object.keys(MEMBER_FLUSH_GATEWAY_BASELINES).map(name =>
  [name, read('../../../scripts/member-flush-profile-link/baseline/' + name)]));
const page = 'kenji-locked-page.mjs';
const selector = 'my-mmd-home-return.mjs';
const shell = 'liff-home-return-shell.mjs';
const base = new Map(Object.entries({...composeMemberFlushGateway(baseline), [page]: read(page)}));
const next = composeVerifyReturn(base);
const dir = mkdtempSync(join(tmpdir(), 'kenji-return-'));
after(() => rmSync(dir, {recursive:true, force:true}));
for (const name of [page, selector, shell]) writeFileSync(join(dir, name), next.get(name));
writeFileSync(join(dir, 'member-locale.mjs'), 'export const localeCss="", localeScript=()=>"";');
writeFileSync(join(dir, 'member-flush-presentation.mjs'), 'export const memberFlushReturnTarget=()=>"";');
const load = name => import(pathToFileURL(join(dir, name)));
const {kenjiLockedPage} = await load(page);
const {myMmdProfileReturnTarget: target, isMyMmdHomeLiffRequest: accepts} = await load(selector);
const {renderLiffHomeReturnShell: render} = await load(shell);
const origin = 'https://mmdbkk.com';
const href = kenjiLockedPage('verify').match(/class="primary" href="([^"]+)"/)[1].replaceAll('&amp;', '&');
const entry = new Request(origin + href);
const html = await render(entry, true).text();
const path = '/member/kenji';

test('Kenji links survive www to apex, retry in LINE, nested state and LINE callback', () => {
  for (const host of [origin, 'https://www.mmdbkk.com']) {
    const request = new Request(host + href);
    assert.ok(accepts(request, true));
    assert.equal(target(request, true), path);
  }
  const retry = new URL(html.match(/id="mmd-home-mini-app" href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
  assert.equal(retry.searchParams.get('return_to'), path);
  for (const key of ['liff.state','liff_state']) {
    const nested = new Request(origin + '/member/liff?' + key + '=' + encodeURIComponent('/' + retry.search));
    assert.equal(target(nested, true), path);
  }
  assert.equal(target(new Request(entry.url + '&code=test&state=test&liffRedirectUri=' + encodeURIComponent(entry.url)), true), path);
});

test('reject ambiguous, non-home and external destinations, keep generic Verify unchanged', async () => {
  assert.equal(target(entry, false), '');
  for (const extra of ['&return_to=/member/kenji','&campaign=care_back','&view=account','&liff.state=' + encodeURIComponent('/?return_to=/my-mmd/entry')]) {
    assert.equal(target(new Request(entry.url + extra), true), '');
  }
  for (const value of ['//example.org','https://example.org','/member/kenji?next=x','/member/kenji#x','/member/kenji/']) {
    assert.equal(accepts(new Request(origin + '/member/liff?intent=status&return_to=' + encodeURIComponent(value)), true), false);
  }
  assert.doesNotMatch(await render(new Request(origin + '/member/liff?intent=status'), true).text(), /member%2Fkenji|\/member\/kenji/);
});

async function simulate({loggedIn=true, ok=true, cancelled=false}={}) {
  const moves = [], logins = [], calls = [];
  const url = new URL(entry.url + (cancelled ? '&error=cancelled&state=x' : ''));
  const body = await render(new Request(url), true).text();
  const code = body.match(/<script nonce="[^"]+">(const config = [\s\S]*?)<\/script>/)[1];
  await runInNewContext(code + '\nverify()', {
    URL, AbortController, setTimeout, clearTimeout,
    document:{getElementById:()=>({addEventListener(){}})},
    window:{addEventListener(){},location:{href:url.href,origin,replace:x=>moves.push(x)},
      liff:{init:async()=>{}, isInClient:()=>true, isLoggedIn:()=>loggedIn,
        login:({redirectUri})=>logins.push(redirectUri),getIDToken:()=>'synthetic'}},
    fetch:async endpoint=>{calls.push(endpoint);return Response.json({ok},{status:ok?200:401});},
  });
  return {moves,logins,calls};
}

test('SDK login keeps Kenji and only successful server verification navigates', async () => {
  assert.deepEqual(await simulate({loggedIn:false}), {moves:[],logins:[entry.url],calls:[]});
  assert.deepEqual(await simulate({cancelled:true}), {moves:[],logins:[],calls:[]});
  for (const ok of [false,true]) assert.deepEqual(await simulate({ok}),
    {moves:ok?[path]:[],logins:[],calls:['/member/api/liff/start']});
});

test('only three modules change and drift blocks composition', () => {
  assert.deepEqual([...next.keys()].filter(n=>next.get(n)!==base.get(n)).sort(), [page,selector,shell].sort());
  for (const name of [page,selector,shell]) assert.throws(()=>composeVerifyReturn(new Map(base).set(name,'changed')), /Unexpected baseline/);
});
