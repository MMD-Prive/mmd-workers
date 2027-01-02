import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {handleKenjiSignupQa} from './signup-handoff.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
const run=(path,settings=env)=>handleKenjiSignupQa(new Request(origin+path),settings,{});
const url='/member/liff?intent=status';
test('status routing preserves Home, checkout returns and LINE world',async()=>{
 for(const suffix of ['','&return_to=/pay/membership&world=private','&view=wallet&world=public'])assert.equal(await run(url+suffix),null);
 assert.equal((await run(url+'&world=public&world=private')).status,400);
 assert.equal((await run(url+'&world=public',{...env,QA_ENABLED:'false'})).status,503);
 for(const path of [url+'&world=public','/member/liff?liff.state='+encodeURIComponent('/?intent=status&world=public')]){
   assert.match(await (await run(path)).text(),/data-mode="status" data-world="public"/);
 }
 assert.match(await (await run(url+'&view=overview')).text(),/data-mode="status" data-world="private"/);
});
const js=await (await run('/qa/kenji-membership/signup/client.js?v=22')).text();
const tiers=['mmd_member','standard','premium','elite'];
const expected=['16 ธ.ค. 2570','13 มิ.ย. 2571','16 ธ.ค. 2571','16 ธ.ค. 2571'];
for(const owner of ['A','B'])for(const world of ['public','private']){
 test('read-only status '+owner+' '+world,async()=>{
  const pub=world==='public';
  const calls=[],nodes={};
  class El{children=[];dataset={};append(n){this.children.push(n)}replaceChildren(){this.children=[]}}
  const get=k=>nodes[k]??=new El();
  get('main').dataset={world,mode:'status'};
  const rows=tiers.map((package_code,i)=>{
   const row={package_code,amount_thb:[690,1199,2999,4990][i],ref:'QA-'+'0'.repeat(31)+owner.toLowerCase()+'000'+i,total_years:i>=2?2:1,bonus_days:i===1?180:0,review_required:false,proof_pending:true,
    grant:{count:1,capability:['public_member','private_standard','private_premium','public_member'][i],start:'2026-12-16T05:00:00Z',end:['2027-12-16','2028-06-13','2028-12-16','2028-12-16'][i]+'T05:00:00Z'}};
   return owner==='A'&&i&&i!==3?{package_code,sample:row}:row;
  });
  const fetch=async(path,opt)=>{
   calls.push(path);
   if(path==='/member/api/liff/start')return Response.json({ok:true});
   assert.equal(JSON.parse(opt.body).world,pub?'public':undefined);
   return Response.json({ok:true,simulation:true,production_write:false,plans:rows});
  };
  class Clock extends Date{static now(){return Date.parse('2026-12-17T00:00Z')}}
  vm.runInNewContext(js,{Date:Clock,URL,fetch,location:{origin,href:origin+url},document:{querySelector:get,createElement:()=>new El()},
   sessionStorage:{getItem:()=>null,removeItem(){}},liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>owner}});
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(calls,['/member/api/liff/start','/qa/kenji-membership/signup/quote']);
  const panels=get('#signup-plans').children.filter(n=>n.className==='panel');
  assert.equal(panels.length,2);
  for(const [j,i] of (pub?[0,3]:[1,2]).entries()){
    if(i===3)assert.equal(panels[j].children[0].textContent,'Elite · ฿4,990');
    assert.equal(panels[j].children[1].textContent,'ใช้งานได้ถึง '+expected[i]);
    assert.ok(panels[j].children[2].textContent.endsWith(owner.toLowerCase()+'000'+i));
  }
 });
}
