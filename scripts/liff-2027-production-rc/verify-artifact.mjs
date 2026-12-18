#!/usr/bin/env node
// Production Artifact Regression for the LIFF 2027 signup RC.
// Runs the exported live member-pages-worker (a58c8ed3 baseline; entrypoint bytes equal 5a1b2c89) and the composed RC in
// Miniflare side by side, with all outbound network blocked, and compares
// responses route by route. Needs `miniflare` (not a repo dependency):
//   npm i --no-save miniflare@4
//   node scripts/liff-2027-production-rc/verify-artifact.mjs --modules <export>/modules --rc <rc-entry.js> --out <result.json>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith('--') ? acc.concat([[v.slice(2), all[i + 1]]]) : acc), []));
const require = createRequire(path.resolve(args.require || process.cwd(), 'noop.js'));
const { Miniflare } = require('miniflare');
const ENTRY = 'model-console-live-entrypoint.js';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function moduleList(dir, entryContents) {
  const files = [];
  (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.m?js$/.test(f.name)) files.push(p) } })(dir);
  const entry = path.join(dir, ENTRY);
  return [{ type: 'ESModule', path: entry, contents: entryContents ?? fs.readFileSync(entry, 'utf8') }, ...files.filter((f) => f !== entry).map((p) => ({ type: 'ESModule', path: p, contents: fs.readFileSync(p, 'utf8') }))];
}
const normalize = (text) => text
  .replace(/nonce-[a-f0-9]{32}/g, 'nonce-N').replace(/nonce="[a-f0-9]{32}"/g, 'nonce="N"')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'UUID')
  .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, 'TS').replace(/\b1[789]\d{11}\b/g, 'MS')
  .replace(/LIFF[A-Z]*-[0-9A-F]{8,}/g, 'BOUNDARY').replace(/"(?:request_id|ref|trace_id)":"[^"]*"/g, '"ID":"X"');

const REQUESTS = [
  ['GET', '/member/liff'], ['GET', '/member/liff?intent=signup&view=signup'], ['GET', '/member/liff?intent=signup'],
  ['GET', '/member/liff?intent=renew'], ['GET', '/member/liff?intent=status&view=overview'], ['GET', '/member/liff?intent=status'],
  ['GET', '/member/liff?view=signup22'], ['GET', '/member/liff?intent=renew&view=package'], ['GET', '/member/liff?intent=status&view=signup22'], ['HEAD', '/member/liff?intent=signup&view=signup'], ['POST', '/member/liff?intent=signup&view=signup22'],
  ['GET', '/member/liff?liff.state=' + encodeURIComponent('?intent=signup&view=signup')],
  ['GET', '/member/api/liff/public-membership/catalog'], ['POST', '/member/api/liff/start'], ['POST', '/member/api/liff/package'],
  ['POST', '/member/api/liff/payment-intent'], ['GET', '/member/api/liff/profile'], ['GET', '/member/api/liff/renewal/offer'], ['POST', '/member/api/liff/renewal/purchase'], ['GET', '/member/api/liff/status'], ['GET', '/member/api/liff/private-membership'], ['GET', '/member/api/liff/welcome-context'],
  ['GET', '/api/member/app/session/current'], ['GET', '/api/member/app/membership'], ['GET', '/member/payments'],
  ['GET', '/member/points'], ['GET', '/member'], ['GET', '/'], ['GET', '/member/renew'], ['GET', '/sigil/pay?t=x'], ['GET', '/pay/checkout?t=x']
];
const RC_ONLY = [
  ['GET', '/member/liff?intent=signup&view=signup22'],
  ['GET', '/member/liff?liff.state=' + encodeURIComponent('?intent=signup&view=signup22')],
  ['HEAD', '/member/liff?intent=signup&view=signup22'],
  ['GET', '/member/liff?signup22_asset=style.css'], ['GET', '/member/liff?signup22_asset=' + encodeURIComponent('assets/hero/public-welcome.webp')],
  ['GET', '/member/liff?signup22_asset=nope'],
  ['GET', '/member/liff?intent=renew&view=renew22'], ['GET', '/member/liff?intent=status&view=status22'],
  ['GET', '/member/api/liff/private-membership/catalog'], ['POST', '/member/api/liff/private-membership/catalog']
];

async function run(modules, requests) {
  const outbound = [];
  const mf = new Miniflare({
    modules: modules.map((m) => ({ ...m, path: path.resolve(m.path) })), modulesRoot: path.resolve(args.modules),
    compatibilityDate: '2026-06-20', compatibilityFlags: [], // live member-pages-worker runtime settings
    bindings: { LIFF_ID: '1234567890-TESTLIFF' },
    outboundService: (req) => { outbound.push(new URL(req.url).host); return new Response('blocked', { status: 599 }) }
  });
  const rows = [];
  try {
    for (const [method, p] of requests) {
      const r = await mf.dispatchFetch('https://mmdbkk.com' + p, { method, redirect: 'manual', headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: method === 'POST' ? '{}' : undefined });
      const body = Buffer.from(await r.arrayBuffer());
      const headers = [...r.headers].filter(([k]) => !['date', 'cf-ray', 'set-cookie'].includes(k)).map(([k, v]) => k + ':' + normalize(v)).sort().join('\n');
      const isText = /text|json|javascript|css|svg/.test(r.headers.get('content-type') || '');
      if (args.dump && requests.length > REQUESTS.length && rows.length >= REQUESTS.length) fs.writeFileSync(path.join(args.dump, 'rc-only-' + (rows.length - REQUESTS.length) + '.bin'), body);
      rows.push({ method, path: p, status: r.status, type: r.headers.get('content-type'), csp: r.headers.get('content-security-policy') ? 'present' : 'absent', cache: r.headers.get('cache-control'), bytes: body.length, body_sha256: sha(body), normalized_sha256: sha(headers + '\n\n' + (isText ? normalize(body.toString('utf8')) : body.toString('base64'))) });
    }
  } finally { await mf.dispose() }
  return { rows, outbound_hosts: [...new Set(outbound)].sort() };
}

const baselineModules = moduleList(args.modules);
const rcEntry = fs.readFileSync(args.rc, 'utf8');
const rcModules = moduleList(args.modules, rcEntry);
const base1 = await run(baselineModules, REQUESTS);
const base2 = await run(baselineModules, REQUESTS);
const RC_REQUESTS = [...REQUESTS, ...RC_ONLY];
const rc = await run(rcModules, RC_REQUESTS);
const result = {
  schema: 'mmd.liff-2027.production-rc.artifact-regression.v1',
  baseline_entry_sha256: sha(fs.readFileSync(path.join(args.modules, ENTRY))),
  rc_entry_sha256: sha(rcEntry),
  other_modules: baselineModules.slice(1).map((m) => ({ path: path.relative(args.modules, m.path), sha256: sha(m.contents) })),
  compared: REQUESTS.map(([method, p], i) => {
    const deterministic = base1.rows[i].normalized_sha256 === base2.rows[i].normalized_sha256;
    const same = base1.rows[i].normalized_sha256 === rc.rows[i].normalized_sha256 && base1.rows[i].status === rc.rows[i].status;
    return { method, path: p, baseline_status: base1.rows[i].status, rc_status: rc.rows[i].status, baseline_deterministic: deterministic, identical: same };
  }),
  rc_only: rc.rows.slice(REQUESTS.length),
  outbound_hosts: { baseline: base1.outbound_hosts, rc: rc.outbound_hosts }
};
result.summary = {
  routes_compared: result.compared.length,
  identical: result.compared.filter((r) => r.identical).length,
  differing: result.compared.filter((r) => !r.identical).map((r) => `${r.method} ${r.path}${r.baseline_deterministic ? '' : ' (baseline itself non-deterministic)'}`)
};
fs.writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ summary: result.summary, rc_only: result.rc_only.map((r) => `${r.method} ${r.path} -> ${r.status} ${r.type} ${r.bytes}B ${r.cache} csp:${r.csp}`), outbound_hosts: result.outbound_hosts }, null, 2));
