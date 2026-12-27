import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import vm from 'node:vm';
import {client} from './liff-v316.fixture.mjs';
import {origin,verifiedHomeAccount,linkVerifiedQaSession,lv15Page,logout,jobTrialPage,observations} from './v316.fixture.mjs';

const hooks=registerHooks({resolve(spec,context,next){
  if(spec==='./qa-job-ledger.mjs')return {url:new URL('./v316.fixture.mjs',import.meta.url).href,shortCircuit:true};
  if(spec==='./liff-home-return-shell.mjs')return {url:new URL('./liff-v316.fixture.mjs',import.meta.url).href,shortCircuit:true};
  return next(spec,context);
}});
const {qaSwitch,qaAccountBanner}=await import('../qa-line-switch.mjs');
hooks.deregister();
const history='/qa/kenji-cta/resume/member/payments';
const path=history+'/switch-line';
const subjects={A:'U'+'a'.repeat(32),C:'U'+'c'.repeat(32)};
function setup(){
  const db=new Map();
  const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_JOB_REVIEW_ENABLED:'true',
    QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},QA_LIFF_ID:'2012247942-w3oDpgpB',
    QA_LINE_SUBJECT:subjects.C,PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-private-line-fixture',
    PRIVATE_QA_CLIENT_BY_SUBJECT:{[subjects.A]:'qa-private-line-second-fixture'},
    QA_STORAGE:{
      async put(k,v){assert.match(k,/^(session|private-qa\/v1\/customer-session)\//);db.set(k,v)},
      async get(k){const v=db.get(k);return v===undefined?null:{text:async()=>v,json:async()=>JSON.parse(v)}},
      async delete(k){assert.match(k,/^session\//);db.delete(k)}
    }};
  async function verifiedLogin(who,ttl=900000){
    const id=crypto.randomUUID(),end=Date.now()+ttl;
    await env.QA_STORAGE.put('session/'+id,String(end));
    await linkVerifiedQaSession(env,id,end,subjects[who]);
    return '__Host-mmd-qa='+id;
  }
  const req=(cookie,route=path)=>new Request(origin+route,{headers:{cookie}});
  const read=cookie=>verifiedHomeAccount(req(cookie),env);
  const change=(cookie,from,opts={})=>{
    const body=opts.body??'from=QA-'+from;
    return qaSwitch(new Request((opts.host??origin)+path+(opts.query??''),{method:'POST',body,
      headers:{cookie,origin:opts.origin??origin,'content-type':'application/x-www-form-urlencoded','content-length':String(body.length)}}),
      env,{}, {fetch:opts.fetch??logout},verifiedHomeAccount,lv15Page);
  };
  async function open(cookie,id){
    const account=await read(cookie);
    return jobTrialPage(req(cookie,history+'/job-trial/QA-'+id),env,account,async(job,subject)=>{
      assert.equal(subject,subjects[id]);
      const final=id==='A';
      return {account:final?'secondary':'primary',archive:!final,table:{saved:true,receipt:job},
        slip:{job,slipId:job},row:{state:final?'review':'confirmed'},spec:{label:final?'ยอดคงเหลือ':'มัดจำ',amount:final?830000:600000},
        view:final?{total:1230000,received:400000,paid:400000,left:830000}:{total:2000000,received:0,paid:0,left:2000000}};
    },(title,html)=>new Response(html));
  }
  return {env,db,req,read,verifiedLogin,change,open};
}
test('A → C → A: fresh verified link only, stale requests denied, repeat reads remain pending',async()=>{
  const {env,verifiedLogin,open,read,req,change}=setup();
  const keys=[];
  for(const who of ['A','C','A']){
    const cookie=await verifiedLogin(who),account=await read(cookie);
    keys.push(account.accountKey);
    assert.match(qaAccountBanner(env,account.subject),new RegExp('QA-'+who));
    const page=await qaSwitch(req(cookie),env,{},null,verifiedHomeAccount,lv15Page);
    assert.equal(page.status,200);
    assert.match(await page.text(),new RegExp('value="QA-'+who+'"'));
    assert.match(page.headers.get('content-security-policy'),/form-action 'self'/);
    const other=who==='A'?'C':'A';
    const before=observations.length;
    assert.equal((await open(cookie,other)).status,403);
    assert.equal(observations.length,before);
    for(let i=0;i<2;i++){
      const res=await open(cookie,who),html=await res.text();
      assert.equal(res.status,200);
      assert.match(html,who==='A'?/8,300.00 บาท/:/6,000.00 บาท/);
      assert.match(html,/รอตรวจสอบ/);
      assert.doesNotMatch(html,/<form|<button|ชำระครบแล้ว/);
      assert.equal(observations.at(-1),'QA-'+who);
    }
    const result=await change(cookie,who);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('x-mmd-liff-return-target'),history);
    assert.match(await result.text(),/"switching":true/);
    assert.match(result.headers.get('set-cookie'),/Max-Age=0/);
    assert.equal(await read(cookie),null);
    assert.equal((await open(cookie,who)).status,403);
    assert.equal((await change(cookie,who)).status,403);
  }
  assert.notEqual(keys[0],keys[1]); assert.equal(keys[0],keys[2]);
});
test('reselecting C never grants A; previous A form cannot log out C',async()=>{
  const s=setup(),c=await s.verifiedLogin('C');
  assert.equal((await s.change(c,'A')).status,409);
  assert.equal((await s.open(c,'A')).status,403);
  assert.equal((await s.open(c,'C')).status,200);
});
test('reject foreign origin, host, account parameters and duplicate sessions',async()=>{
  const s=setup(),a=await s.verifiedLogin('A');
  for(const opts of [{origin:'https://example.org'},{host:'https://example.org'},{body:'from=QA-A&to=C'},{query:'?account=A'}])
    assert.ok((await s.change(a,'A',opts)).status>=400);
  assert.equal((await s.change(a+'; '+a,'A')).status,401);
  assert.ok(await s.read(a));
});
test('expired or ambiguous link does not identify any trial',async()=>{
  const s=setup(),expired=await s.verifiedLogin('A',-1);
  assert.equal(await s.read(expired),null);
  const a=await s.verifiedLogin('A');
  s.env.PRIVATE_QA_CLIENT_BY_SUBJECT[subjects.A]=s.env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT;
  assert.equal(await s.read(a),null);
  assert.equal((await s.open(a,'A')).status,403);
});
test('logout failure or false success cannot start account selection',async()=>{
  const s=setup(),a=await s.verifiedLogin('A');
  for(const fetch of [async()=>{throw Error()},async()=>Response.json({ok:true},{headers:{'set-cookie':'__Host-mmd-qa=; Max-Age=0'}})])
    assert.equal((await s.change(a,'A',{fetch})).status,503);
});
test('QA off / other LIFF never offers switch',async()=>{
  for(const config of [{QA_ENABLED:'false'},{QA_LIFF_ID:'unrelated'}]){
    const s=setup(),a=await s.verifiedLogin('A');Object.assign(s.env,config);
    assert.equal(qaAccountBanner(s.env,subjects.A),'');
    assert.ok((await s.change(a,'A')).status>=400);
  }
});

async function browserMock(inLiff){
  const s=setup(),c=await s.verifiedLogin('C');
  const html=await (await s.change(c,'C')).text();
  const config=JSON.parse(html.match(/const config = (\{[^\n]+\});/)[1]);
  const calls=[];
  const window={location:new URL(origin+path),addEventListener(){},
    sessionStorage:{getItem:()=>null,removeItem(){},setItem(){}},
    liff:{init:async()=>{},isLoggedIn:()=>true,isInClient:()=>inLiff,
      logout:()=>calls.push('logout'),login:({redirectUri})=>calls.push(redirectUri),
      openWindow:({url})=>calls.push(url),getIDToken:()=>calls.push('unexpected identity reuse')}};
  const document={getElementById:()=>({addEventListener(){}})};
  const ctx=vm.createContext({window,document,config,URL,crypto,setTimeout,clearTimeout,
    fetch:()=>calls.push('unexpected fetch'),console:{info(){}}});
  await vm.runInContext(client+'\nverify()',ctx);
  assert.deepEqual(calls,[]);
  await vm.runInContext('verify({retryRequested:true})',ctx);
  return calls;
}
test('external browser offers selection before login; fixed QA history destination',async()=>{
  const calls=await browserMock(false);
  assert.deepEqual(calls,['logout',origin+'/member/liff?intent=status&return_to='+encodeURIComponent(history)]);
});
test('in LINE: existing chooser opens externally, no silent reuse or send',async()=>{
  assert.deepEqual(await browserMock(true),[origin+'/member/liff?intent=status&return_to='+encodeURIComponent(history)]);
});
