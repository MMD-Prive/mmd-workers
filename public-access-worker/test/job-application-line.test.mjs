import test from 'node:test';
import assert from 'node:assert/strict';
import worker from "../src/index.js";
const handle=(req,env)=>worker.fetch(req,env);
import { createJobRecord } from '../src/public-job-board-v2.js';
import { handleTelegramBindAuthorityRpc } from '../../admin-worker/src/telegram-identity-bind-authority.js';
import { handleJobBoardModelLine } from '../../events-worker/src/job-board-model-line.js';
import { modelLiffDigitalBootstrapHtml } from '../../model-dashboard-presentation-worker/src/model-liff-digital-shell.js';

class MemoryR2 {
  constructor() { this.rows = new Map(); this.revision = 0; }
  async put(key, value, options = {}) {
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.rows.has(key)) return null;
    if (options.onlyIf?.etagMatches && this.rows.get(key)?.etag !== options.onlyIf.etagMatches) return null;
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    this.rows.set(key, { bytes, options, etag: "test-etag-" + ++this.revision });
    return { key };
  }
  async get(key) {
    const row = this.rows.get(key);
    if (!row) return null;
    return {
      etag: row.etag,
      text: async () => new TextDecoder().decode(row.bytes),
      arrayBuffer: async () => row.bytes.buffer.slice(row.bytes.byteOffset, row.bytes.byteOffset + row.bytes.byteLength),
      customMetadata: row.options.customMetadata || {},
    };
  }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { objects: [...this.rows.keys()].filter((key) => key.startsWith(prefix)).slice(0, limit).map((key) => ({ key })) };
  }
  async delete(key) { this.rows.delete(key); }
}


const origin='https://sigil.mmdbkk.com', jobId='JOB-20261218-AABBCCDDEEFF', path='/public/api/jobs/'+jobId;
const uid='U'+'1'.repeat(32);
async function fixture(t,{legacy=false,fail=false,aud="2010864854"}={}) {
  const store=new MemoryR2(), pushes=[];
  const job=createJobRecord({id:jobId,world:'public',status:'published',brief:'Fixture',application_entry_mode:'direct'});
  if(legacy)delete job.application_line;
  await store.put("public-job-board/v2/jobs/"+jobId+".json",JSON.stringify(job));
  const env={PUBLIC_ACCESS_EVIDENCE:store,PUBLIC_JOB_BOARD_SIGNING_SECRET:'x'.repeat(40),ALLOWED_ORIGINS:origin,
    MODEL_AUTH:{fetch:req=>handleTelegramBindAuthorityRpc(req,env)},AUTH_SERVICE_ADMIN_TO_EVENTS:'fixture',
    TELEGRAM_ROUTER:{fetch:async()=>Response.json({ok:true,worker:'telegram',job_board_telegram_contact:{ready:true,schema:'mmd_job_board_telegram_contact_v1'}})},
    EVENTS_WORKER:{fetch:req=>handleJobBoardModelLine(req,{MODEL_LINE_CHANNEL_ACCESS_TOKEN:'fixture'},()=>({ok:true}))}};
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url==='https://api.line.me/oauth2/v2.1/verify' && options.body.get('client_id')==='2010864854')
      return Response.json({iss:'https://access.line.me',aud,sub:uid,exp:Math.floor(Date.now()/1000)+3600});
    if(url!=='https://api.line.me/v2/bot/message/push')throw Error('unexpected endpoint');
    pushes.push(JSON.parse(options.body));return Response.json({},{status:fail?503:200});
  });
  let cookie='';
  const call=(url,body)=>handle(new Request(origin+url,{method:body?'POST':'GET',headers:{cookie,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}),env);
  const detail=await call(path);
  cookie=detail.headers.get('set-cookie').split(';')[0];
  const html=await detail.text();
  const login=async(source='https://mmdbkk.com')=>handle(new Request(origin+path+'/application-line',{method:'POST',headers:{origin:source,cookie},body:new URLSearchParams({id_token:'fake-proof'})}),env);
  assert.equal((await login('https://example.com')).status,403);
  const proof=await login();
  if(legacy){assert.equal(proof.status,403);return {html,pushes}}
  assert.equal(proof.status,303);
  cookie+='; '+proof.headers.get('set-cookie').split(';')[0];
  const page=await (await call(path)).text();
  assert.ok(!page.includes(uid));
  const key=page.match(/name="line_invite" value="([a-f0-9]+)"/)?.[1];
  const form_version='job-interest-short-v1';
  const created=await (await call(path+'/interest',{form_version})).json();
  const app=path+'/applications/'+created.application_ref;
  const grant=await (await call(app+'/upload-grant',{slot:1,content_type:'image/jpeg',size:3})).json();
  const upload=await handle(new Request(new URL(grant.upload.url,origin),{method:'PUT',headers:{origin,cookie,'content-type':'image/jpeg'},body:new Uint8Array([1,2,3])}),env);
  assert.equal(upload.status,200);
  assert.equal(pushes.length,0);
  const submit=async line_invite=>(await call(app+'/submit',{form_version,nickname:'Test',line_id:'alias',line_user_id:'U'+'2'.repeat(32),line_invite,share_profile_consent:true})).json();
  return {html,page,key,pushes,submit,store,call,env,app,login};
}
test('LINE proof from published LIFF returns to the same job only',()=>{
  const html=modelLiffDigitalBootstrapHtml({liffId:'2010864854-N34SgCqq',jobBoard:{job_id:jobId,source:'job_application_line'}});
  assert.ok(html.includes('if(true){') && html.includes('/application-line') && html.includes('form.method="post"'));
});
test('new public application sends a personal Telegram link only once on submit', async t=>{
  const f=await fixture(t);
  assert.ok(f.html.includes('job_application_line'));assert.ok(f.key);
  const first=await f.submit(f.key);
  assert.equal(first.line_invitation,'accepted');
  assert.equal((await f.submit(f.key)).ok,true);
  assert.equal(f.pushes.length,1);assert.equal(f.pushes[0].to,uid);
  assert.ok(f.pushes[0].messages[0].text.includes('https://t.me/mmdprivebot?start=jbt_'));
  for(const row of f.store.rows.values())assert.ok(!new TextDecoder().decode(row.bytes).includes(uid));
});
test('no automatic invitation for historic jobs',async t=>{
  const f=await fixture(t,{legacy:true});assert.ok(!f.html.includes('job_application_line'));assert.equal(f.pushes.length,0);
});
test('failed LINE transport does not lose the application',async t=>{
  const f=await fixture(t,{fail:true});const receipt=await f.submit(f.key);
  assert.equal(receipt.ok,true);assert.equal(receipt.line_invitation,'manual');assert.equal(f.pushes.length,1);
});
test('wrong channel cannot authorize an invitation',async t=>{
  const f=await fixture(t,{aud:'different'});assert.equal(f.key,undefined);
  await f.submit('a'.repeat(64));assert.equal(f.pushes.length,0);
});
test('opting out remains effective on resubmission',async t=>{
  const f=await fixture(t);assert.equal((await f.submit()).ok,true);await f.submit(f.key);assert.equal(f.pushes.length,0);
});
test('changed account or stale form does not send',async t=>{
  const f=await fixture(t);await f.submit('a'.repeat(64));assert.equal(f.pushes.length,0);
});

test('Telegram Start consumes the single personal link and records verification',async t=>{
  const f=await fixture(t);
  await f.submit(f.key);
  const start_arg=f.pushes[0].messages[0].text.split('?start=')[1];
  const consume=async()=>handle(new Request("https://public-job-board.internal/__internal/job-board/telegram/consume",{
    method:'POST',headers:{'x-mmd-service-caller':'admin-worker','content-type':'application/json'},
    body:JSON.stringify({start_arg,chat_type:'private',telegram_user_id:'123456789',telegram_chat_id:'123456789',is_bot:false})}),f.env);
  assert.equal((await (await consume()).json()).newly_verified,true);
  assert.equal((await (await consume()).json()).newly_verified,false);
  assert.equal((await (await f.call(path+'/telegram/status?application_ref='+f.app.split('/').pop())).json()).telegram_verified,true);
});
test('concurrent submissions cannot double push',async t=>{
  const f=await fixture(t);
  const results=await Promise.all([f.submit(f.key),f.submit(f.key)]);
  assert.ok(results.every(r=>r.ok));assert.equal(f.pushes.length,1);
});
test('an unverified caller cannot deliver a login invitation',async()=>{
  const res=await handleTelegramBindAuthorityRpc(new Request('https://admin-worker.internal/__internal/telegram-identity-bind',{
    method:'POST',headers:{'x-mmd-service-binding':'telegram-worker'},body:JSON.stringify({operation:'job_application_line',line_user_id:uid})}),{});
  assert.equal(res.status,403);
});
