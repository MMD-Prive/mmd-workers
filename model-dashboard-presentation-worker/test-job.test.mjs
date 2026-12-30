import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/index.js';
import {testPath,testEndpoint} from './src/test-job.js';

const origin='https://mmdbkk.com', url=origin+testEndpoint;
const send=(request)=>worker.fetch(request,{MODEL_R5_FOLD_ENABLED:'true'});
const post=()=>new Request(url,{method:'POST',headers:{origin},body:new URLSearchParams({idToken:'offline'})});
const identity={iss:'https://access.line.me',aud:'2010864854',sub:'U'+'a'.repeat(32),exp:1800000000};
function clock(t){t.mock.method(Date,'now',()=>Date.parse('2026-12-28T12:00:00Z'))}
test('published LINE callback retains test target despite remembered old job',async t=>{
  clock(t);
  const entry=await send(new Request(url));
  assert.equal(entry.status,302);
  const line=new URL(entry.headers.get('location'));
  assert.equal(line.origin+line.pathname,'https://miniapp.line.me/2010864854-N34SgCqq/');
  assert.equal(line.searchParams.get('return_to'),testPath);
  const callback=origin+'/sigil/model/dashboard?liff.state='+encodeURIComponent(line.search)+'&access_token=offline';
  const response=await send(new Request(callback,{headers:{cookie:'mmd_model_selected_job_session=sess_oldjob1234; mmd_model_selected_job=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Doldjob','user-agent':'Line/15.0 iPhone'}}));
  const html=await response.text();
  assert.ok(html.includes('form.action='+JSON.stringify(testEndpoint)));
  assert.doesNotMatch(html,/selected-job\/handoff|sess_oldjob1234|model_dashboard_photos|v1\/model\/liff\/exchange/);
  assert.doesNotMatch(response.headers.get('set-cookie')||'',/mmd_model_selected_job/);
});
test('wrong LINE subject, audience or expired login cannot read fixture',async t=>{
  clock(t);
  for (const profile of [identity,{...identity,aud:'other'},{...identity,exp:1}]) {
    const check=t.mock.method(globalThis,'fetch',async()=>Response.json(profile));
    const result=await send(post());
    assert.equal(result.status,403);
    assert.doesNotMatch(await result.text(),/Per — TEST ONLY/);
    check.mock.restore();
  }
});
test('simulated matching digest only verifies LINE and renders a read-only fixture',async t=>{
  clock(t);
  const line=t.mock.method(globalThis,'fetch',async()=>Response.json(identity));
  t.mock.method(crypto.subtle,'digest',async()=>Buffer.from('f2e454da52b7199592aab46fb2e9e3c62b1cadf9957cd7bf8b62c94c62501be7','hex'));
  const result=await send(post());
  assert.equal(result.status,200);
  assert.equal(line.mock.callCount(),1);
  assert.equal(line.mock.calls[0].arguments[0],'https://api.line.me/oauth2/v2.1/verify');
  assert.equal(line.mock.calls[0].arguments[1].redirect,'manual');
  const html=await result.text();
  assert.match(html,/PER-1228-01/);assert.match(html,/Per — TEST ONLY/);
  assert.doesNotMatch(html,/<button|<form|<script|<a |photos|offline/i);
});
test('never follow a redirect from LINE verification',async t=>{
  clock(t);
  const verify=t.mock.method(globalThis,'fetch',async()=>Response.redirect('https://example.invalid/',307));
  assert.equal((await send(post())).status,403);
  assert.equal(verify.mock.callCount(),1);
  assert.equal(verify.mock.calls[0].arguments[1].redirect,'manual');
});
test('reject cross-origin, extra parameters and expired link before verification',async t=>{
  clock(t);
  const blocked=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected')});
  const req=post();req.headers.delete('origin');
  assert.equal((await send(req)).status,403);
  assert.equal((await send(new Request(url+'?other=1'))).status,404);
  Date.now.mock.mockImplementation(()=>Date.parse('2027-01-05'));
  assert.equal((await send(post())).status,410);
  assert.equal(blocked.mock.callCount(),0);
});
test('explicit Photos stays on Photos even with a remembered job',async t=>{
  clock(t);
  const response=await send(new Request(origin+'/sigil/model/dashboard?source=model_dashboard_photos',{
    headers:{cookie:'mmd_model_selected_job='+encodeURIComponent(testPath)+'; mmd_model_selected_job_session=sess_oldjob1234'}
  }));
  const html=await response.text();
  assert.ok(html.includes('/sigil/model/dashboard/photos'));
  assert.doesNotMatch(html,/qa\.PER-1228-01|selected-job\/handoff|sess_oldjob1234/);
});
test('LINE verification failure stops without a fallback to live jobs',async t=>{
  clock(t);
  const verify=t.mock.method(globalThis,'fetch',async()=>{throw Error('offline')});
  assert.equal((await send(post())).status,503);
  assert.equal(verify.mock.callCount(),1);
});
