// Existing fictional owned-job fixture, replayed through all three actual
// deployed-form Worker default exports. No live data or outbound requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(process.argv[2] || '.owned-job-3552-release');
const sourceRoot = path.resolve(import.meta.dirname, '../..');
const require = createRequire(path.join(sourceRoot, 'package.json'));
const { parse } = require('acorn');
const sha = value => createHash('sha256').update(value).digest('hex');
const expected = {
  'payments-worker': ['index.session-paid-projection-wrapper.js', '05c5f0de01ab575fee8576767ed1d6e20c2955e8c5e151c0902f960a7040d243', 'payments'],
  'member-pages-worker': ['model-console-live-entrypoint.js', 'fe74f9c36aaa0c802f993f24eeea3bf2f4692f30ae62229bf675069a9e4e971b', 'member'],
  'member-dashboard-chat-worker': ['guide-notification-entry.js', '0003353bff9aceb6558f7d8d512918a4e44a83b22c585ca8c108e072b7975dee', 'gateway'],
};
let deniedExternal = 0;
const noNetwork = async () => { deniedExternal++; throw Error('External requests prohibited'); };
const originalFetch = globalThis.fetch;
globalThis.fetch = noNetwork;
const manifests = [];
async function loadWorker(worker) {
  const [main, hash, short] = expected[worker];
  const folder = path.join(root, 'artifacts', worker);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'artifacts', short + '-module-manifest.json')));
  const sources = new Map();
  for (const row of manifest) {
    const bytes = fs.readFileSync(path.join(folder, row.name));
    assert.equal(sha(bytes), row.sha256, worker + '/' + row.name);
    if (/\.(?:js|mjs)$/.test(row.name)) sources.set(row.name, bytes.toString('utf8'));
  }
  assert.equal(sha(sources.get(main)), hash);
  manifests.push({ worker, main, sha256: hash, module_count: manifest.length });
  class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class RpcTarget {}
  const context = vm.createContext({
    Request, Response, Headers, URL, URLSearchParams, FormData, File, Blob,
    TextEncoder, TextDecoder, AbortController, AbortSignal,
    ReadableStream, WritableStream, TransformStream, crypto: webcrypto,
    atob, btoa, structuredClone, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: (...args) => globalThis.fetch(...args),
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  });
  const cache = new Map();
  const native = new vm.SyntheticModule(['WorkerEntrypoint', 'DurableObject', 'RpcTarget'], function () {
    this.setExport('WorkerEntrypoint', WorkerEntrypoint);
    this.setExport('DurableObject', DurableObject);
    this.setExport('RpcTarget', RpcTarget);
  }, { context, identifier: 'cloudflare:workers' });
  cache.set('cloudflare:workers', native);
  function resolveModule(specifier, referencing) {
    if (specifier === 'cloudflare:workers') return specifier;
    assert.ok(specifier.startsWith('.'), 'Unreviewed module dependency: ' + specifier);
    const name = path.posix.normalize(path.posix.join(path.posix.dirname(referencing.identifier), specifier));
    assert.ok(!name.startsWith('../') && sources.has(name), 'Missing artifact module: ' + name);
    return name;
  }
  function getModule(name) {
    if (cache.has(name)) return cache.get(name);
    const module = new vm.SourceTextModule(sources.get(name), {
      context, identifier: name,
      initializeImportMeta(meta) { meta.url = 'https://artifact.invalid/' + name; },
      importModuleDynamically(specifier, referencing) { return ensure(resolveModule(specifier, referencing)); },
    });
    cache.set(name, module); return module;
  }
  const linker = (specifier, referencing) => getModule(resolveModule(specifier, referencing));
  async function ensure(name) {
    const module = getModule(name);
    if (module.status === 'unlinked') await module.link(linker);
    if (module.status === 'linked') await module.evaluate({ timeout: 15000 });
    assert.equal(module.status, 'evaluated'); return module;
  }
  const module = await ensure(main);
  assert.equal(typeof module.namespace.default.fetch, 'function');
  return module.namespace.default;
}

const fixturePath = path.join(sourceRoot, 'payments-worker/owned-job-history.test.mjs');
const fixtureSource = fs.readFileSync(fixturePath, 'utf8');
const ast = parse(fixtureSource, { ecmaVersion: 'latest', sourceType: 'module' });
let fixtureCode = ast.body.filter(node => ['ImportDeclaration', 'FunctionDeclaration', 'VariableDeclaration'].includes(node.type))
  .map(node => fixtureSource.slice(node.start, node.end)).join('\n');
fixtureCode = fixtureCode.replace(/from\s+(["'])(\.[^"']+)\1/g,
  (_, quote, specifier) => 'from ' + JSON.stringify(pathToFileURL(path.resolve(path.dirname(fixturePath), specifier)).href));
fixtureCode += '\nexport { dueFixture, F, subject, client };\n';
const { dueFixture, F, subject, client } = await import('data:text/javascript;base64,' + Buffer.from(fixtureCode).toString('base64'));
const payments = await loadWorker('payments-worker');
const member = await loadWorker('member-pages-worker');
const gateway = await loadWorker('member-dashboard-chat-worker');
const pending = [];
const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); } };
const origin = 'https://mmdbkk.com';
const url = origin + '/my-mmd/payments?view=job_history';
const cookie = '__Host-mmd_liff_session=' + 'a'.repeat(40);
const serviceCalls = { member: 0, payments: 0 };
async function drain() { await Promise.all(pending.splice(0)); }
async function fixture() {
  const x = await dueFixture({ mock: { method(target, key, impl) { target[key] = impl; } } });
  x.member.PAYMENTS_WORKER = { async fetch(request) {
    serviceCalls.payments++;
    assert.equal(request.redirect, 'manual');
    return payments.fetch(request, x.env, ctx);
  } };
  x.chat.MEMBER_PAGES_WORKER = { async fetch(request) {
    serviceCalls.member++;
    assert.equal(request.redirect, 'manual');
    return member.fetch(request, x.member, ctx);
  } };
  x.read = async (headers = {}) => {
    const response = await gateway.fetch(new Request(url, { headers: { cookie, ...headers } }), x.chat, ctx);
    await drain(); return response;
  };
  x.screen = async () => (await x.read()).text();
  x.keys = async () => [...(await x.screen()).matchAll(/name="selection" value="([a-f0-9]{64})"/g)].map(m => m[1]);
  x.select = async (selection, overrides = {}) => {
    const response = await gateway.fetch(new Request(url, { method: 'POST',
      headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded', ...overrides },
      body: 'selection=' + selection }), x.chat, ctx);
    await drain(); return response;
  };
  return x;
}
const groups = [];
try {
  const x = await fixture();
  const html = await x.screen();
  assert.match(html, /data-mmd-app="2027"/);
  assert.match(html, /เลือกเลขงาน/); assert.match(html, /เลขงาน j0/); assert.match(html, /เลขงาน j1/);
  assert.match(html, /ชำระมัดจำ 4,000\.00 บาท/); assert.match(html, /ชำระยอดคงเหลือ 6,500\.00 บาท/);
  assert.doesNotMatch(html, /ref0|ref1|sigil\/pay\?t=|payment_ref|recCCC|session_id/);
  const keys = await x.keys(); assert.equal(new Set(keys).size, 2);
  for (const [i, key] of keys.entries()) {
    const response = await x.select(key);
    assert.equal(response.status, 303); assert.equal(response.headers.get('location'), x.links[i]);
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
  delete x.env.OWNED_JOB_CHECKOUT_ENABLED;
  assert.deepEqual(await x.keys(), []);
  assert.equal((await x.select(keys[0])).status, 409);
  const now = Date.now();
  x.env.OWNED_JOB_CHECKOUT_TEST_SCOPE = JSON.stringify({ issued_at: now - 1000, expires_at: now + 30000,
    entries: [{ client_record_id: client, job_id: 'j0', session_id: 's0', stage: 'deposit', payment_ref: 'ref0' }] });
  assert.deepEqual(await x.keys(), [keys[0]]);
  assert.equal((await x.select(keys[0])).status, 303);
  assert.equal((await x.select(keys[1])).status, 409);
  groups.push({ name: 'three_worker_owned_selection_and_default_off_scoped_gate', pass: true, selections: 2 });

  const controls = [
    ['slip received', h => h.proofs.set('ref0', { records: [{ id: 'proof' }] })],
    ['incomplete proof read', h => h.proofs.set('ref0', { records: [], offset: 'next' })],
    ['LINE evidence', h => { h.matrix.conversation_stage = 'awaiting_payment_verification'; }],
    ['unavailable LINE history', h => { h.matrix = null; }],
    ['staff handoff', h => { h.matrix.handoff_required = true; }],
    ['other canonical LINE owner', h => { h.clients[0].fields.fld5HfSGChKFbd4uh = 'U' + 'b'.repeat(32); }],
    ['expired login', h => { h.session.expires_at = 0; }],
    ['wrong identity binding', h => { h.session.identity_key = 'other'; }],
    ['changed amount', h => { h.payments[0][0].fields[F.amount] = 6000; }],
  ];
  for (const [name, mutate] of controls) {
    const h = await fixture(); const [key] = await h.keys(); assert.ok(key, name);
    mutate(h);
    assert.doesNotMatch(await h.screen(), /ชำระมัดจำ 4,000/);
    const response = await h.select(key);
    assert.equal(response.status, 409, name); assert.equal(response.headers.has('location'), false, name);
  }
  groups.push({ name: 'fresh_owner_proof_continuity_and_amount_controls', pass: true, denial_cases: controls.length });

  const h = await fixture(); const [a, b] = await h.keys();
  h.proofs.set(h.payments[1][1].fields[F.ref], { records: [{ id: 'pending' }] });
  assert.deepEqual(await h.keys(), [a]); assert.equal((await h.select(b)).status, 409);
  for (const value of [a + '&amount=500', '0'.repeat(64), a + '&selection=' + b])
    assert.equal((await h.select(value)).status, 409);
  assert.equal((await h.select(a, { origin: 'https://other.invalid' })).status, 409);
  assert.equal((await h.select(a, { 'sec-fetch-site': 'cross-site' })).status, 409);
  let ownerReads = 0;
  h.member.LIFF_IDENTITY_KV.get = async () => ++ownerReads === 1 ? h.session : null;
  assert.equal((await h.select(a)).status, 409);
  groups.push({ name: 'booking_isolation_strict_browser_input_and_mid_request_session_change', pass: true, denial_cases: 7 });
  assert.ok(serviceCalls.member > 0 && serviceCalls.payments > 0);
  assert.equal(deniedExternal, 0);
  const receipt = { schema: 'mmd.owned_job_3552.compiled_chain_qa.v1', artifacts: manifests,
    fixture: { path: 'payments-worker/owned-job-history.test.mjs', sha256: sha(fixtureSource) },
    harness_sha256: sha(fs.readFileSync(import.meta.filename)), groups, pass: groups.length,
    service_calls: serviceCalls, unexpected_external_requests: deniedExternal,
    actual_default_fetch: ['Gateway', 'Member', 'Payments'], synthetic_only: true,
    real_line_acceptance: false, production_configuration_changed: false };
  fs.writeFileSync(path.join(root, 'qa/compiled-owned-job-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
} finally { globalThis.fetch = originalFetch; }
