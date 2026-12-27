// Run from this directory with the manifest-pinned v1 adapter in .build/pin.mjs.
// Keep its existing Preview authentication module unchanged, excluding its old UI and routes.
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PAYMENT_JOB_SUGGESTIONS_SCRIPT } from '../admin-worker/src/payment-job-suggestions.mjs';
const pin=readFileSync('.build/pin.mjs','utf8');
const manifest=JSON.parse(readFileSync('manifest.json','utf8'));
const expected=manifest.workers.find(w=>w.name==='mmd-money-control-3372-staging').bundle_sha256;
if(createHash('sha256').update(pin).digest('hex')!==expected)throw Error('wrong staging baseline');
const cut=pin.indexOf('// ../admin-worker/src/payment-job-suggestions.mjs');
if(cut<0 || !pin.slice(0,cut).trimEnd().endsWith('init_credential_bound_admin_session();'))throw Error('unexpected auth boundary');
writeFileSync('.build/auth.mjs',pin.slice(0,cut)+'export {admin_login_hero_worker_core_default as default,applyCredentialBoundAdminGate,readCredentialBoundAdminActor};\n');
writeFileSync('.build/suggest.mjs',PAYMENT_JOB_SUGGESTIONS_SCRIPT+'\nexport {suggestPaymentJobs};');
const entry=readFileSync('adapter.mjs','utf8')
  .replace('../admin-worker/src/admin-login-hero-worker-core.js','./.build/auth.mjs')
  .replace('../admin-worker/src/credential-bound-admin-session.js','./.build/auth.mjs');
const args=['--bundle','--format=esm','--target=es2022','--minify','--charset=utf8'];
const bin=process.env.ESBUILD || 'esbuild';
execFileSync(bin,[...args,'--external:./.build/auth.mjs','--metafile=.build/meta.json','--outfile=.build/entry.mjs'],{input:entry});
writeFileSync('.build/adapter.mjs',readFileSync('.build/entry.mjs','utf8').replaceAll('./.build/auth.mjs','./auth.mjs'));
execFileSync(bin,[...args,'fixtures.mjs','--outfile=.build/fixtures.mjs']);
