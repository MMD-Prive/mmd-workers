import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {composeInLineRetry} from './compose-in-line-retry.mjs';

const source=readFileSync(new URL('../../liff-home-return-shell.mjs',import.meta.url),'utf8');
const patched=composeInLineRetry(source);
const script=patched.split('const client = String.raw`')[1].split('`;' )[0];
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
async function run(overrides={},inside=true,expired=true,serverExpired=false) {
  const config={liffId:'2012247942-w3oDpgpB',entryPath:'/my-mmd/entry',freshIdentity:true,startDeadline:30000,...overrides};
  const elements={},calls=[],store=new Map();
  const document={getElementById(id){return elements[id]??={hidden:true,classList:{add(){}},addEventListener(){}}}};
  let start;
  const window={location:{origin,href:origin+'/member/liff?intent=status'+(config.switching?'':'&code=unused&state=fixture&return_to=ignored'),replace:x=>calls.push(x)},
    sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    addEventListener:(name,fn)=>{if(name==='DOMContentLoaded')start=fn},
    liff:{init:async()=>{},isInClient:()=>inside,isLoggedIn:()=>true,
      logout:()=>calls.push('logout'),openWindow:()=>calls.push('external'),
      getIDToken:()=>['fixture',btoa(JSON.stringify({exp:expired?1:Math.floor(Date.now()/1000)+3600})),'fixture'].join('.')}};
  const fetch=async path=>{calls.push(path);return Response.json(serverExpired?{reason:'token_expired'}:{ok:true},{status:serverExpired?403:200})};
  vm.runInNewContext(script,{window,document,config,URL,crypto:{randomUUID:()=> 'fixture'},setTimeout,clearTimeout,AbortController,fetch,atob,console:{info(){}}});
  start();
  await new Promise(resolve=>setImmediate(resolve));
  return {link:elements['mmd-home-mini-app'],retry:elements['mmd-home-line-retry'],calls};
}
for(const server of [false,true])test('expired in LINE, server rejection = '+server,async()=>{
  const {link,retry,calls}=await run({},true,!server,server);
  assert.equal(link.hidden,false);
  assert.equal(retry.hidden,true);
  assert.equal(link.href,'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&next=%2Fmy-mmd%2F');
  assert.deepEqual(calls,server?['/member/api/liff/start']:[]);
});
test('retain validated return path without copying callback data',async()=>{
  const entryPath='/my-mmd/home?vfinal=1';
  const {link}=await run({entryPath,vfinalParity:true});
  const params=new URL(link.href).searchParams;
  assert.equal(params.get('return_to'),entryPath);
  assert.equal(params.get('vfinal_parity'),'1');
  assert.equal(params.has('code'),false);
});
test('existing successful verification still returns to Home',async()=>{
  const {calls}=await run({},true,false);
  assert.deepEqual(calls,['/member/api/liff/start','/my-mmd/entry']);
});
test('unrelated LIFF configuration does not receive the QA link',async()=>{
  const {link}=await run({liffId:'other'});
  assert.equal(link.href,undefined);
});
test('no duplicate overlay',()=>assert.throws(()=>composeInLineRetry(patched)));

test('checkout returns intact without a duplicate selector',async()=>{
  const entryPath='/sigil/pay?intent=renewal&world=private';
  const {link,calls}=await run({entryPath});
  assert.deepEqual([...new URL(link.href).searchParams],[['intent','status'],['return_to',entryPath]]);
  assert.deepEqual(calls,[]);
});
test('manual account selection remains a separate action',async()=>{
  const {retry,link,calls}=await run({switching:true});
  assert.equal(retry.hidden,false);
  assert.equal(link.href,undefined);
  assert.deepEqual(calls,[]);
});
