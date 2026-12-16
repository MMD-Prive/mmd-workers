import test from 'node:test';
import assert from 'node:assert/strict';
import {handleKenjiSignupQa} from './signup-handoff.mjs';
import {homeView} from './home-grants.mjs';
const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const request=world=>new Request(origin+'/qa/kenji-membership/signup/home/'+world,{method:'POST',headers:{origin,'X-Kenji-View':'home','Content-Type':'application/json','Content-Length':'2'},body:'{}'});
const record=(tier,owner,i)=>({ref:'QA-'+'a'.repeat(31)+owner+'000'+i,package_code:tier,amount_thb:[690,1199,2999][i],proof_pending:true,
 grant:{count:1,start:'2020-01-01T00:00Z',end:'2099-12-1'+i+'T00:00Z',capability:['public_member','private_standard','private_premium'][i]}});
const account=owner=>({subject:'subject-'+owner,accountKey:'owner-'+owner});
const deps=owner=>({verifiedHomeAccount:async()=>account(owner),checkout:async(req,e,a,code,isPublic)=>{
 assert.deepEqual(a,account(owner));assert.equal(code,null);assert.equal(isPublic,req.url.endsWith('/public'));
 const plans=['mmd_member','standard','premium'].map((t,i)=>{
 const p=record(t,owner,i);
 return i&&owner==='a'?{package_code:t,sample:p}:p;
 });
 return Response.json({ok:true,simulation:true,production_write:false,plans});
}});
for(const owner of ['a','b'])for(const world of ['public','private'])test('Home read-only projection '+owner+' '+world,async()=>{
 const r=await handleKenjiSignupQa(request(world),env,deps(owner));
 assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
 const data=await r.json();
 assert.equal(data.world,world);
 assert.deepEqual(data.rows.map(x=>[x.label,x.ref,x.end]),(world==='public'?[0]:[1,2]).map(i=>[['MMD Member','Standard','Premium'][i],owner+'000'+i,'2099-12-1'+i+'T00:00Z']));
 assert.ok(!JSON.stringify(data).includes('owner-'));
});
test('Home requires a linked QA account and never accepts caller receipt data',async()=>{
 const req=request('private'),bad={...deps('a'),verifiedHomeAccount:async()=>null};
 for(const [r,e,d] of [[req,env,bad],[req,{...env,QA_ENABLED:'false'},deps('a')],[new Request(req,{body:'[]'}),env,deps('a')],[new Request(req.url),env,deps('a')]]){
  assert.ok((await handleKenjiSignupQa(r,e,d)).status>=400);
 }
});
test('Home view rejects unknown asset versions',()=>assert.throws(()=>homeView('other release')));

test('legacy QA strip cannot overwrite receipt dates after Points updates',()=>{
 const src="async function boot() {rt.brand = m.brandAudience === 'sigil' ? 'sigil' : 'curated';} function membership(){const i = memberInfo();} if (strong) strong.textContent = ''; if (strong && R.isIsolatedQa && i.level) {strong.textContent='old'}";
 const result=homeView(src);
 assert.ok(result.includes('!R.rt.qaHome && R.isIsolatedQa'));
 assert.ok(result.includes("body:'{}'"));
});
