import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import worker, {handle, tokenFromSearch, patchPaymentRuntime, prepareHtml, gateExternalRuntime, readBounded, BOOTSTRAP, LIFF_ID, UPSTREAM} from './index.mjs';

const runtime = await readFile(new URL('../../webflow/sigil/pay/sigil-pay-v21.js', import.meta.url), 'utf8');
const page = `<html><head></head><body><script>${runtime}</script></body></html>`;
const identityRewriter = () => ({on() { return this; }, transform(response) { return response; }});

test('recovers exact token from direct and primary LIFF state without trusting another origin', () => {
  for (const state of ['?t=abc.def-123', '/?t=abc.def-123', '/sigil/pay/?t=abc.def-123', 't=abc.def-123', '%3Ft%3Dabc.def-123']) {
    assert.equal(tokenFromSearch('?liff.state=' + encodeURIComponent(state)), 'abc.def-123');
  }
  assert.equal(tokenFromSearch('?t=direct&liff.state=%3Ft%3Dother'), 'direct');
  assert.equal(tokenFromSearch('?liff.state=' + encodeURIComponent('https://evil.example/?t=other')), '');
  assert.equal(tokenFromSearch('?liff.state=' + encodeURIComponent('https://evil.example/?x=1&t=other')), '');
  assert.equal(tokenFromSearch('?liff.state=%2F%2Fevil.example%2F%3Ft%3Dother'), '');
  assert.equal(tokenFromSearch(''), '');
});

test('runtime initializes LINE before loading the signed payment; unexpected page changes fail closed', () => {
  const patched = patchPaymentRuntime(runtime);
  new Function(patched);
  assert.match(patched, /Promise.resolve\(window.__sigilPayReady\)/);
  assert.match(patched, /if\(ready===false\)/);
  assert.match(prepareHtml(page), /data-sigil-pay-liff/);
  assert.throws(() => prepareHtml('<html><head></head></html>'), /contract_changed/);
  assert.throws(() => patchPaymentRuntime(runtime.replace('  function tokenFromUrl(){', '  function changed(){')), /contract_changed/);
});

test('bootstrap uses the published ID and leaves LINE URL parameters unchanged', async () => {
  let supplied;
  const context = {
    window: {liff: {init(config) {supplied = config; return Promise.resolve();}}},
    navigator: {userAgent: 'Line/15.0'}, location: {search: '?liff.state=%2F%3Ft%3Ddemo'},
    setTimeout, clearTimeout
  };
  runInNewContext(BOOTSTRAP.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, ''), context);
  assert.equal(await context.window.__sigilPayReady, true);
  assert.equal(supplied.liffId, LIFF_ID);
  assert.equal(context.location.search, '?liff.state=%2F%3Ft%3Ddemo');
});

test('GET serves current Webflow presentation without forwarding token or client credentials', async () => {
  let observed;
  const response = await handle(new Request('https://sigil.mmdbkk.com/sigil/pay?t=secret&liff.access_token=private', {
    headers: {cookie: 'private=yes', authorization: 'Bearer private'}
  }), async (url, options) => {
    observed = {url, options};
    return new Response(page, {headers: {'content-type': 'text/html'}});
  }, identityRewriter);
  assert.equal(response.status, 200);
  assert.equal(observed.url, UPSTREAM);
  assert.deepEqual(observed.options.headers, {accept: 'text/html'});
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(await response.text(), /data-sigil-pay-liff/);
});

test('HEAD, unsupported methods, API/renewal routes and upstream failures stay bounded', async () => {
  const upstream = async () => new Response(page, {headers: {'content-type': 'text/html'}});
  const head = await handle(new Request('https://sigil.mmdbkk.com/sigil/pay/', {method: 'HEAD'}), upstream, identityRewriter);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await handle(new Request('https://sigil.mmdbkk.com/sigil/pay', {method:'POST'}))).status, 405);
  for (const path of ['/v1/pay/slip/evidence', '/sigil/pay/renewal', '/sigil/payment']) {
    assert.equal((await handle(new Request('https://sigil.mmdbkk.com' + path))).status, 404);
  }
  assert.equal((await handle(new Request('https://sigil.mmdbkk.com/sigil/pay'), async () => new Response('bad', {status:522}))).status, 503);
  await assert.rejects(readBounded(new Response('x'.repeat(512*1024+1))), /too_large/);
});

test('Cloudflare entrypoint does not interpret env as the fetch dependency', () => {
  assert.equal(worker.fetch.length, 1);
});

// Shape of the live Webflow page since the runtime moved out of the page.
const SHA = 'a'.repeat(40);
const SRI = 'sha384-' + 'B'.repeat(64);
const SRC = `https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-workers@${SHA}/webflow/sigil/pay/sigil-pay-v21.js`;
const runtimeTag = `<script id="mmd-sigil-pay-v21-runtime" src="${SRC}" integrity="${SRI}" crossorigin="anonymous"></script>`;
const helper = '<script>const root = document.getElementById("sigil-pay-v21");</script>';
const externalPage = (tag = runtimeTag) => '<html><head></head><body><section id="sigil-pay-v21"></section>' +
  '<small>PromptPay</small> <strong data-sp21-promptpay-ref="">0</strong><div class="sp21__qr-ref">0</div>' +
  helper + tag + helper + '</body></html>';

function runGate(html, {search = '', ready = Promise.resolve(true)} = {}) {
  const code = html.match(/<script data-sigil-pay-runtime>([\s\S]*?)<\/script>/)[1];
  const nodes = {};
  const added = [];
  const replaced = [];
  const root = {
    busy: true, removeAttribute() { this.busy = false; },
    querySelector(selector) { return nodes[selector] ??= {textContent: '', hidden: null}; }
  };
  const location = {search, href: 'https://sigil.mmdbkk.com/sigil/pay' + search, reloads: 0, reload() { this.reloads++; }};
  const context = {
    window: {__sigilPayReady: ready}, location, URL, URLSearchParams,
    history: {state: null, replaceState(state, title, href) { replaced.push(href); }},
    document: {getElementById: id => id === 'sigil-pay-v21' ? root : null, createElement: () => ({}), body: {appendChild: node => added.push(node)}}
  };
  runInNewContext(code, context);
  return {added, replaced, root, location, node: name => nodes[`[data-sp21-${name}]`]};
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('external pinned runtime: page is served and helper scripts stay untouched', async () => {
  const response = await handle(new Request('https://sigil.mmdbkk.com/sigil/pay?t=secret'),
    async () => new Response(externalPage(), {headers: {'content-type': 'text/html'}}), identityRewriter);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.doesNotMatch(html, /<script id="mmd-sigil-pay-v21-runtime"/);
  assert.equal(html.split(helper).length - 1, 2);
  assert.ok(html.indexOf('data-sigil-pay-liff') < html.indexOf('data-sigil-pay-runtime'));
  assert.ok(html.indexOf('data-sigil-pay-qr') < html.indexOf('data-sigil-pay-runtime'));
  assert.doesNotMatch(html, /<strong data-sp21-promptpay-ref|<div class="sp21__qr-ref">/);
  assert.doesNotMatch(html, /secret/);
});

test('external runtime loads only after LINE is ready, unmodified and with its integrity', async () => {
  let release;
  const page = runGate(prepareHtml(externalPage()), {search: '?t=abc', ready: new Promise(resolve => { release = resolve; })});
  await settle();
  assert.equal(page.added.length, 0);
  release(true);
  await settle();
  assert.equal(page.added.length, 1);
  assert.equal(page.added[0].src, SRC);
  assert.equal(page.added[0].integrity, SRI);
  assert.equal(page.added[0].crossOrigin, 'anonymous');
  assert.deepEqual(page.replaced, []);
});

test('LIFF state with a path becomes ?t= for the runtime; a foreign origin does not', async () => {
  const line = runGate(prepareHtml(externalPage()), {search: '?liff.state=' + encodeURIComponent('/?t=abc.def-123')});
  await settle();
  assert.equal(new URL(line.replaced[0]).searchParams.get('t'), 'abc.def-123');
  assert.equal(new URL(line.replaced[0]).searchParams.get('liff.state'), '/?t=abc.def-123');
  const foreign = runGate(prepareHtml(externalPage()), {search: '?liff.state=' + encodeURIComponent('https://evil.example/?t=other')});
  await settle();
  assert.deepEqual(foreign.replaced, []);
});

test('LINE failure and a blocked runtime both show the error state instead of loading forever', async () => {
  const line = runGate(prepareHtml(externalPage()), {ready: Promise.resolve(false)});
  await settle();
  assert.equal(line.added.length, 0);
  assert.equal(line.node('error').hidden, false);
  assert.equal(line.node('loading').hidden, true);
  assert.equal(line.root.busy, false);
  const blocked = runGate(prepareHtml(externalPage()), {search: '?t=abc'});
  await settle();
  blocked.added[0].onerror();
  assert.equal(blocked.node('error').hidden, false);
  blocked.node('retry').onclick();
  assert.equal(blocked.location.reloads, 1);
});

test('any other runtime source, a missing integrity or a duplicate runtime fails closed', () => {
  assert.equal(gateExternalRuntime(page), null);
  for (const tag of [
    runtimeTag.replace('MMD-Prive/', 'someone-else/'),
    runtimeTag.replace('cdn.jsdelivr.net', 'cdn.evil.example'),
    runtimeTag.replace('@' + SHA, '@main'),
    runtimeTag.replace('sigil-pay-v21.js', 'other.js'),
    runtimeTag.replace(` integrity="${SRI}"`, ''),
    runtimeTag + runtimeTag,
    runtimeTag + `<script>${runtime}</script>`
  ]) assert.throws(() => prepareHtml(externalPage(tag)), /contract_changed/, tag.slice(0, 200));
  assert.throws(() => prepareHtml(externalPage('')), /contract_changed/);
});

test('503 logs a fixed reason code and never the signed link', async t => {
  const lines = [];
  t.mock.method(console, 'error', (...args) => lines.push(args.join(' ')));
  const request = () => new Request('https://sigil.mmdbkk.com/sigil/pay?t=secret');
  await handle(request(), async () => new Response(externalPage(''), {headers: {'content-type': 'text/html'}}), identityRewriter);
  await handle(request(), async () => { throw new Error('fetch failed for ?t=secret'); }, identityRewriter);
  assert.deepEqual(lines, ['sigil-pay-proxy 503 payment_runtime_contract_changed', 'sigil-pay-proxy 503 payment_upstream_error']);
});
