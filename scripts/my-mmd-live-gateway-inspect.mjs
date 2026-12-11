// Read-only snapshot of the Production Gateway version that serves traffic now.
// It lists the version's modules and bindings and saves the two Next LV modules
// plus the main module (to read how routes are ordered),
// so the Next LV release can be planned against what is actually live.
// Secret values are never read: secret bindings are reported by name and type only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ACCOUNT = 'b176eda1172b741fd2e58904cc9d77c5';
const SCRIPT = 'member-dashboard-chat-worker';
const WORKER_ID = '0879743e79f14eb1999a93cabe328397';
const API = 'https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT;
export const NEXT_LV_MODULES = ['my-mmd-next-lv-pinned-origin.js', 'my-mmd-production-next-lv.js'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function readOnlyRequest(token, fetcher = fetch) {
  assert.ok(token, 'Add the read-only Cloudflare token as secret MMD_CLOUDFLARE_WORKERS_READ_TOKEN');
  return async path => {
    assert.ok(path.startsWith('/workers/'), 'Outside the Workers read scope');
    const response = await fetcher(API + path, {
      method: 'GET', headers: { authorization: 'Bearer ' + token }, redirect: 'error',
      signal: AbortSignal.timeout(90_000),
    });
    const body = await response.json();
    if (!response.ok || body.success !== true) {
      const codes = body.errors?.map(error => error.code).filter(Number.isInteger) ?? [];
      throw new Error('Cloudflare GET returned HTTP ' + response.status + ' (codes: ' + codes.join(', ') + ')');
    }
    return body.result;
  };
}

// Plain-text variables are configuration, not secrets, but only MY MMD ones are
// relevant here; other values are left out of the report.
export function describeBinding(binding) {
  const out = { name: binding.name, type: binding.type };
  if (binding.type === 'service') Object.assign(out, { service: binding.service, environment: binding.environment ?? null });
  if (binding.type === 'plain_text' && /^MY_MMD_/.test(binding.name)) out.text = binding.text;
  return out;
}

export async function inspect(request) {
  const deployments = await request('/workers/scripts/' + SCRIPT + '/deployments');
  const latest = [...deployments.deployments].sort((a, b) => b.created_on.localeCompare(a.created_on))[0];
  assert.equal(latest.versions.length, 1, 'Traffic is split across versions');
  assert.equal(latest.versions[0].percentage, 100, 'Active version is not at 100%');
  const versionId = latest.versions[0].version_id;
  const version = await request('/workers/workers/' + WORKER_ID + '/versions/' + versionId + '?include=modules');
  assert.equal(version.id, versionId);
  const modules = version.modules.map(module => {
    const bytes = Buffer.from(module.content_base64, 'base64');
    return { name: module.name, content_type: module.content_type, bytes: bytes.length, sha256: sha(bytes), content: bytes };
  });
  return {
    report: {
      worker: SCRIPT,
      deployment: latest.id,
      version: versionId,
      created_on: version.created_on ?? null,
      main_module: version.main_module,
      annotations: version.annotations ?? {},
      modules: modules.map(({ content, ...rest }) => rest),
      bindings: (version.bindings ?? []).map(describeBinding).sort((a, b) => a.name.localeCompare(b.name)),
    },
    // Route code, not art: the main module, the Next LV modules and every other
    // JavaScript module under 64 KB (member-home, kenji-home-link, ...).
    nextLv: modules.filter(module => NEXT_LV_MODULES.includes(module.name) || module.name === version.main_module ||
      (/javascript/.test(module.content_type) && module.bytes < 64 * 1024)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  assert.ok(out, 'Output directory required');
  const { report, nextLv } = await inspect(readOnlyRequest(process.env.CF_READ_TOKEN));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'live-gateway.json'), JSON.stringify(report, null, 2) + '\n');
  for (const module of nextLv) writeFileSync(join(out, module.name), module.content);
  const lines = [
    '### Live Gateway ' + report.version,
    '',
    '| Module | Bytes | sha256 |', '|---|---:|---|',
    ...report.modules.map(m => `| ${m.name} | ${m.bytes} | \`${m.sha256.slice(0, 16)}…\` |`),
    '',
    'Bindings: ' + report.bindings.length + '. Next LV related:',
    ...report.bindings.filter(b => /NEXT_LV|MY_MMD_PRODUCTION/.test(b.name) || /next-lv/.test(b.service ?? ''))
      .map(b => '- `' + b.name + '` ' + b.type + (b.service ? ' → ' + b.service : '') + (b.text !== undefined ? ' = `' + b.text + '`' : '')),
    '',
    'Saved modules: ' + (nextLv.map(m => m.name).join(', ') || 'none'),
  ];
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n', { flag: 'a' });
  console.log(lines.join('\n'));
}
