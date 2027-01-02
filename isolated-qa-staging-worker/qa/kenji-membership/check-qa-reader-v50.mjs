// Run with node check-qa-reader-v50.mjs <trusted-v50-module>. No network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';
import {compose} from './compose-qa-reader-v50.mjs';

const original=readFileSync(process.argv[2],'utf8');
const candidate=compose(original);
assert.throws(()=>compose(candidate));
execFileSync(process.execPath,['--input-type=module','--check'],{input:candidate});
console.log('Module SHA-256',createHash('sha256').update(candidate).digest('hex'));
const line='U'+'a'.repeat(32), other='U'+'b'.repeat(32);
const member='rec'+'M'.repeat(14), term='rec'+'T'.repeat(14);
const fixtures=()=>[
  {id:member,fields:{line_id:line,member_id:'qa-demo','Verification Status':'verified',
    'MMD — Member Entitlements':[term]}},
  {id:term,fields:{member:[member],member_id:'qa-demo',line_user_id:line,
    capability:'private_premium',member_lifecycle_status:'active',access_status:'active',
    start_at:'2026-01-01',expire_at:'2028-10-22'}}
];

async function simulate(plan,{src=candidate,mode='premium-display',identity=line,records=fixtures(),abortAt=0}={}) {
  let elapsed=0;
  const calls=[],events=[],timers=new Map(),origin=Date.parse('2026-12-31T10:32:00Z');
  class Clock extends Date { static now(){return origin+elapsed} }
  let active=0,peak=0;
  function schedule(fn,ms){const key={};timers.set(key,{fn,at:elapsed+ms});return key}
  const clear=id=>timers.delete(id);
  const context={WorkerEntrypoint:class{},crypto,TextEncoder,URL,Request,Response,TypeError,
    AbortController,Date:Clock,console:{info:x=>events.push(x)},
    AbortSignal:{timeout(ms){
      assert.equal(ms,14000);
      const c=new AbortController();
      if(abortAt)schedule(()=>c.abort(),abortAt);
      return c.signal;
    }},setTimeout:schedule,clearTimeout:clear};
  const run=vm.runInNewContext(src.replace(/^import .*;$/gm,'')
    .replace(/export \{\s*ApprovedQaProfile\s*\};/,'').replaceAll('export async function ','async function ')+
    '\nisolatedStatus',context);
  const env={QA_CARE_BACK_EVIDENCE_BASE_ID:'appWMYQHD183dn2wi',QA_SIGIL_PACKAGE_READ_ENABLED:'true',
    QA_STATUS_SCOPE:JSON.stringify({premium:createHash('sha256').update(line).digest('hex'),svip:'other'}),
    QA_REAL_MEMBER_LINK:JSON.stringify({qaSubject:line,recordSubject:line,memberId:'qa-demo'}),
    QA_CARE_BACK_AIRTABLE_READ_TOKEN:'synthetic',AIRTABLE_HTTP:{async fetch(req){
      const url=new URL(req.url);
      calls.push([req.method,req.redirect,url.pathname]);
      const item=plan[calls.length-1]??200;
      const wait=ms=>new Promise((resolve,reject)=>{
        active++;peak=Math.max(active,peak);
        const id=schedule(()=>{active--;req.signal.removeEventListener('abort',stop);resolve()},ms);
        function stop(){clear(id);active--;reject(Error('interrupted'))}
        if(req.signal.aborted)stop();
        else req.signal.addEventListener('abort',stop,{once:true});
      });
      await wait(item.ms??100);
      if(item==='network')throw new TypeError('offline');
      if(item==='late-body')return {ok:true,status:200,body:{},async arrayBuffer(){
        await wait(30000);throw Error('late');
      }};
      if(item.code)return new Response(null,{status:item.code});
      if(item==='malformed')return Response.json({records:null});
      if(typeof item==='number'&&item!==200)return new Response(null,{status:item});
      const index=url.pathname.endsWith('tblgWc5VRon5o8Mhk')?0:1;
      return Response.json({records:[records[index]]});
    }}};
  let done=false;
  const promise=run(env,identity,line,mode).finally(()=>{done=true});
  for(let i=0;i<2000 && !done;i++){
    await new Promise(resolve=>setImmediate(resolve));
    if(done || !timers.size)continue;
    const [id,{fn,at}]=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];
    clear(id);elapsed=at;fn();
  }
  assert.ok(done,'settled within the simulation');
  const result=await promise;
  assert.ok(peak<=2);assert.equal(active,0);
  for(const [method,redirect,path] of calls){
    assert.equal(method,'GET');assert.equal(redirect,'manual');
    assert.ok(['/v0/appWMYQHD183dn2wi/tblgWc5VRon5o8Mhk','/v0/appWMYQHD183dn2wi/tblNImdF9PKAxhXGi'].includes(path));
  }
  assert.equal(timers.size,0);
  if(result){
    if(mode==='premium-inquiry')assert.equal(result.assessment.state,'pending_verification');
    assert.equal(result.tier,'Premium');assert.equal(result.state,'active');
    assert.equal(result.expiresAt,'2028-10-22');assert.equal(result.payment_enabled,false);
    assert.equal(result.offer,undefined);
  }
  return {ok:!!result,n:calls.length,elapsed,events};
}
test('healthy member and linked term stay on two reads',async()=>{
  const r=await simulate([]);assert.ok(r.ok,r.events.join());assert.equal(r.n,2);
});
const hung={ms:60000};
for(const mode of ['premium-display','premium-inquiry']){
  for(const phase of ['member','terms'])test(mode+' '+phase+' keeps a viable 8s response while backups stall',async()=>{
    const plan=[...(phase==='terms'?[200]:[]),{ms:8000},hung,hung];
    assert.equal((await simulate(plan,{src:original,mode})).ok,false);
    const r=await simulate(plan,{mode});assert.ok(r.ok,r.events.join());assert.ok(r.elapsed<10000);
  });
  test(mode+' recovers if first GET on both tables stalls',async()=>{
    const r=await simulate([hung,200,hung,200],{mode});assert.ok(r.ok);assert.equal(r.n,4);assert.ok(r.elapsed<5000);
  });
  test(mode+' never returns an incomplete term',async()=>{
    const r=await simulate([200,hung,hung,hung],{mode});assert.equal(r.ok,false);assert.equal(r.n,4);assert.ok(r.elapsed<=14000);
  });
}
test('retire a stalled backup and accept the fresh response',async()=>{
  const r=await simulate([hung,hung,200,200]);assert.ok(r.ok);assert.equal(r.n,4);
});
test('a 403 on a backup terminates all reads',async()=>{
  const r=await simulate([{ms:3000},403]);assert.equal(r.ok,false);assert.equal(r.n,2);
});
test('a 429 on the first request stops an in-flight backup',async()=>{
  const r=await simulate([{ms:2000,code:429},hung]);assert.equal(r.ok,false);assert.equal(r.n,2);
});
test('cancellation while both reads are pending',async()=>{
  const r=await simulate([hung,hung],{abortAt:2400});assert.equal(r.ok,false);assert.equal(r.n,2);assert.equal(r.elapsed,2400);
});
for(const failure of [500,502,503,504,'network'])test('recovers after two transient '+failure+' reads',async()=>{
  const r=await simulate([failure,failure]);assert.ok(r.ok);assert.equal(r.n,4);
});
for(const status of [302,401,403,404,422,429,'malformed'])test('no retry on '+status,async()=>{
  const r=await simulate([status]);assert.equal(r.ok,false);assert.equal(r.n,1);
});
test('shared retry cap on both tables',async()=>{
  const r=await simulate([503,200,502,503]);assert.equal(r.ok,false);assert.equal(r.n,4);
});
test('parent budget caps repeated slow responses',async()=>{
  const r=await simulate([200,{ms:30000},{ms:30000},{ms:30000}]);assert.equal(r.ok,false);assert.ok(r.elapsed<=14000);assert.ok(r.n<=4);
});
test('late response body cannot return stale status',async()=>{
  const r=await simulate([200,'late-body','late-body','late-body']);assert.equal(r.ok,false);assert.equal(r.n,4);
});
test('no reading another identity',async()=>{assert.equal((await simulate([],{identity:other})).n,0)});
test('denied or mismatched registry never returned',async()=>{
  const a=fixtures();a[0].fields.status='blocked';assert.equal((await simulate([],{records:a})).ok,false);
  const b=fixtures();b[1].fields.member=[];assert.equal((await simulate([],{records:b})).ok,false);
});
