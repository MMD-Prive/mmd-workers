#!/usr/bin/env node
// Uploads the composed RC as a NEW member-pages-worker VERSION only. It never
// creates a deployment, so production traffic stays on the pinned baseline.
// Same guards as owned-job-3552-release/cloudflare-guarded-release.mjs: pinned
// latest/active version, exact module inventory, bindings inherited by name.
// Token: CLOUDFLARE_API_TOKEN, else the local wrangler OAuth login. Never printed.
//   node upload-preview-version.mjs --plan <plan.json> --modules <export>/modules [--overlay <dir>] --rc <rc-entry.js> [--commit <sha>] [--dry-run]
// --overlay: files here replace same-named modules from --modules (each is still hash-checked against the plan).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => v.startsWith('--') ? acc.concat([[v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]]) : acc, []));
const plan = JSON.parse(fs.readFileSync(args.plan, 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function token() {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  for (const p of [path.join(os.homedir(), 'Library/Preferences/.wrangler/config/default.toml'), path.join(os.homedir(), '.wrangler/config/default.toml'), path.join(os.homedir(), '.config/.wrangler/config/default.toml')]) {
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, 'utf8');
    const value = t.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1], expires = t.match(/^expiration_time\s*=\s*"([^"]+)"/m)?.[1];
    if (value && (!expires || Date.parse(expires) > Date.now() + 60000)) return value;
    if (value) throw Error('wrangler login expired: run `npx wrangler whoami` (or login) and retry');
  }
  throw Error('no Cloudflare credential found');
}
const auth = { authorization: 'Bearer ' + token() };
const base = `https://api.cloudflare.com/client/v4/accounts/${plan.account_id}/workers/scripts/${plan.worker}`;
async function api(p, init = {}) {
  const r = await fetch(base + p, { ...init, headers: { ...auth, ...(init.headers || {}) } });
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.success !== true) throw Error(`${init.method || 'GET'} ${p} -> ${r.status} ${JSON.stringify(j?.errors || j).slice(0, 300)}`);
  return j.result;
}
async function liveState() {
  const [deps, vers] = await Promise.all([api('/deployments'), api('/versions?per_page=1')]);
  const d = deps.deployments[0], v = (vers.items || vers)[0];
  return { deployment: d.id, active: d.versions.map((x) => [x.version_id, x.percentage]), latest: v.id };
}
function assertBaseline(s, label) {
  if (s.deployment !== plan.baseline.deployment || s.active.length !== 1 || s.active[0][0] !== plan.baseline.version || s.active[0][1] !== 100) throw Error(label + ': active deployment drift ' + JSON.stringify(s));
}
const pre = await liveState();
assertBaseline(pre, 'preflight');
if (pre.latest !== plan.baseline.version) throw Error('preflight: latest uploaded version is not the baseline (bindings would be inherited from ' + pre.latest + ')');
const files = [];
for (const m of plan.candidate_modules) {
  const overlay = args.overlay && fs.existsSync(path.join(args.overlay, m.name)) ? path.join(args.overlay, m.name) : null;
  const p = m.name === plan.main_module ? args.rc : overlay || path.join(args.modules, m.name);
  const bytes = fs.readFileSync(p);
  if (sha(bytes) !== m.sha256) throw Error('module hash mismatch: ' + m.name);
  files.push({ name: m.name, bytes, type: m.name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module' });
}
const metadata = {
  main_module: plan.main_module, compatibility_date: plan.compatibility_date, compatibility_flags: plan.compatibility_flags, usage_model: plan.usage_model,
  bindings: plan.inherit_bindings.map((name) => ({ name, type: 'inherit' })),
  annotations: { ...plan.annotations, ...(args.commit ? { 'workers/commit_sha': String(args.commit) } : {}) }
};
const summary = { preflight: pre, modules: files.length, bytes: files.reduce((n, f) => n + f.bytes.length, 0), main_sha256: plan.candidate_modules.find((m) => m.name === plan.main_module).sha256 };
if (args['dry-run']) { console.log(JSON.stringify({ dry_run: true, ...summary }, null, 2)); process.exit(0); }
const form = new FormData();
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
for (const f of files) form.append(f.name, new Blob([f.bytes], { type: f.type }), f.name);
const uploaded = await api('/versions', { method: 'POST', body: form });
const post = await liveState();
assertBaseline(post, 'postflight');
const detail = await api('/versions/' + uploaded.id);
console.log(JSON.stringify({ ...summary, uploaded_version: uploaded.id, number: uploaded.number, preview_url: uploaded.metadata?.has_preview ? 'see dashboard' : null, postflight: post, bindings: (detail.resources?.bindings || []).length, runtime: detail.resources?.script_runtime }, null, 2));
