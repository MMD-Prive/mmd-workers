import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {withAccountEpoch} from '../src/my-mmd-session-epoch.mjs';

test('hidden and restored page clears old receipts and requires account verification', async () => {
  const script = await readFile(new URL('../src/my-mmd-owned-job-view.js', import.meta.url), 'utf8');
  const listeners = {}, win = {}, pending = [];
  let clears = 0, renders = 0;
  const ctx = {
    RT: {LIVE:new Set(), PAGES:{}, rt:{session:'ok'}},
    current:'owned-job-receipts', world:'sigil', bind(){},
    app:{replaceChildren(){clears++},querySelector(){return null}},
    document:{cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),body:{dataset:{}},visibilityState:'visible',addEventListener:(k,f)=>listeners[k]=f},
    window:{addEventListener:(k,f)=>win[k]=f},
    fetch:()=>new Promise(resolve=>pending.push(resolve)),
    render(){renders++;ctx.RT.PAGES['owned-job-receipts']()}, go(){},
  };
  vm.runInNewContext(script,ctx);
  ctx.RT.PAGES['owned-job-receipts']();
  assert.equal(pending.length,1);
  ctx.document.visibilityState='hidden'; listeners.visibilitychange();
  assert.equal(clears,1);
  ctx.document.visibilityState='visible'; listeners.visibilitychange();
  assert.equal(clears,2); assert.equal(pending.length,1);
  assert.match(ctx.RT.PAGES['owned-job-receipts'](),/กรุณาตรวจบัญชีอีกครั้ง/);
  pending[0]({ok:true,json:async()=>({ok:true,binding:'a'.repeat(64)})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(renders,1,'stale request must not render');
  win.pagehide(); assert.equal(clears,3);
  win.pageshow({persisted:true}); assert.equal(clears,4); assert.equal(pending.length,1);
  win.blur(); assert.equal(clears,5);
  win.focus(); assert.equal(clears,6); assert.equal(pending.length,1);
  assert.equal(renders,3,'return must show account verification instead of a stale receipt');
});

test('old payment data is not rendered when account changes while the center is loading',async()=>{
 const script=await readFile(new URL('../src/my-mmd-owned-job-view.js',import.meta.url),'utf8');
 let resolveCenter,started,html='',cookie='a';
 const startedCenter=new Promise(r=>started=r),waitingCenter=new Promise(r=>resolveCenter=r);
 const ctx={RT:{LIVE:new Set(),PAGES:{},rt:{session:'ok'}},current:'owned-job-receipts',world:'sigil',bind(){},
  app:{replaceChildren(){html=''},querySelector(){return null}},document:{cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),body:{dataset:{}},visibilityState:'visible',addEventListener(){}},
  window:{addEventListener(){}},location:{reload(){}},URL,go(){},
  fetch:async(path,opts)=>{
   if(path.endsWith('/receipt-owner'))return cookie==='a'?Response.json({ok:true,binding:'a'.repeat(64)}):Response.json({ok:false},{status:401});
   if(path.endsWith('/owned-job-receipts'))return Response.json({ok:true,items:[{date:'2026-12-01',total:100,received:0,paid:0,credit:0,left:100}]});
   assert.equal(opts.headers['x-mmd-owner-binding'],'a'.repeat(64));started();await waitingCenter;
   return Response.json({ok:true,schema:'mmd_member_payments_v1',records:[{title:'OLD-ACCOUNT',official_status:'confirmed'}]});
  },render(){html=ctx.RT.PAGES['owned-job-receipts']()}};
 vm.runInNewContext(script,ctx);ctx.render();await startedCenter;cookie='b';resolveCenter();
 for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
 assert.doesNotMatch(html,/OLD-ACCOUNT|2026-12-01/);assert.match(html,/ยังอ่านรายการไม่ได้/);
});

for(const sessionName of ['__Host-mmd_liff_session','__Host-mmd-qa','__Host-sigil_qa_liff'])test(`old data is not rendered if ${sessionName} changes while the final owner check is in flight`,async()=>{
 const script=await readFile(new URL('../src/my-mmd-owned-job-view.js',import.meta.url),'utf8');
 let release,finalStarted,html='',account='a',checks=0;
 const finalWait=new Promise(r=>release=r),started=new Promise(r=>finalStarted=r);
 const ctx={RT:{LIVE:new Set(),PAGES:{},rt:{session:'ok'}},current:'owned-job-receipts',world:'sigil',bind(){},
  app:{replaceChildren(){html=''},querySelector(){return null}},document:{cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),body:{dataset:{}},visibilityState:'visible',addEventListener(){}},window:{addEventListener(){}},location:{reload(){}},URL,go(){},
  fetch:async(path)=>{
   if(path.endsWith('/receipt-owner')){
    const captured=account;checks++;if(checks===2){finalStarted();await finalWait}
    return Response.json({ok:true,binding:captured.repeat(64)});
   }
   if(path.endsWith('/owned-job-receipts'))return Response.json({ok:true,items:[]});
   return Response.json({ok:true,schema:'mmd_member_payments_v1',records:[{title:'OLD-ACCOUNT',official_status:'confirmed'}]});
  },render(){html=ctx.RT.PAGES['owned-job-receipts']()}};
 vm.runInNewContext(script,ctx);ctx.render();await started;
 const switched=await withAccountEpoch({fetch:async()=>new Response(null,{headers:{'Set-Cookie':`${sessionName}=next; Secure; HttpOnly; Path=/`}})}).fetch(new Request('https://mmdbkk.com/member/api/liff/start'));
 account='b';ctx.document.cookie=switched.headers.getSetCookie().find(x=>x.startsWith('__Host-mmd-account-epoch=')).split(';')[0];release();
 for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
 assert.doesNotMatch(html,/OLD-ACCOUNT/);
});

test('a session-change notification cancels an in-flight final owner check',async()=>{
 const script=await readFile(new URL('../src/my-mmd-owned-job-view.js',import.meta.url),'utf8');
 const listeners={};let release,finalStarted,html='',checks=0;
 const finalWait=new Promise(r=>release=r),started=new Promise(r=>finalStarted=r);
 const ctx={RT:{LIVE:new Set(),PAGES:{},rt:{session:'ok'}},current:'owned-job-receipts',world:'sigil',bind(){},
  app:{replaceChildren(){html=''},querySelector(){return null}},document:{cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),body:{dataset:{}},visibilityState:'visible',addEventListener:(n,f)=>listeners[n]=f},
  window:{addEventListener(){}},location:{reload(){}},URL,go(){},
  fetch:async(path)=>{
   if(path.endsWith('/receipt-owner')){checks++;if(checks===2){finalStarted();await finalWait}return Response.json({ok:true,binding:'a'.repeat(64)})}
   if(path.endsWith('/owned-job-receipts'))return Response.json({ok:true,items:[]});
   return Response.json({ok:true,schema:'mmd_member_payments_v1',records:[{title:'OLD-ACCOUNT',official_status:'confirmed'}]});
  },render(){html=ctx.RT.PAGES['owned-job-receipts']()}};
 vm.runInNewContext(script,ctx);ctx.render();await started;listeners['mmd:liff:session-changing']();release();
 for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
 assert.doesNotMatch(html,/OLD-ACCOUNT/);assert.match(html,/กรุณาตรวจบัญชีอีกครั้ง/);
});

for (const world of ['sigil','curated']) test(`missing account marker fails closed for ${world}`,async()=>{
 const script=await readFile(new URL('../src/my-mmd-owned-job-view.js',import.meta.url),'utf8');
 let reads=0,html='';
 const ctx={RT:{LIVE:new Set(),PAGES:{},rt:{session:'ok'}},current:'owned-job-receipts',world,bind(){},
  app:{replaceChildren(){},querySelector(){return null}},document:{cookie:'',body:{dataset:{}},visibilityState:'visible',addEventListener(){}},
  window:{addEventListener(){}},fetch:async()=>{reads++;throw Error()},location:{reload(){}},URL,go(){},
  render(){html=ctx.RT.PAGES['owned-job-receipts']()}};
 vm.runInNewContext(script,ctx);ctx.render();await new Promise(r=>setImmediate(r));
 assert.equal(reads,0);assert.match(html,world==='sigil'?/กรุณาเข้า SĪGIL ใหม่/:/กรุณาเข้า MY MMD ใหม่/);
});

test('unchanged account marker permits the verified owner response to render',async()=>{
 const script=await readFile(new URL('../src/my-mmd-owned-job-view.js',import.meta.url),'utf8');
 let html='';
 const ctx={RT:{LIVE:new Set(),PAGES:{},rt:{session:'ok'}},current:'owned-job-receipts',world:'curated',bind(){},
  app:{replaceChildren(){},querySelector(){return null}},document:{cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),body:{dataset:{}},visibilityState:'visible',addEventListener(){}},
  window:{addEventListener(){}},location:{reload(){}},URL,go(){},
  fetch:async path=>path.endsWith('/receipt-owner')?Response.json({ok:true,binding:'a'.repeat(64)}):path.endsWith('/owned-job-receipts')?Response.json({ok:true,items:[]}):Response.json({ok:true,schema:'mmd_member_payments_v1',records:[{title:'CURRENT-ACCOUNT',official_status:'confirmed'}]}),
  render(){html=ctx.RT.PAGES['owned-job-receipts']()}};
 vm.runInNewContext(script,ctx);ctx.render();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
 assert.match(html,/CURRENT-ACCOUNT/);
});
