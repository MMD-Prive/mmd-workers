// node verify-qa-home-check.mjs <offline Member Pages module directory>
// Exercise the actual bundled dispatch, including IdentityPatch and the split GET reader.
import './qa-loader.mjs';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {prepareQaHomeCheck} from './prepare-qa-home-check.mjs';
import {QA} from './shared.mjs';

assert(process.argv[2], 'Provide the offline staging module directory');
const dir=pathToFileURL(resolve(process.argv[2])+'/');
const entry='model-console-live-entrypoint.js';
const names=[entry,'member-reads-3522.mjs','qa-receipt-pages.mjs','vfinal-line-qa-entry.mjs','qa-session-store.mjs'];
const files=Object.fromEntries(names.map(n=>[n,readFileSync(new URL(n,dir),'utf8')]));
const worker='member-pages-worker-staging', base='508ce510-a56d-4b6e-acdf-29bd5f853d92';
const delta=prepareQaHomeCheck(worker,base,files);
assert.deepEqual(Object.keys(delta),[entry]);
assert.throws(()=>prepareQaHomeCheck('other',base,files));
assert.throws(()=>prepareQaHomeCheck(worker,'drift',files));
for(const n of names) assert.throws(()=>prepareQaHomeCheck(worker,base,{...files,[n]:files[n]+' '}));

const url=new URL(entry,dir).href;
const hook=registerHooks({load(specifier,ctx,next){
  if (specifier===url+'?fixed') return {shortCircuit:true,format:'module',source:delta[entry]};
  return next(specifier,ctx);
}});
const {createVFinalLineQaEntry}=await import(new URL('vfinal-line-qa-entry.mjs',dir));
const original=(await import(url)).default;
const updated=(await import(url+'?fixed')).default;
hook.deregister();

const sub='U'+'b'.repeat(32);
const verify=async()=>Response.json({sub,aud:'2012247942',exp:Date.now()/1000+120});
const kv=new Map();
const env={
  VFINAL_QA_SESSIONS:{
    async get(k,t){const x=kv.get(k);return x&&t==='json'?JSON.parse(x):x??null;},
    async put(k,v){kv.set(k,v);},async delete(k){kv.delete(k);}
  },
  VFINAL_QA_LINE_SESSION_SECRET:crypto.randomUUID(),VFINAL_QA_RESOLVER_SECRET:crypto.randomUUID(),
  VFINAL_QA_AUTHORITY:{isApprovedLineSubject:id=>id===sub,allowsSigilSubject:id=>id===sub,allowsCuratedSubject:()=>false},
  VFINAL_QA_MEMBER_RESOLVER:{async fetch(req){
    const {line_user_id,purpose}=await req.json();
    assert.equal(line_user_id,sub);
    const data={member_exists:true};
    if(purpose==='liff_member_profile_read'){
      data.member_id='offline-member';
      data.profile={member_id:data.member_id,tier:'Premium',membership_status:'active',
        membership_worlds:{schema:'member_worlds_v1',public:{state:'none',tier:null,expiresAt:null},
          sigil:{state:'active',tier:'Premium',expiresAt:'2099-03-31'}}};
    } else assert.equal(purpose,'liff_identity_resolution');
    return Response.json({ok:true,data});
  }},
  VFINAL_QA_TRUST_FIXTURE:{fetch:async()=>Response.json({records:[]})}
};

const start=(handle,check=true)=>handle(new Request(QA+'/member/api/liff/start',{
  method:'POST',body:new URLSearchParams({id_token:'offline-only'}),
  headers:{origin:'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev',
    ...(check?{'x-mmd-home-check':'start'}:{})}
}),env,{});
const before=await start(createVFinalLineQaEntry(original,verify));
assert.equal(before.status,503);
assert.equal((await before.json()).error.code,'QA_HOME_CHECK_UNAVAILABLE');
const handle=createVFinalLineQaEntry(updated,verify);
const normal=await start(handle,false);
assert.equal(normal.status,200);
assert.doesNotMatch(await normal.text(),/home_check/);
async function begin(){
  const r=await start(handle);
  assert.equal(r.status,200);
  const check=(await r.text()).match(/"home_check":"([a-f0-9]{64})"/)?.[1];
  const cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  assert(check&&cookie);
  return {check,cookie};
}
const a=await begin(), b=await begin();
assert(a.check!==b.check);
const profile=check=>handle(new Request(QA+'/member/api/liff/profile',{
  headers:{cookie:b.cookie,'x-mmd-home-check':check}
}),env,{});
const mismatch=await profile(a.check);
assert.equal(mismatch.status,401);
assert.equal(mismatch.headers.has('set-cookie'),false);
const valid=await profile(b.check);
assert.equal(valid.status,200);
assert.equal((await valid.json()).data.home_checked,true);
console.log('PASS bundled QA start 503 -> 200, ordinary entry unchanged, stale check 401, current profile 200');
