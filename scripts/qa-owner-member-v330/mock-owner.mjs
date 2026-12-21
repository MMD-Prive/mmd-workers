import fs from 'node:fs';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
const sha=x=>createHash('sha256').update(x).digest('hex');
const hashes=o=>Object.fromEntries(Object.entries(o).map(([n,z])=>[n,sha(z)]).sort());
const pin=o=>sha(JSON.stringify(Object.entries(hashes(o)).sort()));
// Local only. Pass a pinned v330 module map on stdin and original member.js as argv[2].
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
const base=JSON.parse(fs.readFileSync(0,'utf8'));
assert.equal(pin(base),'d8a4448258ff5a075d7454bd8c362dd878d154f93d2bb150d41b2f45f9011894');
const entry='entry3250.mjs', anchor='async fetch(r,e,c){const uRecent=new URL(r.url);';
assert.equal(base[entry].split(anchor).length,2);
assert(!('owner-member-check.mjs' in base));
const code={...base,'owner-member-check.mjs':read('owner-member-check.mjs')};
code[entry]="import {checkPath,checkOwnerMember} from './owner-member-check.mjs';\n"+
  base[entry].replace(anchor,anchor+'\nif(uRecent.pathname===checkPath)return checkOwnerMember(r,e);');
const member=fs.readFileSync(process.argv[2],'utf8');
assert.equal(sha(member),'3bd8332de9970c812c04aafed774815aeba581e66b34971985834f126ec40c8a');
const prefix='  if (pathname === "/liff-payment/member.js") return new Response(';
const line=base['isolated-qa-staging-worker/sigil-member-entry.mjs'].split('\n').find(l=>l.startsWith(prefix));
const served=JSON.parse(line.slice(prefix.length,line.lastIndexOf(', {headers:')));
assert.equal(sha(served),'8576234723974cd8c5e33339c3193d1841f480ea53192b7d0bb33375f459c1e2');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'mock'};
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const now=Math.floor(Date.now()/1000);
const tokens={};
for(const [label,patch] of Object.entries({owner:{},other:{email:'other@example.invalid'},expired:{exp:now-60},future:{nbf:now+600},wrongAud:{aud:['other']},wrongIssuer:{iss:'https://other.invalid'},invalidSignature:{}})){
 const data=enc({alg:'RS256',kid:'mock'})+'.'+enc({iss:'https://malemodel-bkk.cloudflareaccess.com',aud:['qa-test'],email:'owner@example.invalid',exp:now+300,...patch});
 tokens[label]=data+'.'+sign('sha256',Buffer.from(label==='invalidSignature'?data+'x':data),privateKey).toString('base64url');
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-member-'));
const mods={'test.mjs':read('owner-member-check.test.mjs'),
 'fixtures.mjs':'export const member='+JSON.stringify(member)+',served='+JSON.stringify(served)+',tokens='+JSON.stringify(tokens)+';'};
for(const [name,z] of Object.entries(code)) mods['q/'+name]=z;
const list=Object.entries(mods).map(([n,z],i)=>{
 fs.writeFileSync(tmp+'/m'+i+'.mjs',z,{mode:0o600});
 return '(name='+JSON.stringify(n)+',esModule=embed "m'+i+'.mjs")';
});
fs.writeFileSync(tmp+'/cert.mjs',`export default {fetch(r){if(r.url!=='https://malemodel-bkk.cloudflareaccess.com/cdn-cgi/access/certs'||r.method!=='GET'||r.headers.has('cookie')||r.headers.has('cf-access-jwt-assertion'))throw Error('denied');return Response.json({keys:[${JSON.stringify(jwk)}]})}}`);
fs.writeFileSync(tmp+'/test.capnp',`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services = [
(name="trial",worker=(compatibilityDate="2026-11-09",globalOutbound="mock",modules=[${list}])),
(name="mock",worker=(compatibilityDate="2026-11-09",globalOutbound="mock",modules=[(name="cert.mjs",esModule=embed "cert.mjs")]))
]);`);
const result=spawnSync('workerd',['test','test.capnp'],{cwd:tmp,encoding:'utf8'});
if(result.error)throw result.error;
const log=result.stdout+result.stderr;
console.log(log.slice(0,900));
assert.equal(result.status,0);
assert.match(log,/owner checks 36\b/);
console.log({version:330,baseline:pin(base),mock:pin(code),release_ready:false,model_enabled:false,send_locked:true,static_asset_bytes:'NOT_PROVEN'});
