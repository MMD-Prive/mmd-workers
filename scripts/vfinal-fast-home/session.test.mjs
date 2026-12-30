import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {finish} from './session-boundary.mjs';
import {home, memberPages, gateway, qaEntry} from './compose.mjs';

const primary='__Host-mmd_liff_session';
const prefix='__Host-mmdHomeEpoch=';
function response(name,value) {
  const headers=new Headers();
  headers.append('set-cookie','theme=dark; Path=/');
  headers.append('set-cookie',name+'='+value+'; Path=/; HttpOnly; Secure; Max-Age='+(value?900:0));
  return new Response(null,{headers});
}
function marker(res) {
  const cookies=res.headers.getSetCookie();
  assert.ok(cookies.includes('theme=dark; Path=/'));
  const epochs=cookies.filter(c=>c.startsWith(prefix));
  assert.equal(epochs.length,1);
  assert.match(epochs[0],/; Secure; Path=\/; SameSite=Strict/);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  return epochs[0].split(';')[0].slice(prefix.length);
}

for(const name of [primary,'__Host-mmd-qa','__Host-sigil_qa_liff']){
  test(name+' issues a fresh opaque marker and clears on logout',async()=>{
    const options={qa:name!==primary};
    const issue=async value=>marker(await finish(response(name,value),options));
    const first=await issue('first');
    assert.match(first,/^[a-f0-9]{64}$/);
    assert.notEqual(first,await issue('other'));
    assert.equal(await issue(''),'');
  });
}

test('session continuity during rotation, separate epoch for re-login',async()=>{
  const issue=async (token,tag)=>{
    const upstream=await finish(response(primary,token),{sessionEpoch:async()=>tag});
    return marker(await finish(upstream,{forward:true}));
  };
  const a=await issue('one','a'.repeat(64));
  assert.equal(a,await issue('two','a'.repeat(64)));
  assert.notEqual(a,await issue('three','b'.repeat(64)));
  assert.notEqual(a,await issue('four',null));
});

test('no orphan marker from a suppressed session clear',async()=>{
  const out=await finish(response('__Host-mmdHomeEpoch','stale'),{forward:true});
  assert.deepEqual(out.headers.getSetCookie(),['theme=dark; Path=/']);
});

test('reject unknown Worker inputs before editing',()=>{
  for(const compose of [memberPages,gateway,qaEntry])assert.throws(()=>compose({}),/drift/);
  const entry='entry3250.mjs';
  const text=readFileSync(new URL('../../isolated-qa-staging-worker/'+entry,import.meta.url),'utf8');
  assert.match(qaEntry({[entry]:text})[entry],/wrap\(qaEntry,\{qa:true\}\)/);
  assert.throws(()=>qaEntry({[entry]:text+' '}),/drift/);
});

test('pinned Home uses original Christmas portraits and card before hero',()=>{
  const files=home();
  for(const [name,data] of files)if(name.endsWith('.js'))new Script(data.toString());
  assert.match(files.get('next-lv.js').toString(),/hero\.before\(card\)/);
  for(const name of ['curated-now.webp','sigil-now.webp']){
    assert.equal(files.get(name).toString('ascii',8,12),'WEBP');
    assert.ok(files.get('vfinal-production.css').toString().includes(name));
  }
  const runtime=files.get('next-runtime.js').toString();
  assert.ok(!runtime.includes('/member/api/liff/profile'));
  assert.match(runtime,/await load\('membership'/);
});
