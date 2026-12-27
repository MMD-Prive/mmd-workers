import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ACCOUNT, ZONE } from './admin-current-session-code-only.mjs';
import { ROOT, ENTRY, MODULE, BASELINE_VERSION, BASELINE_DEPLOYMENT, SOURCE_BASELINE, SOURCE_ENTRY, SOURCE_MODULE,
  BASELINE_MODULES, SOURCE_IMPORT, HOOK, HEALTH, insertTelegramHook, validateApprovedSource, validateBaseline, createTelegramTransport,
  releaseTelegramJobBoard } from './telegram-job-board-contact-release.mjs';

const sha = 'a'.repeat(40), next = '11111111-1111-4111-8111-111111111111', deployed = '22222222-2222-4222-8222-222222222222';
const anchor = '  if (/^bind_[A-Za-z0-9_-]{20,60}$/.test(startArg)) {\n    return handleTelegramIdentityBindStart({ message, chatId, startArg }, env);\n  }';
const moduleText = 'export async function handleJobBoardTelegramStart() { return { handled: true }; }\n';

test('Telegram overlay changes only the new import, readiness field and hook before the existing bind handler', () => {
  const original = Buffer.from('/* live HYPE and caption edit stay here */\nconst health = {\n          worker: "telegram",\n};\nasync function handler() {\n' + anchor + '\n}\n');
  const candidate = insertTelegramHook(original).toString();
  assert.equal(candidate.replace(SOURCE_IMPORT, '').replace(HOOK, '').replace(HEALTH, ''), original.toString());
  assert.ok(candidate.indexOf(HOOK) < candidate.indexOf(anchor));
  assert.throws(() => insertTelegramHook(Buffer.from(candidate)), /already present/);
  assert.throws(() => insertTelegramHook(Buffer.from(original + '\n' + anchor)), /ambiguous/);
  assert.throws(() => insertTelegramHook(Buffer.from('no exact anchor')), /missing/);
});

test('source guard rejects unrelated source changes and module dependency expansion', () => {
  const baselineEntry = '/* current main code, not copied into the live artifact */\n' + anchor + '\n';
  const source = { sourceSha: sha, entry: SOURCE_IMPORT + HEALTH + baselineEntry.replace(anchor, HOOK + anchor), baselineEntry, module: Buffer.from(moduleText) };
  assert.equal(validateApprovedSource(source).unrelated_entry_source_unchanged, true);
  assert.throws(() => validateApprovedSource({ ...source, entry: source.entry + 'unrelated();\n' }), /unrelated/);
  assert.throws(() => validateApprovedSource({ ...source, entry: source.entry.replace(HEALTH, '') }), /readiness marker/);
  assert.throws(() => validateApprovedSource({ ...source, module: Buffer.from('import "./protected-room-lifecycle.js";\n' + moduleText) }), /self-contained/);
  assert.throws(() => validateApprovedSource({ ...source, module: Buffer.from(moduleText + 'import("./side-effect.js");') }), /self-contained/);
});

test('reviewed source has precisely the allowed Telegram hook', () => {
  const baselineEntry = execFileSync('git', ['show', SOURCE_BASELINE + ':' + SOURCE_ENTRY]).toString();
  validateApprovedSource({ sourceSha: sha, entry: readFileSync(SOURCE_ENTRY, 'utf8'), baselineEntry, module: readFileSync(SOURCE_MODULE) });
});

function baselineVersion() {
  return { id: BASELINE_VERSION, annotations: { 'workers/tag': 'telegram-3488-caption-edit',
    'workers/message': 'Upload-only scoped Telegram receiver for merged #3488 on Production baseline 7064e130' },
    resources: { script: { handlers: ['fetch'], etag: 'old' }, script_runtime: { compatibility_date: '2026-01-20', usage_model: 'standard' },
      bindings: [{ name: 'TELEGRAM_BIND_AUTHORITY', type: 'service', service: 'admin-worker', environment: 'production' },
        { name: 'TELEGRAM_BOT_TOKEN', type: 'secret_text' }, { name: 'TELEGRAM_WEBHOOK_SECRET_TOKEN', type: 'secret_text' }] } };
}
const baselineDeployment = () => ({ id: BASELINE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: BASELINE_VERSION, percentage: 100 }] });

test('exact observed Telegram baseline is required; unreleased DO and traffic splits are rejected', () => {
  assert.doesNotThrow(() => validateBaseline(baselineVersion(), baselineDeployment()));
  assert.throws(() => validateBaseline({ ...baselineVersion(), id: next }, baselineDeployment()), /version drift/);
  assert.throws(() => validateBaseline(baselineVersion(), { ...baselineDeployment(), versions: [{ version_id: BASELINE_VERSION, percentage: 50 }] }));
  const version = baselineVersion(); version.resources.bindings.push({ name: 'HYPE_PROTECTED_ROOM_STATE', type: 'durable_object_namespace' });
  assert.throws(() => validateBaseline(version, baselineDeployment()), /Durable Object/);
  assert.equal(Object.keys(BASELINE_MODULES).length, 3);
  for (const hash of Object.values(BASELINE_MODULES)) assert.match(hash, /^[a-f0-9]{64}$/);
});

test('transport permits only Telegram code-version writes and read-only boundary inventory', async () => {
  const calls = [], call = createTelegramTransport('fixture-token', async (url, init) => {
    calls.push({ url, method: init.method, redirect: init.redirect }); return Response.json({ success: true, result: {} });
  });
  await call(ROOT + '/versions?bindings_inherit=strict', { method: 'POST', body: new FormData() });
  await call(ROOT + '/deployments', { method: 'POST', body: '{}' });
  await call(`/zones/${ZONE}/workers/routes`);
  for (const [path, method] of [[ROOT, 'PUT'], [ROOT + '/settings', 'PATCH'], [ROOT + '/schedules', 'PUT'],
    [ROOT + '/secrets', 'POST'], ['/accounts/' + ACCOUNT + '/workers/scripts/admin-worker/deployments', 'POST'],
    [ROOT + '/versions', 'POST'], [`/zones/${ZONE}/workers/routes`, 'POST']]) {
    await assert.rejects(call(path, { method }), /outside/);
  }
  assert.equal(calls.length, 3); assert.ok(calls.every(value => value.redirect === 'error'));
});

function harness({ moduleDrift = false, configurationDrift = false, deploymentDrift = false, approvalFailure = 0 } = {}) {
  const before = baselineVersion(), deployment = baselineDeployment(), writes = [], receipts = [];
  const baseline = Object.fromEntries(Object.keys(BASELINE_MODULES).map(name => [name, Buffer.from('fixture ' + name)]));
  const artifact = { ...baseline, [ENTRY]: Buffer.from('fixture patched entry'), [MODULE]: Buffer.from(moduleText) };
  let uploaded = false, promoted = false, approvals = 0;
  const active = () => promoted ? { id: deployed, strategy: 'percentage', versions: [{ version_id: next, percentage: 100 }] } : deployment;
  const moduleResult = id => ({ id, main_module: ENTRY, modules: Object.entries(id === BASELINE_VERSION ? baseline : artifact).map(([name, bytes]) => ({
    name, content_type: name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module',
    content_base64: Buffer.from(moduleDrift && id === next && name === MODULE ? 'changed' : bytes).toString('base64'),
  })) });
  const io = { sha, releaseId: '123.1', now: () => '2026-12-14T12:00:00.000Z', save: state => receipts.push(structuredClone(state)),
    approve: async () => { approvals++; if (approvals === approvalFailure) throw Error('approval changed'); },
    prepare: async () => ({ modules: artifact, source: { commit_sha: sha, dirty_tree: false }, baseline_modules: [], preserved_caption_edit: true, preserved_hype_runtime: true }),
    call: async (path, init = {}) => {
      if (init.method === 'POST') {
        writes.push(path);
        if (path === ROOT + '/versions?bindings_inherit=strict') {
          const metadata = JSON.parse(init.body.get('metadata'));
          assert.equal(metadata.main_module, ENTRY); assert.equal(metadata.migrations, undefined);
          assert.ok(metadata.bindings.every(item => item.type === 'inherit'));
          assert.deepEqual([...init.body.keys()].sort(), ['metadata', ...Object.keys(artifact)].sort());
          uploaded = true; return { id: next };
        }
        assert.equal(path, ROOT + '/deployments'); promoted = true; return active();
      }
      if (path === ROOT + '/deployments') return { deployments: [deploymentDrift && uploaded ? { ...active(), id: deployed } : active()] };
      if (path === ROOT + '/deployments/' + deployed) return active();
      if (path === ROOT + '/versions/' + BASELINE_VERSION) return before;
      if (path === ROOT + '/versions/' + next) {
        const value = structuredClone(before); value.id = next; value.annotations = { 'workers/commit_sha': sha };
        if (configurationDrift) value.resources.bindings.push({ name: 'UNRELATED', type: 'plain_text', text: 'changed' });
        return value;
      }
      if (path === ROOT + '/versions') return { items: (uploaded ? [next, BASELINE_VERSION] : [BASELINE_VERSION]).map(id => ({ id })) };
      if (path === ROOT + '/script-settings') return { tail_consumers: null, observability: null };
      if (path === ROOT + '/schedules') return { schedules: [] };
      if (path === ROOT + '/subdomain') return { enabled: true, previews_enabled: true };
      if (path === `/zones/${ZONE}/workers/routes`) return [{ id: 'fixture-route', pattern: 'mmdbkk.com/telegram/webhook', script: 'telegram-worker' }];
      for (const id of [BASELINE_VERSION, next]) if (path === `/accounts/${ACCOUNT}/workers/workers/telegram-worker/versions/${id}?include=modules,sourcemaps`) return moduleResult(id);
      throw Error('unexpected path ' + path);
    } };
  return { io, writes, receipts, approvals: () => approvals };
}

test('release verifies bytes/configuration then promotes exactly one version and verifies 100 percent readback', async () => {
  const h = harness(), result = await releaseTelegramJobBoard(h.io);
  assert.equal(result.phase, 'complete'); assert.equal(result.uploaded_version, next); assert.equal(result.deployment, deployed);
  assert.equal(h.approvals(), 3); assert.deepEqual(h.writes, [ROOT + '/versions?bindings_inherit=strict', ROOT + '/deployments']);
  assert.deepEqual(result.deployment_evidence.allocations, [{ version_id: next, percentage: 100 }]);
});

test('module, configuration, deployment or approval drift stops before promotion without retry or rollback', async () => {
  for (const options of [{ moduleDrift: true }, { configurationDrift: true }, { deploymentDrift: true }, { approvalFailure: 3 }]) {
    const h = harness(options); await assert.rejects(releaseTelegramJobBoard(h.io));
    assert.deepEqual(h.writes, [ROOT + '/versions?bindings_inherit=strict']);
    assert.equal(h.receipts.at(-1).phase, 'stopped');
    assert.equal(h.receipts.at(-1).uploaded_version, next);
  }
  const h = harness({ approvalFailure: 1 }); await assert.rejects(releaseTelegramJobBoard(h.io)); assert.deepEqual(h.writes, []);
});

test('workflow retains owner/main environment approval and no broad Wrangler deploy fallback', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy-telegram-job-board-contact-code-only.yml', import.meta.url), 'utf8');
  assert.match(workflow, /pull_request:[\s\S]*scripts\/telegram-job-board-contact-release\*/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /deploy-telegram-worker-production/);
  assert.match(workflow, /admin-production-approval\.yml/);
  assert.doesNotMatch(workflow, /wrangler|workflow_run:|repository_dispatch:|push:/);
});
