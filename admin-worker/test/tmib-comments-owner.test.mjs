import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTmibComments,isTmibCommentsRequest} from '../src/tmib-comments-owner.js';
import {createCredentialBoundAdminSession} from '../src/credential-bound-admin-session.js';
const base='https://mmdbkk.com/internal/admin/tmib-comments',key='tmib/comments/ep05.json';
const row=(n,show=false)=>({id:'i'+n,by:'memberhash'+n,name:'ผู้อ่าน '+n,text:'ข้อความ '+n,at:'2026-12-24T00:00:00.000Z',show});
function setup(rows){const m=new Map([[key,JSON.stringify(rows)]]);let e=1;return {m,env:{ADMIN_LOGIN_CREDENTIAL:'test-credential',ADMIN_SESSION_SECRET:'test-secret',PRIVATE_MODEL_MEDIA:{
  async get(k){return m.has(k)?{etag:'e'+e,text:async()=>m.get(k)}:null},async list(){return {objects:[...m.keys()].map(k=>({key:k})),truncated:false}},
  async put(k,b,o){if(o.onlyIf.etagMatches!=='e'+e)return null;e++;m.set(k,b);return {}}}}}}
async function send(env,{path='',role='owner',method='GET',body,origin='https://mmdbkk.com',type='application/json'}={}){
  const headers={};if(role)headers.cookie='mmd_admin_gate_v1='+await createCredentialBoundAdminSession(new Request(base),{id:'per',role},env);
  if(method==='POST'){if(origin)headers.origin=origin;headers['content-type']=type}
  return handleTmibComments(new Request(base+path,{method,headers,body:body&&JSON.stringify(body)}),env)}
const choose=(n,show,extra={})=>({path:'/data',method:'POST',body:{episode:'ep05',id:'i'+n,show,name:'ผู้อ่าน '+n,text:'ข้อความ '+n,...extra}});
test('exact paths only',()=>{assert.ok(isTmibCommentsRequest(new Request(base+'/')));assert.ok(isTmibCommentsRequest(new Request(base+'/data')));assert.equal(isTmibCommentsRequest(new Request(base+'-x')),false)});
test('requires owner sign-in',async()=>{const {env}=setup([row(1)]);
  assert.equal((await send(env,{role:null})).status,303);assert.equal((await send(env,{role:null,path:'/data'})).status,401);
  assert.equal((await send(env,{role:'mms_partner',path:'/data'})).status,403);assert.equal((await send(env,{role:null,...choose(1,true)})).status,401)});
test('page is private and its script parses',async()=>{const {env}=setup([]);const r=await send(env);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const html=await r.text();assert.doesNotThrow(()=>new Function(html.match(/<script nonce="[^"]+">([\s\S]*)<\/script>/)[1]))});
test('list hides the member hash',async()=>{const {env}=setup([row(1),row(2,true)]);const t=await (await send(env,{path:'/data'})).text();assert.doesNotMatch(t,/memberhash/);const j=JSON.parse(t);assert.equal(j.limit,3);assert.deepEqual(j.episodes[0].comments.map(c=>c.show),[false,true])});
test('shows up to three, then asks to remove one',async()=>{const {env,m}=setup([row(1,true),row(2,true),row(3),row(4)]);
  assert.equal((await send(env,choose(3,true))).status,200);const full=await send(env,choose(4,true));assert.equal(full.status,409);assert.equal((await full.json()).error,'SHOWN_LIMIT');
  assert.equal((await send(env,choose(1,false))).status,200);assert.equal((await send(env,choose(4,true))).status,200);assert.deepEqual(JSON.parse(m.get(key)).map(r=>r.show),[false,true,true,true])});
test('cannot show wording or a name the owner has not read',async()=>{const {env}=setup([row(1)]);for(const x of [{text:'เก่า'},{name:'เก่า'}]){const r=await send(env,choose(1,true,x));assert.equal(r.status,409);assert.equal((await r.json()).error,'CHANGED')}});
test('other sites and bad input cannot change anything',async()=>{const {env,m}=setup([row(1)]);const before=m.get(key);
  for(const [x,s] of [[{origin:'https://evil.example'},403],[{origin:null},403],[{type:'text/plain'},403],[{body:{episode:'../x',id:'i1',show:true}},400],[{body:{episode:'ep05',id:'i1',show:'yes'}},400],[{body:{episode:'ep05',id:'none',show:true}},404]])assert.equal((await send(env,{...choose(1,true),...x})).status,s);
  assert.equal(m.get(key),before)});

for (const role of ['admin', 'mms_partner']) test(role + ' cannot review, publish or hide comments', async () => {
  const {env, m} = setup([row(1), row(2, true)]);
  const before = m.get(key);
  for (const request of [{}, {path:'/data'}, choose(1,true), choose(2,false)]) {
    assert.equal((await send(env, {...request, role})).status, 403);
  }
  assert.equal(m.get(key), before);
});
