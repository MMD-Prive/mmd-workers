// Open the MY MMD V Final preview on Production without rebuilding the Gateway.
//
// Live member-dashboard-chat-worker is a curated module set the repo cannot
// rebuild, and a dashboard variable edit builds on the latest upload instead of
// the active version. So the change is a new version whose modules are
// byte-for-byte the pinned baseline's except the reviewed patches in
// baseline.json "patches", whose bindings all inherit from the baseline except
// the pinned "writes":
//   - my-mmd-production-next-lv.js adds /my-mmd/vfinal-preview (session required)
//     and its files under /my-mmd/_vfinal/<release>/; Home is unchanged
//   - MY_MMD_VFINAL_PREVIEW_ORIGIN / MY_MMD_VFINAL_PREVIEW_RELEASE point at the V Final origin
//
// Operations:
//   prepare  - read only: check the baseline, the origin and the payload
//   upload   - create the candidate version (deploy=false, no traffic change)
//   promote  - move 100% to the checked candidate, smoke, roll back on failure
//   rollback - move 100% back to the baseline from the promoted candidate
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const pins = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url)));
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const root = '/accounts/' + pins.account + '/workers';
const script = root + '/scripts/' + pins.worker;
const versions = root + '/workers/' + pins.workerId + '/versions';
export const paths = {
  deployments: script + '/deployments',
  version: id => script + '/versions/' + id,
  artifact: id => versions + '/' + id + '?include=modules,sourcemaps',
  originDeployments: root + '/scripts/' + pins.origin.worker + '/deployments',
  upload: versions + '?deploy=false',
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// Reviewed replacement modules, checked against their pins when loaded.
export const patched = new Map(Object.entries(pins.patches ?? {}).map(([name, patch]) => {
  const bytes = readFileSync(new URL('./' + patch.file, import.meta.url));
  assert.equal(sha(bytes), patch.sha256, 'Patch file drift: ' + name);
  assert.equal(pins.modules[name], patch.from, 'Patch base drift: ' + name);
  return [name, bytes];
}));
export const MESSAGE = 'MY MMD V Final preview; baseline=' + pins.baseline + '; release=' + pins.origin.release +
  (patched.size ? '; patched=' + [...patched.keys()].sort().join(',') : '');
const stable = x => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(key => [key, stable(x[key])])) : x;
const fingerprint = x => sha(JSON.stringify(stable(x)));
const bytesOf = module => Buffer.from(module.content_base64, 'base64');
const isMap = module => module.content_type === 'application/source-map';
// Cloudflare can reserialize source maps, so they compare as parsed JSON.
const moduleDigest = module => isMap(module) ? fingerprint(JSON.parse(bytesOf(module).toString('utf8'))) : sha(bytesOf(module));
// Code-point order, the same on every machine and locale; baseline.json is
// stored in this order. Locale-aware comparison ranks "_" differently.
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const shape = list => list.map(b => [b.name, b.type]).sort((a, b) => byCodePoint(a[0], b[0]));
const byName = list => new Map(list.map(b => [b.name, b]));
const written = new Map(pins.writes.map(w => [w.name, w]));
const bindingFields = b => Object.fromEntries(Object.entries(b).filter(([k]) => ['name', 'type', 'text', 'service', 'environment'].includes(k)));
export const writesMatch = list => list.length === pins.writes.length &&
  list.every(b => written.has(b.name) && fingerprint(bindingFields(b)) === fingerprint(written.get(b.name)));
const separateMutations = ['assets', 'containers', 'exports', 'migrations', 'package_dependencies', 'exports_reconciliation'];
const config = v => ({
  main_module: v.main_module, compatibility_date: v.compatibility_date,
  compatibility_flags: v.compatibility_flags ?? [], usage_model: v.usage_model,
  placement: v.placement ?? null, limits: v.limits ?? null, cache_options: v.cache_options ?? null,
});

export function activeVersion(result) {
  const latest = [...result.deployments].sort((a, b) => byCodePoint(b.created_on, a.created_on))[0];
  assert.ok(latest && latest.versions.length === 1 && latest.versions[0].percentage === 100, 'Traffic is not on one version');
  return { deployment: latest, version: latest.versions[0].version_id };
}

export function checkBaseline(artifact) {
  assert.equal(artifact.id, pins.baseline, 'Not the pinned baseline');
  assert.equal(artifact.main_module, pins.main, 'Main module changed');
  for (const field of separateMutations) assert.equal(artifact[field], undefined, 'Unreviewed version field: ' + field);
  assert.deepEqual(artifact.modules.map(m => m.name).sort(), Object.keys(pins.modules).sort(), 'Module set changed');
  for (const module of artifact.modules) assert.equal(sha(bytesOf(module)), pins.modules[module.name], 'Module drift: ' + module.name);
  assert.deepEqual(shape(artifact.bindings), pins.bindings, 'Binding set changed');
  const named = byName(artifact.bindings);
  assert.equal(named.get('MY_MMD_NEXT_LV_ORIGIN').service, pins.from.worker, 'Origin binding changed');
  assert.equal(named.get('MY_MMD_NEXT_LV_RELEASE').text, pins.from.release, 'Release variable changed');
  assert.equal(named.get(pins.flag.name)?.text, pins.flag.text, 'Next LV flag is not on in the baseline');
  assert.ok(Array.isArray(artifact.urls) && artifact.urls.length === 0, 'Baseline has preview URLs');
}

export function makePayload(artifact) {
  checkBaseline(artifact);
  const metadata = Object.fromEntries(Object.entries(config(artifact)).filter(([, value]) => value !== null));
  return {
    ...metadata,
    bindings: [
      ...artifact.bindings.filter(b => !written.has(b.name)).map(b => ({ name: b.name, type: 'inherit', version_id: pins.baseline })),
      ...pins.writes.map(w => ({ ...w })),
    ].sort((a, b) => byCodePoint(a.name, b.name)),
    modules: artifact.modules.map(module => patched.has(module.name)
      ? { ...module, content_base64: patched.get(module.name).toString('base64') } : module),
    annotations: { 'workers/message': MESSAGE },
  };
}

// The candidate must equal the baseline in everything but the flag and the reviewed patches.
export function checkCandidate(baseline, candidate) {
  assert.match(candidate.id ?? '', UUID);
  assert.notEqual(candidate.id, pins.baseline);
  assert.equal(candidate.annotations?.['workers/message'], MESSAGE, 'Candidate annotation differs');
  assert.ok(Array.isArray(candidate.urls) && candidate.urls.length === 0, 'Candidate has preview URLs');
  for (const field of separateMutations) assert.equal(candidate[field], undefined, 'Unreviewed version field: ' + field);
  assert.equal(fingerprint(config(candidate)), fingerprint(config(baseline)), 'Runtime settings differ');
  assert.deepEqual(candidate.modules.map(m => m.name).sort(), baseline.modules.map(m => m.name).sort(), 'Module inventory differs');
  const base = new Map(baseline.modules.map(m => [m.name, m]));
  for (const module of candidate.modules) {
    assert.equal(module.content_type, base.get(module.name).content_type, module.name);
    const expected = patched.has(module.name) ? sha(patched.get(module.name)) : moduleDigest(base.get(module.name));
    assert.equal(moduleDigest(module), expected, 'Module differs: ' + module.name);
  }
  assert.ok(writesMatch(candidate.bindings.filter(b => written.has(b.name))), 'Written bindings differ from the pins');
  const rest = candidate.bindings.filter(b => !written.has(b.name));
  // Secret bindings are compared by name and type; every readable field must match.
  assert.equal(fingerprint(rest.sort((a, b) => byCodePoint(a.name, b.name))),
    fingerprint(baseline.bindings.filter(b => !written.has(b.name)).sort((a, b) => byCodePoint(a.name, b.name))), 'Bindings differ beyond the pinned writes');
}

export function cloudflare(token, fetcher = fetch, { write = false } = {}) {
  assert.ok(token, 'Cloudflare credential is required');
  const reads = new Set([paths.deployments, paths.originDeployments]);
  return async (path, { method = 'GET', body } = {}) => {
    const id = path.match(/\/versions\/([0-9a-f-]{36})(?:\?include=modules,sourcemaps)?$/)?.[1];
    const read = method === 'GET' && body === undefined &&
      (reads.has(path) || (UUID.test(id ?? '') && [paths.version(id), paths.artifact(id)].includes(path)));
    const upload = write && method === 'POST' && path === paths.upload && body?.annotations?.['workers/message'] === MESSAGE &&
      writesMatch(body.bindings.filter(b => b.type !== 'inherit')) &&
      body.bindings.every(b => b.type !== 'inherit' || (b.version_id === pins.baseline && !written.has(b.name)));
    const deploy = write && method === 'POST' && path === paths.deployments && body?.strategy === 'percentage' &&
      body.versions?.length === 1 && body.versions[0].percentage === 100;
    assert.ok(read || upload || deploy, 'Request is outside the Next LV flag release scope');
    const response = await fetcher('https://api.cloudflare.com/client/v4' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      redirect: 'error', signal: AbortSignal.timeout(90_000),
    });
    const result = await response.json();
    if (!response.ok || result.success !== true) {
      const codes = result.errors?.map(error => error.code).filter(Number.isInteger) ?? [];
      throw new Error('Cloudflare ' + method + ' returned HTTP ' + response.status + ' (codes: ' + codes.join(', ') + ')');
    }
    return result.result;
  };
}

// Public checks after the preview opens: the LINE/Kenji/payment surface still answers,
// Home is unchanged (LINE hand-off, Level 15 art on its own release), the preview
// asks for LINE and comes back to itself, and a V Final file and a skin file (read
// through the origin's SKIN binding, digest-checked) carry the preview release.
export async function smoke(get = (url, init) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), ...init })) {
  const www = 'https://www.mmdbkk.com';
  const apex = 'https://mmdbkk.com';
  const checks = [
    (async () => {
      for (const route of [['/webhooks/line', 'line_webhook'], ['/webhooks/line/mms', 'mms_line_webhook']]) {
        const response = await get(www + route[0]);
        assert.equal(response.status, 200, route[1]);
        const body = await response.json();
        assert.ok(body.ok === true && body.route === route[1] && body.worker === pins.worker, route[1]);
      }
    })(),
    get(apex + '/member/kenji').then(r => assert.equal(r.status, 401, 'Kenji anonymous page')),
    get(www + '/my-mmd/payments').then(r => assert.equal(r.status, 200, 'MY MMD payments')),
    get(apex + '/member/liff?intent=status').then(r => assert.equal(r.status, 200, 'LIFF entry')),
    get(apex + '/my-mmd/').then(r => {
      assert.equal(r.status, 303, 'Next LV home handoff');
      assert.equal(r.headers.get('location'), '/member/liff?intent=status', 'Next LV home handoff target');
    }),
    get(apex + '/my-mmd/my-mmd-next-lv/sigil-membership/assets/sigil-hero.webp').then(r => {
      assert.equal(r.status, 200, 'Home origin asset');
      assert.equal(r.headers.get('x-mmd-next-lv-release'), pins.from.release, 'Home stays on its release');
    }),
    get(apex + '/my-mmd/vfinal-preview').then(r => {
      assert.equal(r.status, 303, 'V Final preview handoff');
      assert.equal(r.headers.get('location'), '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fvfinal-preview', 'V Final preview handoff target');
    }),
    ...['next-runtime.css', 'brand/mmd-2027.webp'].map(file =>
      get(apex + '/my-mmd/_vfinal/' + pins.origin.release + '/' + file).then(r => {
        assert.equal(r.status, 200, 'V Final file ' + file);
        assert.equal(r.headers.get('x-mmd-next-lv-release'), pins.origin.release, 'V Final release ' + file);
      })),
  ];
  const failed = (await Promise.allSettled(checks)).filter(result => result.status === 'rejected');
  if (failed.length) throw new Error('Smoke: ' + failed.map(x => x.reason.message).join('; '));
}

async function retry(check) {
  for (const wait of [0, 4_000, 8_000]) {
    if (wait) await sleep(wait);
    try { return await check(); } catch (error) { if (wait === 8_000) throw error; }
  }
}

async function readBaseline(request) {
  const live = activeVersion(await request(paths.deployments));
  assert.equal(live.version, pins.baseline, 'Production is not on the pinned baseline');
  // The origin is pinned by name and by the release header it stamps on every
  // response (checked by the Gateway and by smoke); a fix to its serving code
  // ships as a new version of the same Worker, so only one live version is required.
  const origin = activeVersion(await request(paths.originDeployments));
  assert.match(origin.version, UUID, 'Origin has no single live version');
  const artifact = await request(paths.artifact(pins.baseline));
  return { live, artifact, payload: makePayload(artifact) };
}

export async function run({ operation, request, candidate, runId = '0', check = smoke, report = console.log }) {
  if (operation === 'prepare' || operation === 'upload') {
    const { artifact, payload } = await readBaseline(request);
    const plan = { baseline: pins.baseline, modules: payload.modules.length, bindings: payload.bindings.length, writes: pins.writes.map(w => w.name), release: pins.origin.release };
    if (operation === 'prepare') return { ...plan, status: 'prepared-no-upload' };
    const uploaded = await request(paths.upload, { method: 'POST', body: payload });
    report(JSON.stringify({ ...plan, status: 'uploaded-verification-pending', candidate: uploaded.id }));
    checkCandidate(artifact, await request(paths.artifact(uploaded.id)));
    assert.equal(activeVersion(await request(paths.deployments)).version, pins.baseline, 'Traffic moved during upload');
    return { ...plan, status: 'uploaded-not-promoted-verified', candidate: uploaded.id, baseline_traffic: 100 };
  }

  assert.match(candidate ?? '', UUID, 'Candidate version ID required');
  const deploy = (version, message) => request(paths.deployments, {
    method: 'POST', body: { strategy: 'percentage', versions: [{ version_id: version, percentage: 100 }], annotations: { 'workers/message': message } },
  });
  const rollback = async reason => {
    await deploy(pins.baseline, 'MY MMD V Final preview rollback run ' + runId);
    assert.equal(activeVersion(await request(paths.deployments)).version, pins.baseline, 'Rollback not confirmed');
    report(JSON.stringify({ status: 'rolled-back', version: pins.baseline, reason }));
  };

  if (operation === 'rollback') {
    assert.equal(activeVersion(await request(paths.deployments)).version, candidate, 'Production is not on this candidate');
    checkCandidate(await request(paths.artifact(pins.baseline)), await request(paths.artifact(candidate)));
    await rollback('requested');
    return { status: 'rolled-back', version: pins.baseline };
  }

  assert.equal(operation, 'promote', 'Unknown operation');
  const { artifact } = await readBaseline(request);
  checkCandidate(artifact, await request(paths.artifact(candidate)));
  await deploy(candidate, 'MY MMD V Final preview promotion run ' + runId);
  try {
    assert.equal(activeVersion(await request(paths.deployments)).version, candidate, 'Candidate not at 100%');
    await retry(check);
    assert.equal(activeVersion(await request(paths.deployments)).version, candidate, 'Traffic changed during smoke');
  } catch (error) {
    await rollback(error.message);
    throw error;
  }
  return { status: 'promoted-smoke-passed', version: candidate, rollback: pins.baseline, member_phone_check: 'required' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env;
  const operation = e.OPERATION;
  assert.ok(['prepare', 'upload', 'promote', 'rollback'].includes(operation), 'Unknown operation');
  const write = operation !== 'prepare';
  if (write) {
    assert.equal(e.GITHUB_EVENT_NAME, 'workflow_dispatch');
    assert.equal(e.GITHUB_REF, 'refs/heads/main');
    assert.equal(e.GITHUB_ACTOR, 'mmdprive');
    assert.equal(e.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(e.APPROVED_WORKFLOW_SHA, e.GITHUB_SHA);
  }
  const result = await run({
    operation, candidate: e.CANDIDATE_VERSION || undefined, runId: e.GITHUB_RUN_ID ?? '0',
    request: cloudflare(write ? e.CLOUDFLARE_API_TOKEN : e.CF_READ_TOKEN, fetch, { write }),
  });
  console.log(JSON.stringify(result, null, 2));
  if (e.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(e.GITHUB_STEP_SUMMARY, '```json\n' + JSON.stringify(result, null, 2) + '\n```\n');
  }
}
