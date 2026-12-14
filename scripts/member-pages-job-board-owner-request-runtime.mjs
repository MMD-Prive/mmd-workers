import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const MAIN = 'model-console-live-entrypoint.js';
const READER = 'member-reads-3522.mjs';
const LEASE = '/__internal/admin/my-mmd/customer-request-mutation';
const INTERNAL = 'https://member-pages-worker.internal';
const JS = 'application/javascript+module';

// All code arrives from the already hash-verified artifact. No source rebuild,
// route mocks, network access, production storage, or credential use is allowed.
export async function verifyOwnerJobRequestRuntime(modules, { expectedLeaseRoute = 'typed', unchangedRoutes } = {}) {
  assert.ok(['typed', 'legacy'].includes(expectedLeaseRoute));
  const parts = modules.filter(p => p.content_type === JS).map(p => {
    assert.ok(Buffer.isBuffer(p.bytes), 'runtime proof requires verified bytes');
    return { name: p.name, source: p.bytes.toString('utf8') };
  });
  assert.equal(parts.length, 64, 'runtime proof requires all 64 JavaScript parts');
  assert.equal(new Set(parts.map(p => p.name)).size, 64);
  const child = spawnSync(process.execPath, ['--experimental-vm-modules', fileURLToPath(import.meta.url), '--verify-child'], {
    input: JSON.stringify({ modules: parts, expectedLeaseRoute, unchangedRoutes }), encoding: 'utf8',
    timeout: 45000, maxBuffer: 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let result;
  try { result = JSON.parse(child.stdout || ''); } catch {}
  assert.ok(!child.error && child.status === 0 && result?.ok === true,
    'actual artifact routing proof failed: ' + (result?.error || child.error?.code || 'child unavailable'));
  return result;
}

async function exercise({ modules, expectedLeaseRoute, unchangedRoutes }) {
  assert.ok(['typed', 'legacy'].includes(expectedLeaseRoute));
  assert.equal(modules.length, 64);
  const sources = new Map(modules.map(p => [p.name, p.source]));
  assert.equal(sources.size, 64); assert.ok(sources.has(MAIN) && sources.has(READER));
  let networkCalls = 0, readerCalls = 0, doCalls = 0;
  const pending = [];
  class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class RpcTarget {}
  const context = vm.createContext({
    Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, Blob, FormData,
    AbortController, AbortSignal, ReadableStream, WritableStream, TransformStream, crypto: webcrypto,
    atob, btoa, structuredClone, setTimeout, clearTimeout, setInterval, clearInterval,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    fetch() { networkCalls++; throw new Error('runtime proof prohibits network'); },
  });
  const cache = new Map();
  const native = new vm.SyntheticModule(['WorkerEntrypoint', 'DurableObject', 'RpcTarget'], function () {
    this.setExport('WorkerEntrypoint', WorkerEntrypoint); this.setExport('DurableObject', DurableObject); this.setExport('RpcTarget', RpcTarget);
  }, { context, identifier: 'cloudflare:workers' });
  cache.set('cloudflare:workers', native);
  function resolveModule(specifier, referencing) {
    if (specifier === 'cloudflare:workers') return specifier;
    assert.ok(specifier.startsWith('.'), 'unreviewed module import: ' + specifier);
    const name = posix.normalize(posix.join(posix.dirname(referencing.identifier), specifier));
    assert.ok(!name.startsWith('../') && sources.has(name), 'missing actual artifact module: ' + name);
    return name;
  }
  function getModule(name) {
    if (cache.has(name)) return cache.get(name);
    assert.ok(sources.has(name), 'missing actual artifact module: ' + name);
    const module = new vm.SourceTextModule(sources.get(name), {
      context, identifier: name,
      initializeImportMeta(meta) { meta.url = 'https://artifact.invalid/' + name; },
      async importModuleDynamically(specifier, referencing) { return ensure(resolveModule(specifier, referencing)); },
    });
    cache.set(name, module); return module;
  }
  const linker = (specifier, referencing) => getModule(resolveModule(specifier, referencing));
  async function ensure(name) {
    const module = getModule(name);
    if (module.status === 'unlinked') await module.link(linker);
    if (module.status === 'linked') await module.evaluate({ timeout: 15000 });
    assert.equal(module.status, 'evaluated', 'artifact module did not evaluate');
    return module;
  }
  const main = await ensure(MAIN), reader = await ensure(READER);
  assert.equal(typeof main.namespace.default?.fetch, 'function');
  assert.equal(typeof reader.namespace.default?.fetch, 'function');
  const originalReaderFetch = reader.namespace.default.fetch;
  reader.namespace.default.fetch = function (...args) { readerCalls++; return originalReaderFetch.apply(this, args); };
  const Coordinator = main.namespace.CustomerRequestMutationCoordinator;
  assert.equal(typeof Coordinator, 'function', 'actual exported coordinator required');
  const instances = new Map(), names = [];
  const env = { CUSTOMER_REQUEST_MUTATION: {
    idFromName(name) { names.push(name); return name; },
    get(id) {
      if (!instances.has(id)) {
        const data = new Map();
        const state = { blockConcurrencyWhile: fn => fn(), storage: {
          async get(key) { return structuredClone(data.get(key)); },
          async put(key, value) { data.set(key, structuredClone(value)); },
          async delete(key) { return data.delete(key); },
        } };
        instances.set(id, new Coordinator(state, env));
      }
      return { async fetch(url, init) { doCalls++; return instances.get(id).fetch(new Request(url, init)); } };
    },
  } };
  const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); }, passThroughOnException() {} };
  async function invoke({ url = INTERNAL + LEASE, method = 'POST', body, origin, headers = {} }) {
    const previousReader = readerCalls, previousDO = doCalls;
    const requestHeaders = new Headers({ 'content-type': 'application/json', 'x-mmd-internal-call': 'true', 'x-mmd-service-binding': 'admin-worker', ...headers });
    for (const [name, value] of Object.entries(headers)) if (value === null) requestHeaders.delete(name);
    if (origin !== undefined) requestHeaders.set('origin', origin);
    const request = new Request(url, { method, headers: requestHeaders, ...(['GET', 'HEAD'].includes(method) ? {} : { body: JSON.stringify(body || {}) }) });
    const response = await main.namespace.default.fetch(request, env, ctx);
    assert.ok(response instanceof Response, 'actual entrypoint response required');
    const raw = await response.text(); let data = null;
    try { data = JSON.parse(raw); } catch {}
    return { status: response.status, data, reader: readerCalls - previousReader, durable: doCalls - previousDO };
  }
  let authorizedCases = 0;
  for (const scope of ['owner', 'record']) for (const withOrigin of [false, true]) {
    const n = authorizedCases++, operation_id = '00000000-0000-4000-8000-' + String(n + 1).padStart(12, '0');
    const scopeFields = scope === 'owner' ? { scope: { type: 'owner_job_request', job_id: 'JOB-RUNTIME-' + n } } : { record_id: 'rec' + 'A'.repeat(13) + n };
    const body = { ...scopeFields, action: 'begin', operation_id, mutation_fingerprint: 'a'.repeat(64) };
    const options = { body, ...(withOrigin ? { origin: INTERNAL } : {}) };
    const begun = await invoke(options);
    if (expectedLeaseRoute === 'legacy') {
      assert.ok(!(begun.status === 200 && begun.data?.ok === true), 'baseline unexpectedly admits lease');
      assert.equal(begun.reader, 0); assert.equal(begun.durable, 0); continue;
    }
    assert.equal(begun.status, 200, 'authorized lease must reach coordinator'); assert.equal(begun.data?.ok, true);
    assert.equal(begun.reader, 1); assert.equal(begun.durable, 1);
    assert.equal(names.at(-1), scope === 'owner' ? 'owner_job_request:JOB-RUNTIME-' + n : scopeFields.record_id);
    for (const action of ['prepare', 'write_started', 'finish']) {
      const result = await invoke({ ...options, body: { ...body, action, ...(action === 'finish' ? { status: 'committed' } : {}) } });
      assert.equal(result.status, 200, 'coordinator lifecycle: ' + action); assert.equal(result.data?.ok, true); assert.equal(result.durable, 1);
    }
    const inspected = await invoke({ ...options, body: { ...scopeFields, action: 'inspect' } });
    assert.equal(inspected.status, 200); assert.equal(inspected.data?.lease, null, 'actual coordinator must finish lease');
  }
  const denied = [
    { headers: { 'x-mmd-internal-call': null } }, { headers: { 'x-mmd-internal-call': 'false' } },
    { headers: { 'x-mmd-service-binding': null } }, { headers: { 'x-mmd-service-binding': 'other-worker' } },
    { url: 'https://mmdbkk.com' + LEASE, unchanged: true }, { url: 'https://other.internal' + LEASE, unchanged: true },
    { method: 'GET', unchanged: true }, { method: 'PUT', unchanged: true },
    { url: INTERNAL + LEASE + '/', unchanged: true },
    { url: INTERNAL + LEASE.replace('/my-mmd/', '/my-mmd%2F'), unchanged: true },
    { url: INTERNAL + LEASE + '-adjacent', unchanged: true },
  ];
  for (const options of denied) {
    const result = await invoke({ body: { action: 'inspect', scope: { type: 'owner_job_request', job_id: 'JOB-DENIED' } }, ...options });
    assert.ok(!(result.status === 200 && result.data?.ok === true), 'unauthorized route admitted');
    assert.equal(result.durable, 0, 'denied request reached coordinator');
    assert.equal(result.reader, expectedLeaseRoute === 'typed' && !options.unchanged ? 1 : 0, 'unrelated dispatch changed');
  }
  const routes = [];
  for (const [path, method] of [
    ['/member/api/liff/profile', 'GET'], ['/api/member/app/profile', 'GET'], ['/api/member/app/dashboard', 'GET'],
    ['/api/member/app/membership', 'GET'], ['/v1/member/payments/care-back-renewal', 'POST'], ['/runtime-proof-unrelated', 'POST'],
  ]) {
    const previousReader = readerCalls, previousDO = doCalls;
    try {
      const result = await invoke({ url: 'https://mmdbkk.com' + path, method, origin: 'https://mmdbkk.com', body: {} });
      routes.push({ path, method, status: result.status, reader: result.reader, durable: result.durable,
        error: typeof result.data?.error === 'string' ? result.data.error : result.data?.error?.code || null });
    } catch (error) {
      routes.push({ path, method, threw: error?.name || 'Error', reader: readerCalls - previousReader, durable: doCalls - previousDO });
    }
    assert.equal(doCalls, previousDO, 'unrelated route reached mutation coordinator');
  }
  await Promise.allSettled(pending);
  assert.equal(networkCalls, 0, 'actual runtime attempted network access');
  if (unchangedRoutes !== undefined) assert.deepEqual(routes, unchangedRoutes, 'existing route behavior changed');
  return { ok: true, expectedLeaseRoute, modules: sources.size, authorized_cases: authorizedCases, denied_cases: denied.length,
    do_calls: doCalls, network_calls: networkCalls, routes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.deepEqual(process.argv.slice(2), ['--verify-child']);
  exercise(JSON.parse(readFileSync(0, 'utf8'))).then(result => console.log(JSON.stringify(result))).catch(error => {
    console.log(JSON.stringify({ ok: false, error: String(error?.message || 'runtime proof failed').slice(0, 300) }));
    process.exitCode = 1;
  });
}
