// Replay the existing fictional checkout cases against the frozen deployed-form
// Worker default.fetch. No source remapping, customer data, or network access.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = resolve(process.argv[2] || '.owned-job-3552-release');
const qa = resolve(root, 'qa'), sourceRoot = resolve(import.meta.dirname, '../..');
const artifactPath = resolve(root, 'artifacts/payments-worker/index.session-paid-projection-wrapper.js');
const source = readFileSync(artifactPath, 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const expected = '05c5f0de01ab575fee8576767ed1d6e20c2955e8c5e151c0902f960a7040d243';
assert.equal(sha(source), expected, 'only the frozen reviewed artifact may run');
const fixtureInputs = [];
async function fixtureConstructor(relative, name) {
  const filename = resolve(sourceRoot, relative), contents = readFileSync(filename, 'utf8');
  fixtureInputs.push({ path: relative, sha256: sha(contents) });
  const end = contents.indexOf('\ntest(');
  assert.ok(end > 0);
  const prefix = contents.slice(0, end).replace(/from\s+(["'])(\.[^"']+)\1/g,
    (_, quote, specifier) => 'from ' + JSON.stringify(pathToFileURL(resolve(dirname(filename), specifier)).href));
  return (await import('data:text/javascript;base64,' + Buffer.from(prefix + '\nexport {' + name + '};\n').toString('base64')))[name];
}

let blockedNetwork = 0;
const refuseNetwork = async () => { blockedNetwork++; throw new Error('External requests prohibited'); };
const originalFetch = globalThis.fetch;
globalThis.fetch = refuseNetwork;
let transport = refuseNetwork;
const context = vm.createContext({
  Request, Response, Headers, URL, URLSearchParams, FormData, File, Blob,
  TextEncoder, TextDecoder, AbortController, ReadableStream, TransformStream,
  crypto: webcrypto, atob, btoa, structuredClone, setTimeout, clearTimeout,
  fetch: (...args) => transport(...args),
  console: { log() {}, error() {}, warn() {}, info() {} },
});
const cloudflare = new vm.SyntheticModule(['DurableObject'], function () {
  this.setExport('DurableObject', class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } });
}, { context, identifier: 'cloudflare:workers' });
const module = new vm.SourceTextModule(source, { context, identifier: artifactPath });
await module.link(specifier => {
  assert.equal(specifier, 'cloudflare:workers', 'no unreviewed module dependency');
  return cloudflare;
});
await module.evaluate();
const worker = module.namespace.default;
assert.equal(typeof worker.fetch, 'function');
const finalFixture = await fixtureConstructor('payments-worker/cross-channel-proof-flow.test.mjs', 'finalCheckoutFixture');
const balanceFixture = await fixtureConstructor('payments-worker/verified-balance.integration.test.mjs', 'harness');
const { BALANCE_FIELDS: F } = await import(pathToFileURL(resolve(sourceRoot, 'payments-worker/verified-session-balance.js')));
const groups = [];
const origin = 'https://www.mmdbkk.com';
const jobs = [];
const ctx = { waitUntil(promise) { jobs.push(Promise.resolve(promise)); } };
async function fetchWorker(request, env, route) {
  transport = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).hostname !== 'api.airtable.com') return refuseNetwork();
    return route(request);
  };
  const response = await worker.fetch(request, env, ctx);
  await Promise.all(jobs.splice(0));
  return { response, data: await response.json() };
}
function detailsRequest(token, path = '/v1/confirm/details', allowedOrigin = origin) {
  return new Request('https://sigil.mmdbkk.com' + path, {
    method: 'POST', headers: { origin: allowedOrigin, 'content-type': 'application/json' },
    body: JSON.stringify({ t: token, expected_role: 'customer' }),
  });
}
function uploadRequest(h, content, extra = {}, headers = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ payment_ref: h.finalRef, session_id: 'sess-shared', payment_stage: 'final', source_page: 'sigil_pay_v22', t: h.token, ...extra })) form.set(key, value);
  form.set('file', new File([content], 'fixture.png', { type: 'image/png' }));
  return new Request('https://sigil.mmdbkk.com/v1/pay/slip/evidence', { method: 'POST', headers: { origin, ...headers }, body: form });
}

try {
  const h = await finalFixture();
  const detail = await fetchWorker(detailsRequest(h.token), h.env, h.transport);
  assert.equal(detail.response.status, 200, JSON.stringify(detail.data));
  assert.equal(detail.data.payment_ref, h.finalRef);
  assert.equal(detail.data.payment.stage, 'final');
  assert.equal(detail.data.payment.amount_due_thb, 14000);
  const before = JSON.stringify([h.records.Payments, h.records.Sessions]);
  async function send(content, extra = {}) {
    const result = await fetchWorker(uploadRequest(h, content, extra), h.env, h.transport);
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const first = await send('final image one');
  assert.equal(first.duplicate, false); assert.equal(first.airtable_write.skipped, true);
  const locked = await fetchWorker(detailsRequest(h.token, '/v1/confirm/payment-instructions'), h.env, h.transport);
  assert.equal(locked.response.status, 200, JSON.stringify(locked.data));
  assert.equal(locked.data.available, false); assert.equal(locked.data.reason, 'proof_received_waiting_verification');
  assert.equal(locked.data.instructions, undefined);
  assert.equal((await send('final image one')).duplicate, true);
  assert.equal((await send('final image two')).duplicate, false);
  assert.equal((await send('final image two')).duplicate, true);
  assert.equal(h.records.Proofs.length, 2); assert.equal(h.calls.moneyWrites, 0);
  assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), before);
  assert.ok(h.records.Proofs.every(row => row.fields.payment_ref === h.finalRef && row.fields.status === 'pending'));
  assert.ok(h.records.Proofs.every(row => JSON.stringify(row.fields.payment) === JSON.stringify([h.final.id])));
  Object.assign(h.final.fields, { [F.status]: 'Paid', [F.verification]: 'verified', [F.intent]: 'Confirmed' });
  const verified = JSON.stringify([h.records.Payments, h.records.Sessions]);
  assert.equal((await send('late supplemental image')).duplicate, false);
  assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), verified);
  assert.equal(h.calls.moneyWrites, 0); assert.equal(h.records.Payments.length, 2);
  const deposit = await send('deposit supplement', { payment_ref: h.paymentRef, payment_stage: 'deposit' });
  assert.equal(deposit.airtable_write.skipped, true); assert.equal(h.calls.moneyWrites, 0);
  assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), verified);
  groups.push({ name: 'canonical_checkout_and_proof_retention', status: 'pass', actual_default_fetch: true, money_writes: 0 });

  const controls = [
    ['other session', h => ({ session_id: 'sess-other' }), 409],
    ['other payment', h => ({ payment_ref: 'pay_some_other_final' }), 409],
    ['wrong stage', h => ({ payment_stage: 'deposit' }), 409],
    ['invalid signature', h => ({ t: h.token + 'x' }), 401],
    ['unverified deposit', h => { Object.assign(h.records.Payments[0].fields, { [F.status]: 'Pending', [F.verification]: 'pending_review' }); }, 409],
    ['missing final', h => { h.records.Payments.pop(); }, 409],
    ['other canonical Session', h => { h.final.fields[F.paymentSession] = 'sess-other'; }, 409],
    ['changed final amount', h => { h.final.fields[F.amount] = 13999; }, 409],
    ['ledger outage', h => { h.failLedger = true; }, 503],
    ['proof outage', h => { h.failProof = true; }, 503],
    ['before finished work', h => { h.records.Sessions[0].fields.fldwl9Gs5tYlXG5ls = '[SIGIL Pricing v1] {"deposit_policy":"curated_agreed_v1","net_price_thb":20000,"deposit_due_thb":6000,"balance_due_when":"after_work"}'; }, 409],
  ];
  for (const [name, change, status] of controls) {
    const h = await finalFixture(), extra = change(h) || {};
    const before = JSON.stringify([h.records.Payments, h.records.Sessions]);
    const result = await fetchWorker(uploadRequest(h, 'denied image', extra, { 'x-mmd-unified-slip-evidence': '1' }), h.env, h.transport);
    assert.equal(result.response.status, status, `${name}: ${JSON.stringify(result.data)}`);
    assert.equal(h.calls.proofCreates, 0, name); assert.equal(h.calls.moneyWrites, 0, name);
    assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), before, name);
    assert.ok([...h.bucket.objects.keys()].every(key => !key.startsWith('web-payment-proofs/') && !key.startsWith('mmd-shop-payment-proofs/')), name);
  }
  groups.push({ name: 'signed_checkout_authority_and_collection_holds', status: 'pass', denied_cases: controls.length, spoofed_header_bypass: false });

  const ready = await balanceFixture({ final: 'pending' });
  const instructions = await fetchWorker(detailsRequest(ready.t, '/v1/confirm/payment-instructions', 'https://mmdbkk.com'), ready.env, ready.env.AIRTABLE_HTTP.fetch);
  assert.equal(instructions.response.status, 200, JSON.stringify(instructions.data));
  assert.equal(instructions.data.available, true); assert.equal(instructions.data.stage, 'final');
  assert.equal(instructions.data.payment_ref, ready.finalRef); assert.equal(instructions.data.amount_due_thb, 14000);
  for (const failure of ['unavailable', 'malformed', 'truncated']) {
    const h = await balanceFixture();
    Object.assign(h.rows[0].fields, { [F.verification]: 'pending_review', [F.status]: 'Pending', [F.intent]: 'Pending Confirmation' });
    if (failure === 'unavailable') h.env.failProof = true;
    else h.env.proofPayload = failure === 'malformed' ? {} : { records: [], offset: 'more-proofs' };
    const before = JSON.stringify([h.session, h.rows]);
    const result = await fetchWorker(detailsRequest(h.t, '/v1/confirm/payment-instructions', 'https://mmdbkk.com'), h.env, h.env.AIRTABLE_HTTP.fetch);
    assert.equal(result.response.status, 503, `${failure}: ${JSON.stringify(result.data)}`);
    assert.equal(result.data.instructions, undefined); assert.notEqual(result.data.available, true);
    assert.equal(JSON.stringify([h.session, h.rows]), before); assert.ok(h.calls.every(call => call.method === 'GET'));
  }
  groups.push({ name: 'initial_deposit_proof_read_failures_hold', status: 'pass', unavailable_malformed_truncated: true });
  assert.equal(blockedNetwork, 0);
  const receipt = {
    schema: 'mmd.compiled-checkout-independent-review.v1',
    artifact: { path: 'artifacts/payments-worker/index.session-paid-projection-wrapper.js', sha256: sha(source), bytes: Buffer.byteLength(source) },
    harness: { path: 'scripts/owned-job-3552-release/compiled-checkout-replay.mjs', sha256: sha(readFileSync(fileURLToPath(import.meta.url))) },
    fixtures: fixtureInputs, groups, external_requests: 0, production_mutations: 0,
    runtime: 'unchanged frozen module default.fetch in isolated VM; only cloudflare:workers DurableObject base stubbed',
  };
  writeFileSync(resolve(qa, 'compiled-checkout-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ artifact: sha(source), groups, external_requests: 0, production_mutations: 0 }));
} finally {
  globalThis.fetch = originalFetch;
}
