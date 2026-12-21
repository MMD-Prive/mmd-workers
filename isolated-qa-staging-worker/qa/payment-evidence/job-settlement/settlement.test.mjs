import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {handleMembershipQa} from '../../../../admin-worker/src/kenji-oa-3545-qa.mjs';
const mocks={
 './qa-payments-table.mjs':"export function persistSlip(){throw Error('unexpected write')} export const readCode=()=>''",
 './qa-job-ledger.mjs':"export const trialOwner=(e,s)=>e.owners[s]",
 './private-handoff/customer-identity.mjs':"export const subjectDigest=async s=>s.startsWith('job-slip-trial-v1:')?'aaaaaaaaaa0000000':Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')"
};
const hook=registerHooks({resolve(spec,ctx,next){if(mocks[spec]&&ctx.parentURL.endsWith('/qa-job-slip-trial.mjs'))return {url:'data:text/javascript,'+encodeURIComponent(mocks[spec]),shortCircuit:true};return next(spec,ctx)}});
const current=await import('./qa-job-slip-trial.mjs');

hook.deregister();
const {readPaymentEvidence}=await import('../evidence.mjs');
const owners={C:{id:'QA-C',fixture:'one',prefix:'QA-M-C',client:'test1',account:'primary'},A:{id:'QA-A',fixture:'two',prefix:'QA-H-A',client:'test2',account:'secondary'}};
const setup=(name='C')=>{
 const a=name==='A', {id,fixture,prefix,client}=owners[name], stage=a?'final':'deposit',amount=a?8300:6000,ref=prefix+'-'+stage;
 const slip={simulationOnly:true,job:id,ref,stage,amountSatang:amount*100,currency:'THB',slipId:'TEST-'+ref+'-01'};
 const row={schema:'job-trial-v1',owner:'aaaaaaaaaa0000000',sentAt:'2026-12-15T01:00:00.000Z',slip,state:a?'review':'confirmed',receipt:a?null:'QA-R-C-aaaaaaaaaa',confirmedAt:a?null:'2026-12-15T02:00:00.000Z'};
 const item={history:[],total:a?1230000:2000000,paid:a?400000:0,received:a?400000:0,deposit:a?400000:600000,credit:0,left:a?830000:2000000,review:{id,hasProof:true,due:0}};
 const bill={ref,stage,client,job:id,amount,intent:'pending_review',status:'pending',transaction:null,key:'test'};
 const data={version:'two-owners-v1',table:{record:'qa-only-'+name,saved:true,receipt:slip.slipId},payments:[bill]};
 const store=new Map(),puts=[];
 const env={owners,QA_PAYMENT_EVIDENCE_VERSION:{id:'a20377bb-003e-4c20-ade9-17d295018f44'},QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_JOB_REVIEW_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},QA_PAYMENT_EVIDENCE_ENABLED:'true',
 QA_STORAGE:{get:async k=>k.startsWith('qa-job-simulation/')?{json:async()=>row,size:600,etag:'qa'}:store.has(k)?{size:store.get(k).length,text:async()=>store.get(k),json:async()=>JSON.parse(store.get(k))}:null,
 list:async({prefix,limit})=>({objects:[...store.keys()].sort().filter(k=>k.startsWith(prefix)).slice(0,limit).map(key=>({key,size:500}))}),
 put:async(k,v,opt)=>{assert(opt.onlyIf.etagDoesNotMatch==='*');if(store.has(k))return null;puts.push(k);assert(k.startsWith('qa-evidence/payment-2027/v1/')||k.startsWith('qa-job-confirmation/'));store.set(k,v);return true}}};
 const account={subject:name,fixtureId:fixture};
 const read=(mod=current,status=200,opts)=>mod.jobTrialPage(new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/'+id,opts),env,account,(_,subject)=>mod.trialFor(env,subject,item,data),(_,body)=>new Response(body,{status}));
 const admin=async()=>{const url='https://admin.invalid/v1/admin/kenji/qa/line-oa';const r=await handleMembershipQa(new Request(url,{method:'POST',headers:{origin:'https://admin.invalid','content-type':'application/json'},body:JSON.stringify({qaJob:name,text:a?'ชำระส่วนที่เหลือ':'มัดจำงาน',reportedAt:null})}),{id:'tester',role:'owner'},{KENJI_PAYMENT_QA_EVIDENCE:{read:()=>readPaymentEvidence(env)}});return [r.status,await r.json()]};
 return {read,admin,account,store,puts,row,bill,item,data,env};
};
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
function confirm(f,source=origin,slip=f.row.slip){
 return f.read(current,200,{method:'POST',headers:{origin:source},body:new URLSearchParams({fixture:encodeURIComponent(JSON.stringify(slip)),action:'simulate_confirmation'})});
}
for(const name of ['A','C']){
 const a=name==='A',balance=a?0:1400000;
 test(name+' owner GET → simulation → MY MMD → Kenji and duplicate protection',async()=>{
  const f=setup(name);
  const before=JSON.stringify([f.row,f.bill,f.item,f.data]);
  const view=await f.read();assert.equal(view.status,200);assert.match(await view.text(),/simulate_confirmation/);
  const [resp,old]=await f.admin();assert.equal(resp,200);assert.equal(old.state,'received');assert.equal(old.action,null);
  const both=await Promise.all([confirm(f),confirm(f)]);
  assert.deepEqual(both.map(r=>r.status).sort(),[303,409]);
  assert.equal((await confirm(f)).status,409);
  for(let i=0;i<2;i++){
    const r=await f.read();assert.equal(r.status,200);const html=await r.text();
    assert.ok(html.includes(a?'คงเหลือ 0.00 บาท':'คงเหลือ 14,000.00 บาท'));
    assert.ok(html.includes(a?'ชำระแล้วรวมมัดจำ 12,300.00 บาท':'ชำระแล้วรวมมัดจำ 6,000.00 บาท'));
    assert.doesNotMatch(html,/simulate_confirmation/);assert.equal(html.includes("simulate_final_c"),!a);
    const [status,b]=await f.admin();assert.equal(status,200);assert.equal(b.state,a?'settled':'deposit');assert.equal(b.creditSatang,0);
    assert.equal(b.balanceSatang,balance);assert.equal(b.action,a?null:'ดูยอดงานจอง');
    assert.equal(b.send_enabled,false);assert.equal(b.production_write,false);
  }
  assert.equal(f.puts.filter(k=>k.startsWith('qa-job-confirmation/')).length,1);
  assert.equal(before,JSON.stringify([f.row,f.bill,f.item,f.data]));
 });
 for(const [reason,change,code] of [
 ['other account',f=>f.account.subject=a?'C':'A',403],['wrong fixture',f=>f.account.fixtureId='other',403],
 ['missing proof',f=>f.item.review.hasProof=false,503],['unsaved',f=>f.data.table.saved=false,409],
 ['wrong reference',f=>f.data.table.receipt='other',503],['wrong amount',f=>f.bill.amount++,503],
 ['no version',f=>delete f.env.QA_PAYMENT_EVIDENCE_VERSION,409],['other channel',f=>f.env.QA_LINE_CHANNEL_ID='invalid',409],
 ['storage error',f=>f.env.QA_STORAGE.put=async()=>{throw Error()},503]
 ])test(name+' '+reason,async()=>{const f=setup(name);change(f);assert.equal((await confirm(f)).status,code);assert.equal(f.puts.length,0)});
 test(name+' incorrect origin / wrong slip',async()=>{const f=setup(name);assert.equal((await confirm(f,'https://other.invalid')).status,403);assert.equal((await confirm(f,origin,{...f.row.slip,amountSatang:0})).status,400);assert.equal(f.puts.length,0)});
 test(name+' reject damaged simulation',async()=>{const f=setup(name);await confirm(f);f.store.set(f.puts[0],'{}');assert.equal((await f.read()).status,503);assert.equal((await f.admin())[0],409)});
}


const prevVersion='08cb0a4a-ec40-4ac6-885a-5d1fa9e24411';
const finalForm=async f=>{
 const r=await f.read();assert.equal(r.status,200);const html=await r.text();
 assert.match(html,/คงเหลือ 14,000.00 บาท/);assert.match(html,/simulate_final_c/);
 return html.match(/name="fixture" value="([^"]+)"/)[1];
};
const payFinal=(f,fixture,src=origin)=>f.read(current,200,{method:'POST',headers:{origin:src},body:new URLSearchParams({fixture,action:'simulate_final_c'})});
async function fromV324(name='C'){
 const f=setup(name),v=f.env.QA_PAYMENT_EVIDENCE_VERSION;
 f.env.QA_PAYMENT_EVIDENCE_VERSION={id:prevVersion};
 assert.equal((await confirm(f)).status,303);
 f.env.QA_PAYMENT_EVIDENCE_VERSION=v;
 return f;
}
test('C: prior v324 deposit, server balance, one final, refresh, Kenji + MY MMD',async()=>{
 const f=await fromV324(),depositKey=f.puts[0],before=f.store.get(depositKey);
 const fixture=await finalForm(f);
 const [s,d]=await f.admin();assert.equal(s,200);assert.equal(d.balanceSatang,1400000);assert.equal(d.action,'ดูยอดงานจอง');
 assert.equal((await confirm(f)).status,409);
 const rs=await Promise.all([payFinal(f,fixture),payFinal(f,fixture)]);
 assert.deepEqual(rs.map(r=>r.status).sort(),[303,409]);
 assert.equal((await payFinal(f,fixture)).status,409);
 for(let i=0;i<2;i++){
  const r=await f.read();assert.equal(r.status,200);const html=await r.text();
  for(const msg of ['QA-C · ชำระครบแล้ว','คงเหลือ 0.00 บาท','มัดจำที่ยืนยันแล้ว 6,000.00 บาท','ครั้งนี้ 14,000.00 บาท','ชำระแล้วรวมมัดจำ 20,000.00 บาท'])assert.ok(html.includes(msg),msg);
  assert.doesNotMatch(html,/<button|<form|simulate_final_c/);
  const [status,b]=await f.admin();assert.equal(status,200);assert.equal(b.state,'settled');assert.equal(b.creditSatang,0);assert.match(b.answer,/ใช้เครดิต 0 บาท/);assert.equal(b.balanceSatang,0);assert.equal(b.action,null);assert.equal(b.finalConfirmed,true);
  assert.equal(b.send_enabled,false);assert.equal(b.production_write,false);assert.match(b.answer,/ชำระครบแล้ว คงเหลือ 0 บาท/);
 }
 assert.equal(f.store.get(depositKey),before);assert.equal(f.puts.filter(k=>k.includes('/final-c/')).length,1);assert.equal(f.bill.status,'pending');
});
test('A keeps previous payment, C final forbidden',async()=>{const f=await fromV324('A');assert.equal((await payFinal(f,'x')).status,409);assert.match(await (await f.read()).text(),/QA-A · ชำระครบแล้ว/);assert.equal((await f.admin())[1].action,null)});
test('archived C only: no final without separate deposit confirmation',async()=>{const f=setup();assert.equal((await payFinal(f,'x')).status,409);assert.doesNotMatch(await (await f.read()).text(),/simulate_final_c/)});
for(const [name,mutate,code] of [
 ['wrong account',f=>f.account.subject='A',403],['wrong fixture',f=>f.account.fixtureId='two',403],
 ['mismatched amount',f=>f.bill.amount=1,503],['stale source row',f=>f.data.table.record='replacement',409],
 ['missing deposit',f=>f.store.delete(f.puts[0]),409],['corrupt deposit',f=>f.store.set(f.puts[0],'{}'),503],
 ['storage failed',f=>f.env.QA_STORAGE.put=async()=>{throw Error()},503]
])test('C final rejects '+name,async()=>{const f=await fromV324(),x=await finalForm(f);mutate(f);assert.equal((await payFinal(f,x)).status,code);assert.equal(f.puts.filter(k=>k.includes('/final-c/')).length,0)});
test('C final rejects wrong origin, tampered amount and forged deposit receipt',async()=>{const f=await fromV324(),x=await finalForm(f);assert.equal((await payFinal(f,x,'https://other.invalid')).status,403);assert.equal((await payFinal(f,x.replace('1400000','1400001'))).status,400);assert.equal((await payFinal(f,x.replace('QA-M-C-deposit','OTHER'))).status,400)});
test('C corrupt final: no final evidence or amounts returned',async()=>{const f=await fromV324(),x=await finalForm(f);await payFinal(f,x);f.store.set(f.puts.at(-1),'{}');const r=await f.read();assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/20,000/);assert.equal((await f.admin())[1].state,'deposit')});
