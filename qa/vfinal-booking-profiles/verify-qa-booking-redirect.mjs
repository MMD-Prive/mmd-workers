// Run with a sanitized offline Member Pages module directory, the QA services
// module, and a workerd executable. No hosted session or credentials required.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,posix,resolve} from 'node:path';
import {prepareQaBookingRedirect} from './prepare-qa-booking-redirect.mjs';

const [dir,service,workerd='workerd']=process.argv.slice(2);
assert(dir && service,'Supply the sanitized staging bundle and offline QA services file');
const worker='member-pages-worker-staging',base='8ad4a3e8-ee89-4f1d-b50f-11a728cd04d0';
const hash=s=>createHash('sha256').update(s).digest('hex');
const modules=new Map();
function add(name) {
  if(modules.has(name))return;
  assert(/^[\w./-]+$/.test(name) && !name.startsWith('/') && !name.split('/').includes('..'));
  const source=readFileSync(resolve(dir,name),'utf8');
  modules.set(name,source);
  for(const [,ref] of source.matchAll(/(?:from\s*|^import\s*)['"]([^'"\s]{1,140})['"]/gm)){
    if(ref.startsWith('.'))add(posix.join(posix.dirname(name),ref));
    else assert.equal(ref,'cloudflare:workers');
  }
}
add('qa-native-entry.mjs');
const files=Object.fromEntries(modules);
const preview='member-preview.mjs';
const patch=prepareQaBookingRedirect(worker,base,files);
assert.deepEqual(Object.keys(patch),[preview]);
assert.equal(hash(patch[preview]),'e8ff7d0a7fc3cf970a5b861a4835e753f6f7913dfa4b35a9ab306b23049d163a');
assert.throws(()=>prepareQaBookingRedirect('other',base,files));
assert.throws(()=>prepareQaBookingRedirect(worker,'other',files));
for(const name of [preview,'qa-receipt-pages.mjs','qa-native-entry.mjs','model-console-live-entrypoint.js','shared.mjs'])
  assert.throws(()=>prepareQaBookingRedirect(worker,base,{...files,[name]:files[name]+' '}));
const services=readFileSync(service,'utf8');
assert.equal(hash(services),'6a36a443006cf7e44f81aed5f62dc99b2bb8bbcdcd990e7856d5edc48c7a69f4');
const test=readFileSync(new URL('./qa-booking-redirect.worker.mjs',import.meta.url),'utf8');
const tmp=mkdtempSync(resolve('booking-qa-'));
const written=[];
function put(file,source){
  const path=join(tmp,file);
  writeFileSync(path,source,{flag:'wx',mode:0o600});
  written.push(path);
}
try {
  const list=new Map([['test.mjs',test],['hosted-service.mjs',services],...modules]);
  for(const [name,source] of list){
    mkdirSync(dirname(join(tmp,name)),{recursive:true});
    put(name,patch[name]??source);
  }
  const bundle=[...list.keys()].map(name=>'(name="'+name+'", esModule=embed "'+name+'")').join(',\n');
  put('test.capnp',`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services=[
 (name="qa",worker=(compatibilityDate="2026-06-20",globalOutbound="offline",modules=[${bundle}])),
 (name="offline",worker=(compatibilityDate="2026-06-20",modules=[(name="offline.mjs",esModule="export default { fetch(){throw Error('Offline only')} }")]))
]);`);
  execFileSync(workerd,['test','test.capnp'],{cwd:tmp,stdio:'inherit'});
} finally {
  for(const f of written)unlinkSync(f);
  const dirs=new Set([tmp]);
  for(const f of written)for(let p=dirname(f);p!==tmp;p=dirname(p))dirs.add(p);
  for(const p of [...dirs].sort((a,b)=>b.length-a.length))rmdirSync(p);
}
