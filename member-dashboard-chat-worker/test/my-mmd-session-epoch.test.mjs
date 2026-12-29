import test from 'node:test';
import assert from 'node:assert/strict';
import {withAccountEpoch} from '../src/my-mmd-session-epoch.mjs';

for(const name of ['__Host-mmd_liff_session','__Host-mmd-qa','__Host-sigil_qa_liff']) {
 test(`issuing or clearing ${name} changes the browser signal without exposing the session`,async()=>{
  const app={fetch:async()=>{const h=new Headers();h.append('Set-Cookie',`${name}=fixture; Path=/; Secure; HttpOnly`);h.append('Set-Cookie','other=value; Path=/');return new Response('ok',{headers:h})}};
  const r=await withAccountEpoch(app).fetch(new Request('https://example.com'));
  const cookies=r.headers.getSetCookie();
  assert.equal(cookies.length,3);assert.match(cookies[2],/^__Host-mmd-account-epoch=[a-f0-9]{32}; Path=\/; Secure; SameSite=Strict$/);
  assert.doesNotMatch(cookies[2],/fixture/);assert.equal(await r.text(),'ok');
 });
}
test('unrelated responses and cookies are unchanged',async()=>{
 const response=new Response('ok',{headers:{'Set-Cookie':'other=value; Path=/'}});
 assert.equal(await withAccountEpoch({fetch:async()=>response}).fetch(new Request('https://example.com')),response);
});
