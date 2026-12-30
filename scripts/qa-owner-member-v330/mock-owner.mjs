import fs from 'node:fs';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {manifest,preflight,sha,pin} from './upload-only.mjs';
import {compose} from '../../isolated-qa-staging-worker/qa/kenji-membership/compose-private-renew22.mjs';
const m=manifest();
assert.equal(m.release_ready,false);
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
const base=JSON.parse(fs.readFileSync(0,'utf8'));
assert(Object.values(base).every(v=>typeof v==='string'));
const modules=Object.fromEntries(Object.entries(base).map(([k,v])=>[k,sha(v)]));
// Mock-only overlay: never change the release manifest or its live preflight.
const version=process.argv[3]||String(m.baseline.number);
const current=version==='426';
const replay=version==='342'||current;
assert(replay || version===String(m.baseline.number));
const expected={...m.baseline.modules};
const delta={...m.delta};
if(version==='342'){
  assert.equal(m.baseline.hash,'a58ad6f45a53297eae335d1c9ab19f3d5aab3726a21cdca9ab8f27c986728e0e');
  Object.assign(expected,{
    "liff-home-return-shell.mjs": "a0448e07c324a5c7d7039ebce1ad035c44c107786984ee8aca1f28f7776ec9f5",
    "entry3250.mjs": "ac1726549f473abcca161a57bd2a8c011d4f379e216ec9a8c536390cd1d6db46",
    "gateway.mjs": "d66ef326565469510c1dfb73883de3b8077565d47de7728998a04966f2f51d0a"
});
  delta[m.baseline.entry]='fe5a23df3a53fb7699c0ef542d5f4135e65c26893ca947587c16b7c120ab0b47';
}
if(current){
  assert.equal(Object.keys(base).length,139);
  assert.equal(pin(base),'5f8bcce5acd23284143f4932fe6d62f94684db0fd8a5ea3d2bbe182157b8c68d');
  Object.assign(expected,modules);
  for(const k of Object.keys(expected))if(!Object.hasOwn(modules,k))delete expected[k];
  delta['entry3250.mjs']='9f82bd6e114d03c748c3735b01598b632e7a42cf432e049a0fbccc2f75891a52';
  delta['kenji-cta-qa.mjs']='a55c15b5a8eca9816bc41228bc500ef9f305ab4c60815f033e8923695b1aacad';
  delta['owner-member-check.mjs']='9715db71c8720b69aeb093e95dfcf4ecd8d0ed4509d82ae4f2268efc920fbf1c';
}
assert.deepEqual(modules,expected);
assert.equal(m.model_enabled,false);
assert.equal(m.send_locked,true);
assert.equal(m.keep_assets,true);
assert.equal(m.owner_approval_required,true);
assert.equal(m.target,'mmd-isolated-qa-staging');
if(!replay)preflight(m,{target:m.target,account:m.account,baseline:{...m.baseline,modules,hash:pin(base)}});
const entry=m.baseline.entry, anchor='async fetch(r,e,c){const uRecent=new URL(r.url);';
assert.equal(base[entry].split(anchor).length,2);
assert(!('owner-member-check.mjs' in base));
const code={...compose(base),'owner-member-check.mjs':read('owner-member-check.mjs')};
code[entry]="import {checkPath,checkOwnerMember} from './owner-member-check.mjs';\n"+
  base[entry].replace(anchor,anchor+'\nif(uRecent.pathname===checkPath)return checkOwnerMember(r,e);');
assert.deepEqual(Object.keys(code).filter(k=>base[k]!==code[k]).sort(),Object.keys(m.delta).sort());
for(const [name,h] of Object.entries(delta))assert.equal(sha(code[name]),h,name);
const expectedMock=sha(JSON.stringify(Object.entries({...expected,...delta}).sort()));
assert.equal(pin(code),expectedMock);
if(!replay)assert.equal(expectedMock,m.candidate.hash);
const member=fs.readFileSync(process.argv[2],'utf8');
assert.equal(sha(member),m.reference['/liff-payment/member.js']);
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
const mods={'test.mjs':read('owner-member-check.test.mjs'),
 'fixtures.mjs':'export const member='+JSON.stringify(member)+',served='+JSON.stringify(served)+',tokens='+JSON.stringify(tokens)+',replay='+replay+';'};
for(const [name,z] of Object.entries(code)) mods['q/'+name]=z;
const cert=`export default {fetch(r){const u=new URL(r.url);if(r.method==='GET' && u.origin==='https://api.airtable.com' && u.pathname.endsWith('/tblRxTSGFu6QZsZge'))return Response.json({records:[{fields:{'QA Client':'qa-private-line-second-fixture',Home:'Private',Active:true}}]});if(r.url!=='https://malemodel-bkk.cloudflareaccess.com/cdn-cgi/access/certs'||r.method!=='GET'||r.headers.has('cookie')||r.headers.has('cf-access-jwt-assertion'))throw Error('denied');return Response.json({keys:[${JSON.stringify(jwk)}]})}}`;
assert(!process.env.MINIFLARE_WORKERD_CONFIG_DEBUG,'disk debug disabled for memory-only tests');
const {serializeConfig}=createRequire(import.meta.url)('miniflare');
const service=(name,sources)=>({name,worker:{
  compatibilityDate:m.baseline.runtime.compatibility_date,globalOutbound:{name:'mock'},
  modules:Object.entries(sources).map(([name,esModule])=>({name,esModule}))
}});
const input=serializeConfig({services:[service('trial',mods),service('mock',{'cert.mjs':cert})]});
const result=spawnSync('workerd',['test','--binary','-'],{input,encoding:'utf8'});
if(result.error)throw result.error;
const log=result.stdout+result.stderr;
console.log(log.slice(0,900));
assert.equal(result.status,0);
assert.match(log,/owner checks 36\b/);
if(replay)assert.match(log,/unlinked checks 4/);
assert.match(log,/combined checks 3; jobEvidence PASS/);
console.log({version,baseline:pin(base),memory_only:true,release_ready:false,model_enabled:false,send_locked:true,static_asset_bytes:'NOT_PROVEN'});
