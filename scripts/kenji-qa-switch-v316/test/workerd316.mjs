// Run: node test/workerd316.mjs <archive directory> <workerd binary>
import './whole-worker.mjs';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [dir,bin]=process.argv.slice(2);
const read=p=>readFileSync(p,'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
const bytes=read(join(dir,'candidate.json'));
assert.equal(hash(bytes),'10c38b779106aa6f2d91f6bbaefb02c3d80c217ba27066e408aaf21c545ae159');
const candidate=JSON.parse(bytes);
const manifest=JSON.parse(read(new URL('../release-manifest.json',import.meta.url)));
assert.equal(manifest.release_ready,false);
assert.equal(manifest.archive_sha256,hash(bytes));
assert.deepEqual(manifest.modules_sha256,Object.fromEntries(Object.entries(candidate).map(([n,v])=>[n,hash(v)])));
assert.deepEqual(manifest.baseline_modules_sha256,JSON.parse(read(join(dir,'sha.json'))));
assert.equal(manifest.entry,'entry3250.mjs');
assert.equal(manifest.compatibility_date,'2026-11-09');
const src=read(new URL('./smoke316.mjs',import.meta.url));
const test=src.slice(src.indexOf('const origin='))
 .replace("const worker=await assemble(async(input,init)=>{","globalThis.fetch=async(input,init={})=>{")
 .replace("});\nconst env=","};\nconst env=")
 .replaceAll('=sha(','=await sha(').replace('SHA256:sha(','SHA256:await sha(');
assert.ok(!test.includes('assemble('));
const driver=`import worker from './entry3250.mjs';
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function check(ok,what='assertion failed'){if(!ok)throw Error(what)}
const assert={ok:check,equal:(a,b)=>check(a===b,'expected '+b+' got '+a),notEqual:(a,b)=>check(a!==b),match:(s,r)=>check(r.test(s)),doesNotMatch:(s,r)=>check(!r.test(s))};
export default {async test(){
${test}
}};`;
// Generated Cap'n Proto test inputs only. No socket or internet service.
const tmp=mkdtempSync(join(dir,'local-test-'));
const modules=Object.entries({'local-test.mjs':driver,...candidate}).map(([name,v],i)=>{
 const file='module'+i+'.mjs';
 writeFileSync(join(tmp,file),v);
 return '(name = '+JSON.stringify(name)+', esModule = embed "'+file+'")';
});
const cfg=`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services = [
(name = "trial",worker=(compatibilityDate="2026-11-09",globalOutbound="deny",modules=[${modules.join(',\n')}])),
(name = "deny",worker=(compatibilityDate="2026-11-09",globalOutbound="deny",modules=[(name="deny.mjs",esModule="export default {fetch(){throw Error('network disabled')}}")]))
]);`;
writeFileSync(join(tmp,'test.capnp'),cfg);
const result=spawnSync(bin,['test','test.capnp','trial'],{cwd:tmp,encoding:'utf8',timeout:30000,env:{LANG:'C'}});
if(result.error) throw result.error;
const log=result.stdout+result.stderr;
console.log(log.slice(-1800));
assert.equal(result.status,0);
assert.match(log,/A → C → A PASS/);
