// Job Board Telegram verification only. Importing this file never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ACCOUNT, ZONE, activeVersion, versionConfiguration, uploadMetadata, validateSourceState, validateReceiptLinks } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const ROOT = `/accounts/${ACCOUNT}/workers/scripts/telegram-worker`;
export const BASELINE_VERSION = 'ec8b353f-f5bd-4cb2-b409-b89453cd91d7';
export const BASELINE_DEPLOYMENT = '1417db8c-30ea-4546-b661-e9ac5a2c432f';
export const SOURCE_BASELINE = '673b01f0068613ca359a0b735ea0c6d489ec029b';
export const ENTRY = 'access-runtime.js';
export const MODULE = 'job-board-telegram-contact.js';
export const SOURCE_MODULE = 'telegram-worker/src/' + MODULE;
export const SOURCE_ENTRY = 'telegram-worker/src/index.js';
export const BASELINE_MODULES = Object.freeze({
  'access-runtime.js': 'e0503913a1ceb503203fc2a43122a84a61c7f9255ccc9d45063998c90472a2c7',
  'access-runtime.js.map': 'bb203a73f2c8503a460ccba07f9ff48c05d35bf75dcb45580e8d3e66f912b224',
  'verified-membership-caption-edit.mjs': 'a7add52f5f03c9667683abcad0f0f3655043435a4eeb650ab75f7a10349f1db9',
});
export const SOURCE_IMPORT = 'import { handleJobBoardTelegramStart } from "./job-board-telegram-contact.js";\n';
export const HOOK = '  if (/^jbt_[A-Za-z0-9_-]{43}$/.test(startArg)) {\n    return handleJobBoardTelegramStart({ update, message, chatId, startArg }, env, sendTelegramMessage);\n  }\n';
export const HEALTH = '          job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: Boolean(String(env.TELEGRAM_WEBHOOK_SECRET_TOKEN || "").trim()) && typeof env.TELEGRAM_BIND_AUTHORITY?.fetch === "function" },\n';
const HEALTH_ANCHOR = '          worker: "telegram",\n';
const ANCHOR = '  if (/^bind_[A-Za-z0-9_-]{20,60}$/.test(startArg)) {\n    return handleTelegramIdentityBindStart({ message, chatId, startArg }, env);\n  }';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const digest = value => createHash('sha256').update(value).digest('hex');
const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const same = (left, right, reason) => assert.equal(canonical(left), canonical(right), reason);
const sorted = values => [...values].sort((a, b) => canonical(a).localeCompare(canonical(b)));
const modulePath = id => `/accounts/${ACCOUNT}/workers/workers/telegram-worker/versions/${id}?include=modules,sourcemaps`;
const manifest = modules => sorted(Object.entries(modules).map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: digest(bytes) })));

export function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'reviewed Telegram baseline version drift');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'reviewed Telegram deployment drift');
  assert.equal(activeVersion(deployment), BASELINE_VERSION);
  assert.equal(version.annotations?.['workers/tag'], 'telegram-3488-caption-edit');
  assert.equal(version.annotations?.['workers/message'], 'Upload-only scoped Telegram receiver for merged #3488 on Production baseline 7064e130');
  assert.deepEqual(version.resources?.script?.handlers, ['fetch'], 'unreviewed Worker handler');
  assert.equal(version.resources?.script_runtime?.compatibility_date, '2026-01-20');
  assert.ok(!version.resources?.bindings?.some(binding => binding.type === 'durable_object_namespace'), 'unreviewed Durable Object baseline');
}

export function insertTelegramHook(bytes) {
  const source = Buffer.from(bytes).toString('utf8');
  assert.deepEqual(Buffer.from(source), Buffer.from(bytes), 'entry must be UTF-8');
  assert.equal(source.split(ANCHOR).length, 2, 'legacy binding anchor missing or ambiguous');
  assert.equal(source.split(HEALTH_ANCHOR).length, 2, 'health anchor missing or ambiguous');
  assert.ok(!source.includes('handleJobBoardTelegramStart') && !source.includes('jbt_'), 'verification hook already present');
  assert.ok(!source.includes('mmd_job_board_telegram_contact_v1'), 'verification readiness marker already present');
  const code = SOURCE_IMPORT + source.replace(ANCHOR, HOOK + ANCHOR).replace(HEALTH_ANCHOR, HEALTH_ANCHOR + HEALTH);
  assert.equal(code.slice(SOURCE_IMPORT.length).replace(HOOK, '').replace(HEALTH, ''), source, 'unrelated baseline bytes changed');
  return Buffer.from(code);
}

export function validateApprovedSource({ sourceSha, entry, baselineEntry, module }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  assert.equal(entry.split(SOURCE_IMPORT).length, 2, 'source import missing or ambiguous');
  assert.equal(entry.split(HOOK).length, 2, 'source hook missing or ambiguous');
  assert.equal(entry.split(HEALTH).length, 2, 'source readiness marker missing or ambiguous');
  assert.equal(entry.replace(SOURCE_IMPORT, '').replace(HOOK, '').replace(HEALTH, ''), baselineEntry, 'Telegram source contains unrelated index changes');
  assert.ok(module.length > 0 && module.length < 30000, 'unexpected verification module size');
  const text = Buffer.from(module).toString('utf8');
  assert.deepEqual(Buffer.from(text), Buffer.from(module), 'verification module must be UTF-8');
  assert.match(text, /export async function handleJobBoardTelegramStart\(/);
  assert.doesNotMatch(text, /^\s*import\s|\bimport\s*\(|\brequire\s*\(|^\s*export\s+.*\sfrom\s/m, 'verification module must be self-contained');
  return { commit_sha: sourceSha, dirty_tree: false, method: 'byte-pinned-live-telegram-plus-job-board-hook',
    runtime_source_paths: [SOURCE_ENTRY, SOURCE_MODULE], runtime_module_sha256: digest(module),
    unrelated_entry_source_unchanged: true, source_configuration_used: false };
}

export function prepareArtifact({ baseline, source, directory }) {
  same(Object.keys(baseline).sort(), Object.keys(BASELINE_MODULES).sort(), 'unexpected live module inventory');
  for (const [name, hash] of Object.entries(BASELINE_MODULES)) assert.equal(digest(baseline[name]), hash, 'live module drift: ' + name);
  const evidence = validateApprovedSource(source);
  const modules = { ...baseline, [ENTRY]: insertTelegramHook(baseline[ENTRY]), [MODULE]: Buffer.from(source.module) };
  mkdirSync(directory, { recursive: false });
  writeFileSync(join(directory, 'package.json'), '{"type":"module"}\n');
  for (const [name, bytes] of Object.entries(modules)) {
    writeFileSync(join(directory, name), bytes);
    if (!name.endsWith('.map')) execFileSync(process.execPath, ['--check', join(directory, name)], { stdio: 'pipe' });
  }
  return { modules, directory, source: evidence, baseline_modules: manifest(baseline), artifact_modules: manifest(modules),
    preserved_caption_edit: true, preserved_hype_runtime: true, configuration: 'inherit-live-strict' };
}

export async function readModules(call, id) {
  assert.match(id, UUID);
  const result = await call(modulePath(id));
  assert.equal(result.id, id); assert.equal(result.main_module, ENTRY);
  assert.ok(Array.isArray(result.modules) && result.modules.length >= 3 && result.modules.length <= 4);
  const modules = {};
  for (const item of result.modules) {
    assert.ok([...Object.keys(BASELINE_MODULES), MODULE].includes(item.name) && !Object.hasOwn(modules, item.name), 'unexpected version module');
    assert.equal(item.content_type, item.name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module');
    assert.equal(typeof item.content_base64, 'string');
    const bytes = Buffer.from(item.content_base64, 'base64');
    assert.ok(bytes.length > 0 && bytes.length < 2 * 1024 * 1024 && bytes.toString('base64') === item.content_base64, 'invalid module data');
    modules[item.name] = bytes;
  }
  return modules;
}

export function createTelegramTransport(token, request = fetch) {
  assert.ok(token, 'Cloudflare credential required');
  return async (path, { method = 'GET', body } = {}) => {
    const read = method === 'GET' && (path === `/zones/${ZONE}/workers/routes` ||
      new RegExp(`^${ROOT}/(?:deployments(?:/[a-f0-9-]{36})?|versions(?:/[a-f0-9-]{36})?|script-settings|schedules|subdomain)$`).test(path) ||
      new RegExp(`^/accounts/${ACCOUNT}/workers/workers/telegram-worker/versions/[a-f0-9-]{36}\\?include=modules,sourcemaps$`).test(path));
    const write = method === 'POST' && [ROOT + '/versions?bindings_inherit=strict', ROOT + '/deployments'].includes(path);
    assert.ok(read || write, 'endpoint/method outside Telegram verification release');
    let response;
    try { response = await request('https://api.cloudflare.com/client/v4' + path, { method, body, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + token, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) } }); }
    catch { throw Error('Cloudflare transport outcome unknown; stop without retry'); }
    const result = await response.json().catch(() => null);
    assert.ok(response.ok && result?.success === true, 'Cloudflare response failed; stop without retry');
    return result.result;
  };
}

export async function releaseTelegramJobBoard(io) {
  const state = { phase: 'preflight', worker: 'telegram-worker', source_sha: io.sha };
  const save = phase => { state.phase = phase; io.save({ ...state }); };
  const call = (suffix, init) => io.call(ROOT + suffix, init);
  try {
    await io.approve();
    const deployment = (await call('/deployments')).deployments?.[0];
    const version = await call('/versions/' + BASELINE_VERSION);
    validateBaseline(version, deployment);
    const configuration = versionConfiguration(version), settings = await call('/script-settings');
    const boundary = async () => {
      const routes = await io.call(`/zones/${ZONE}/workers/routes`), schedules = await call('/schedules'), subdomain = await call('/subdomain');
      assert.ok(Array.isArray(routes) && Array.isArray(schedules?.schedules) && typeof subdomain?.enabled === 'boolean');
      return { routes: sorted(routes), schedules: sorted(schedules.schedules), subdomain };
    };
    const environment = await boundary();
    const unchanged = async (expected, latest) => {
      same((await call('/deployments')).deployments?.[0], expected, 'active deployment drift');
      assert.equal((await call('/versions')).items?.[0]?.id, latest, 'latest version drift');
      same(await call('/script-settings'), settings, 'operational settings drift');
      same(await boundary(), environment, 'route/cron/subdomain drift');
    };
    await unchanged(deployment, BASELINE_VERSION);
    const artifact = await io.prepare(await readModules(io.call, BASELINE_VERSION));
    state.source_evidence = { ...artifact.source, checked_at: io.now() };
    assert.equal(state.source_evidence.commit_sha, io.sha); assert.equal(state.source_evidence.dirty_tree, false);
    state.baseline_version = BASELINE_VERSION; state.baseline_deployment = BASELINE_DEPLOYMENT;
    state.build_evidence = { release_id: io.releaseId, recorded_at: io.now(), artifact: { digest: { algorithm: 'sha256', value: digest(artifact.modules[ENTRY]) },
      modules: manifest(artifact.modules) }, baseline_modules: artifact.baseline_modules, configuration: 'inherit-live-strict',
      preserved_caption_edit: artifact.preserved_caption_edit, preserved_hype_runtime: artifact.preserved_hype_runtime };
    const metadata = { ...uploadMetadata(version, io.sha), main_module: ENTRY,
      annotations: { 'workers/commit_sha': io.sha, 'workers/message': 'Job Board Telegram verification only; baseline=' + BASELINE_VERSION + '; source=' + io.sha } };
    assert.ok(!metadata.migrations && !metadata.exports && metadata.bindings.every(binding => binding.type === 'inherit'));
    const form = new FormData(); form.set('metadata', JSON.stringify(metadata));
    for (const [name, bytes] of Object.entries(artifact.modules)) form.set(name, new Blob([bytes], { type: name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module' }), name);
    await io.approve(); await unchanged(deployment, BASELINE_VERSION);
    save('upload-attempted-outcome-unknown');
    const uploaded = await call('/versions?bindings_inherit=strict', { method: 'POST', body: form });
    assert.match(uploaded?.id || '', UUID); assert.notEqual(uploaded.id, BASELINE_VERSION);
    state.uploaded_version = uploaded.id; state.upload_response = { release_id: io.releaseId, version_id: uploaded.id, recorded_at: io.now() };
    save('uploaded-not-promoted');
    const exact = await call('/versions/' + uploaded.id);
    assert.equal(exact.id, uploaded.id); assert.equal(exact.annotations?.['workers/commit_sha'], io.sha);
    same(versionConfiguration(exact), configuration, 'uploaded configuration mismatch');
    same(manifest(await readModules(io.call, uploaded.id)), manifest(artifact.modules), 'uploaded artifact mismatch');
    assert.equal((await call('/versions')).items?.[1]?.id, BASELINE_VERSION, 'upload predecessor drift');
    await io.approve(); await unchanged(deployment, uploaded.id);
    save('promotion-attempted-outcome-unknown');
    const promoted = await call('/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: uploaded.id, percentage: 100 }] }) });
    assert.match(promoted?.id || '', UUID); assert.notEqual(promoted.id, BASELINE_DEPLOYMENT);
    state.deployment = promoted.id;
    const readback = await call('/deployments/' + promoted.id);
    assert.equal(readback.id, promoted.id); assert.equal(activeVersion(readback), uploaded.id);
    await unchanged(readback, uploaded.id);
    same(versionConfiguration(await call('/versions/' + uploaded.id)), configuration, 'post-release configuration mismatch');
    same(manifest(await readModules(io.call, uploaded.id)), manifest(artifact.modules), 'post-release artifact mismatch');
    state.deployment_evidence = { deployment_id: promoted.id, version_id: uploaded.id, readback_at: io.now(), strategy: readback.strategy, allocations: readback.versions };
    validateReceiptLinks({ source: state.source_evidence, build: state.build_evidence, upload: state.upload_response, deployment: state.deployment_evidence });
    save('complete'); return state;
  } catch (error) { state.stopped_after = state.phase; save('stopped'); throw error; }
}

async function main() {
  const mode = process.argv[2], directory = mkdtempSync(join(tmpdir(), 'mmd-telegram-job-board-'));
  const sha = git('rev-parse', 'HEAD').toString().trim();
  const source = () => ({ sourceSha: sha, entry: git('show', sha + ':' + SOURCE_ENTRY).toString(),
    baselineEntry: git('show', SOURCE_BASELINE + ':' + SOURCE_ENTRY).toString(), module: git('show', sha + ':' + SOURCE_MODULE) });
  const prepare = async baseline => { const artifact = prepareArtifact({ baseline, source: source(), directory: join(directory, 'artifact') });
    await verifyTelegramArtifact(artifact.directory); return artifact; };
  if (mode === '--test-artifact') {
    assert.equal(process.argv.length, 4, 'explicit baseline module directory required');
    try { await prepare(Object.fromEntries(Object.keys(BASELINE_MODULES).map(name => [name, readFileSync(join(process.argv[3], name))]))); console.log('Scoped Telegram artifact contracts passed; no production requests.'); }
    finally { rmSync(directory, { recursive: true, force: true }); }
    return;
  }
  assert.equal(mode, '--execute-approved'); assert.equal(process.env.PRODUCTION_APPROVED, 'true');
  assert.equal(process.env.PRODUCTION_ENVIRONMENT_NAME, 'mmd-production-mutation');
  assert.equal(process.env.GITHUB_REPOSITORY, 'MMD-Prive/mmd-workers'); assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(process.env.GITHUB_SHA, sha); assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION); assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT);
  const releaseId = process.env.GITHUB_RUN_ID + '.1'; assert.match(releaseId, /^\d+\.1$/); assert.ok(process.env.RUNNER_TEMP);
  const approve = async () => {
    await verifyProductionApproval(process.env); assert.equal((await inspectEnvironment(process.env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git('rev-parse', 'HEAD').toString().trim(), dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all').toString().trim() });
    git('merge-base', '--is-ancestor', SOURCE_BASELINE, sha);
    const response = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200); assert.equal((await response.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const script = createTelegramTransport(process.env.CLOUDFLARE_API_TOKEN), routes = createTelegramTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const call = (path, options) => (path === `/zones/${ZONE}/workers/routes` ? routes : script)(path, options);
  const released = await releaseTelegramJobBoard({ sha, releaseId, approve, call, prepare, now: () => new Date().toISOString(),
    save: state => writeFileSync(join(process.env.RUNNER_TEMP, 'telegram-job-board-contact-receipt.json'), JSON.stringify(state, null, 2), { mode: 0o600 }) });
  console.log(JSON.stringify({ worker: 'telegram-worker', phase: released.phase, version: released.uploaded_version, deployment: released.deployment }));
}

// Exercised against the delivered module, with provider and service I/O replaced
// by local fixtures. No real Telegram message or application is created here.
export async function verifyTelegramArtifact(directory) {
  const worker = (await import(pathToFileURL(join(directory, ENTRY)))).default;
  const oldFetch = globalThis.fetch, calls = [], sends = [];
  globalThis.fetch = async (input, options) => {
    const request = input instanceof Request ? input : new Request(input, options);
    assert.equal(request.url, 'https://api.telegram.org/botfixture-token/sendMessage', 'unexpected artifact network access');
    sends.push(await request.json()); return Response.json({ ok: true, result: { message_id: sends.length } });
  };
  try {
    const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: 'fixture-webhook-secret', TELEGRAM_BOT_TOKEN: 'fixture-token', TELEGRAM_BIND_AUTHORITY: { async fetch(request) {
      calls.push({ url: request.url, body: await request.json() });
      return Response.json(calls.at(-1).body.operation === 'consume_job_board_contact'
        ? { ok: true, telegram_verified: true, newly_verified: true, state: 'verified' }
        : { ok: true, telegram_connected: true, role: 'model' });
    } } };
    const message = { message_id: 1, chat: { id: 12345678, type: 'private' }, from: { id: 12345678, is_bot: false }, text: '/start jbt_' + 'a'.repeat(43) };
    const request = (body, authorized = true) => new Request('https://mmdbkk.com/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', ...(authorized ? { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET_TOKEN } : {}) }, body: JSON.stringify(body) });
    assert.equal((await worker.fetch(request({ update_id: 1, message }, false), env)).status, 401);
    assert.equal(calls.length, 0); assert.equal(sends.length, 0);
    const response = await worker.fetch(request({ update_id: 2, message }), env);
    assert.equal(response.status, 200); assert.equal(calls.length, 1); assert.equal(sends.length, 1);
    const result = await response.json(); assert.equal(result.ok, true); assert.equal(result.code_status, 'verified');
    assert.equal(result.flow, 'job_board_telegram_contact');
    assert.equal(calls[0].body.operation, 'consume_job_board_contact'); assert.equal(calls[0].body.telegram_user_id, '12345678');
    assert.equal(calls[0].url, 'https://admin-worker.internal/__internal/telegram-identity-bind');
    assert.equal(sends[0].chat_id.toString(), '12345678');
    for (const update of [{ update_id: 3, message: { ...message, chat: { id: 12345678, type: 'group' } } },
      { update_id: 4, message: { ...message, from: { id: 87654321, is_bot: false } } }, { update_id: 5, edited_message: message }]) {
      const rejected = await worker.fetch(request(update), env); assert.equal(rejected.status, 200);
      assert.equal((await rejected.json()).code_status, 'telegram_private_user_required');
    }
    assert.equal(calls.length, 1); assert.equal(sends.length, 1);
    const legacy = { ...message, text: '/start bind_' + 'b'.repeat(24) };
    assert.equal((await worker.fetch(request({ update_id: 6, message: legacy }), env)).status, 200);
    assert.equal(calls.length, 2); assert.equal(calls[1].body.operation, 'consume');
    const healthRequest = () => new Request('https://telegram-worker/health');
    const health = await worker.fetch(healthRequest(), env), healthy = await health.json();
    assert.equal(health.status, 200); assert.equal(healthy.worker, 'telegram');
    assert.deepEqual(healthy.job_board_telegram_contact, { schema: 'mmd_job_board_telegram_contact_v1', ready: true });
    for (const unavailable of [{ ...env, TELEGRAM_WEBHOOK_SECRET_TOKEN: '' }, { ...env, TELEGRAM_BIND_AUTHORITY: undefined }]) {
      const result = await (await worker.fetch(healthRequest(), unavailable)).json();
      assert.deepEqual(result.job_board_telegram_contact, { schema: 'mmd_job_board_telegram_contact_v1', ready: false });
    }
    assert.ok(!JSON.stringify(healthy).includes('fixture-webhook-secret') && !JSON.stringify(healthy).includes('fixture-token'));
    assert.ok(!readFileSync(join(directory, ENTRY), 'utf8').includes('HypeProtectedRoomState'), 'unreleased HYPE lifecycle entered artifact');
  } finally { globalThis.fetch = oldFetch; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Scoped Telegram release stopped. Inspect sanitized receipt; do not retry automatically.'); process.exitCode = 1; });
}
