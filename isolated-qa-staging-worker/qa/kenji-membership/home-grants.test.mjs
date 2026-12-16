import test from 'node:test';
import assert from 'node:assert/strict';
import {handleKenjiSignupQa} from './signup-handoff.mjs';
import {homeView,confirmedStatusText,verifiedGrants} from './home-grants.mjs';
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

for(const owner of ['a','b'])for(const world of ['public','private'])test('Kenji matches Home '+owner+' '+world,async()=>{
 const payload=await (await verifiedGrants(request(world),env,deps(owner),world)).json();
 const summary='Standard · สมาชิกปัจจุบัน\nหมดอายุวันที่ 23 พ.ค. 2571 ครับ\nPoints ใช้ได้ 133 · รอยืนยัน 30 · หมดอายุ 15\nWallet 80 บาท\nคำขอและประวัติ ทั้งหมด 2 รายการ';
 const reply=confirmedStatusText(payload,world,summary);
 assert.ok(!reply.includes('23 พ.ค.'));
 for(const row of payload.rows)assert.ok(reply.includes(row.label+' · ใบ …'+row.ref));
 assert.match(reply,/Points ใช้ได้ 133/);
 assert.match(reply,/Wallet 80 บาท/);
 assert.equal(reply.includes('Premium'),world==='private');
 assert.equal(reply.includes('MMD Member'),world==='public');
 assert.throws(()=>confirmedStatusText(payload,world==='public'?'private':'public'));
});
test('Empty or unavailable grants never show the old fixture',async()=>{
 const s=confirmedStatusText({ok:true,world:'private',rows:[]},'private','Standard · 23 พ.ค.');
 assert.match(s,/ยังไม่มีสิทธิ์/);
 assert.doesNotMatch(s,/Standard/);
 assert.throws(()=>confirmedStatusText({ok:false},'public'));
 assert.equal((await verifiedGrants(request('private'),{...env,MY_MMD_QA_MEMBER_SESSION:'false'},deps('a'),'private')).status,403);
});
test('Public stays curated if the QA read fails, and no rows means no fallback',async()=>{
 const source="async function boot() {rt.brand = m.brandAudience === 'sigil' ? 'sigil' : 'curated';} function membership(){const i = memberInfo();} if (strong) strong.textContent = '';";
 const read=homeView(source).split('async function boot()')[0];
 for(const ok of [false,true]){
  const rt={brand:'sigil'};
  await Function('rt','sessionStorage','history','fetch',read+';return readHome(rt,{access:"granted"})')(
   rt,{getItem:()=> 'public',removeItem(){}},{replaceState(){}},async()=>({ok,status:503,json:async()=>({ok,world:'public',rows:[]})}));
  assert.equal(rt.brand,'curated');
  assert.deepEqual(rt.qaHome,[]);
  assert.equal(rt.qaReadError,ok?null:'HTTP_503');
 }
});

test('Bangkok expiry is identical on both active cards, with no previous balance assumed',()=>{
 const rows=[{label:'Standard',ref:'79d80',end:'2028-06-13T05:47:15.500Z'},{label:'Premium',ref:'efacc',end:'2028-12-15T17:00:00Z'}];
 const reply=confirmedStatusText({ok:true,world:'private',rows},'private');
 assert.match(reply,/Standard · ใบ …79d80 · ใช้ได้ถึง 13 มิ.ย. 2571/);
 assert.match(reply,/Premium · ใบ …efacc · ใช้ได้ถึง 16 ธ.ค. 2571/);
 assert.doesNotMatch(reply,/Wallet|Points/);
});
