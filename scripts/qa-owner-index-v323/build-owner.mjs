import fs from 'node:fs';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
const sha=x=>createHash('sha256').update(x).digest('hex');
const hashes=o=>Object.fromEntries(Object.entries(o).map(([n,z])=>[n,sha(z)]).sort());
const pin=o=>sha(JSON.stringify(Object.entries(hashes(o)).sort()));
import {expected} from './index-binding.mjs';
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
// Usage: node build-owner.mjs /path/to/verified-v323-module-map.json
// Local tests only. No deployment credentials or network access needed.
const base=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
assert.equal(pin(base),'a83fee0f0d35958593d64829bb597560314c95201fc4dff13b213d41ccee65d0');
const entry='entry3250.mjs', anchor='async fetch(r,e,c){const uRecent=new URL(r.url);';
assert.equal(base[entry].split(anchor).length,2);
const code={...base};
for(const name of ['index-binding.mjs','owner-index-check.mjs']){
  assert(!(name in base));code[name]=read(name);
}
code[entry]="import {checkPath,checkOwnerIndex} from './owner-index-check.mjs';\n"+
  base[entry].replace(anchor,anchor+'\nif(uRecent.pathname===checkPath)return checkOwnerIndex(r,e);');
const html=read('../../isolated-qa-staging-worker/payment-ui/liff-payment/index.html');
assert.equal(sha(html),expected);
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'mock'};
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const now=Math.floor(Date.now()/1000);
const tokens={};
for(const [label,patch] of Object.entries({owner:{},other:{email:'other@example.invalid'},expired:{exp:now-60},future:{nbf:now+600},wrongAud:{aud:['other']},wrongIssuer:{iss:'https://other.invalid'},invalidSignature:{}})){
 const data=enc({alg:'RS256',kid:'mock'})+'.'+enc({iss:'https://malemodel-bkk.cloudflareaccess.com',aud:['qa-test'],email:'owner@example.invalid',exp:now+300,...patch});
 tokens[label]=data+'.'+sign('sha256',Buffer.from(label==='invalidSignature'?data+'x':data),privateKey).toString('base64url');
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-index-'));
const mods={'test.mjs':read('owner-index-check.test.mjs'),'index-binding.test.mjs':read('index-binding.test.mjs'),
 'index-binding.mjs':code['index-binding.mjs'],'fixtures.mjs':'export const html='+JSON.stringify(html)+',tokens='+JSON.stringify(tokens)+';'};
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
assert.match(log,/index checks 19\b/);
assert.match(log,/owner checks 28\b/);
assert.equal(pin(code),'e678a715db8dc1473027f88f44da562bbc59fb453def4cea5dfeb09976915df4');
const manifest={operation:'local_only',release_ready:false,model_enabled:false,send_locked:true,owner_approval_required:true,
 baseline:{version:323,id:'61b38239-a58f-45c1-b672-ae23809fff47',hash:pin(base)},
 candidate:{file:'qa-owner.json',hash:pin(code),modules:hashes(code)},delta:Object.keys(code).filter(k=>code[k]!==base[k]),
 keep_assets:true,static_asset_bytes:'NOT_PROVEN',index:{expected,live:'NOT_PROVEN'}};
// Keep artifacts outside the checkout.
for(const [name,data] of [['qa-owner.json',JSON.stringify(code)],['owner-manifest.json',JSON.stringify(manifest,null,2)+'\n']]){
 fs.writeFileSync(path.join(tmp,name),data,{flag:'wx',mode:0o600});
}
assert.equal(pin(JSON.parse(fs.readFileSync(path.join(tmp,'qa-owner.json'),'utf8'))),manifest.candidate.hash);
console.log(manifest.candidate.hash,manifest.delta,tmp);
