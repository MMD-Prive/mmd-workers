import test from 'node:test';
import assert from 'node:assert/strict';
import {readStatusActivity,upgradeStatusActivity} from './compose-kenji-status.mjs';

const p='Points ใช้ได้ 133 · รอยืนยัน 30 · หมดอายุ 15';
const w='Wallet 80 บาท';
const h='คำขอและประวัติ ทั้งหมด 2 รายการ · ยืนยันนัด 2 · ใช้บริการแล้ว 0';
const full=[p,w,h].join('\n');
const response=(reply,status=200,marker='isolated-synthetic',model_calls=0)=>
  Response.json({reply,model_calls},{status,headers:{'x-mmd-qa-environment':marker}});
async function run(inputs,expected,deadline=Date.now()+12000){
  let calls=0;
  const result=await readStatusActivity(async signal=>{
    assert.ok(signal instanceof AbortSignal);
    const value=inputs[calls++];
    if(value instanceof Error)throw value;
    return value;
  },deadline);
  assert.equal(calls,expected);
  return result;
}
test('complete first read including zero needs no retry',async()=>{
  const zero=full.replace('80 บาท','0 บาท');
  assert.deepEqual(await run([response(zero)],1),{summary:zero,canCompare:true});
});
for(const partial of ['Points รอตรวจสอบ\nWallet รอตรวจสอบ\nคำขอและประวัติ รอตรวจสอบ',
  [p,'Wallet รอตรวจสอบ',h].join('\n'),[p,w,'คำขอและประวัติ รอตรวจสอบ'].join('\n')]){
  test('one tap recovers '+partial.slice(-25)+' '+partial.length,async()=>{
    assert.deepEqual(await run([response(partial),response('Standard\n'+full)],2),{summary:full,canCompare:true});
  });
}
test('transient timeout or 503 can recover',async()=>{
  for(const failure of [new DOMException('slow','TimeoutError'),response('',503)])
    assert.equal((await run([failure,response(full)],2)).summary,full);
});
test('never combine different partial snapshots or invent balances',async()=>{
  const result=await run([response(p+'\n'+h),response(w)],2);
  assert.equal(result.summary,[p,'Wallet รอตรวจสอบ',h].join('\n'));
  assert.equal(result.canCompare,false);
});
test('denied, untrusted or model-generated responses stop immediately',async()=>{
  for(const failure of [response(full,403),response(full,401),response(full,200,'other'),response(full,200,'isolated-synthetic',1)])
    assert.equal((await run([failure],1)).summary,'');
  assert.equal((await run([response(p),response(full,403)],2)).summary,'');
});
test('no new reads beyond the deadline',async()=>{
  assert.equal((await run([],0,Date.now())).summary,'');
});

test('roll forward only the status reader from the deployed QA adapter',()=>{
  const head='// https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev\n';
  const tail='        } catch {\n          return unavailable();\n        }';
  const source=head+"          const quote=await verifiedGrants(); let summary='';\n"+tail;
  const next=upgradeStatusActivity(source);
  assert.ok(next.startsWith(head) && next.endsWith(tail));
  assert.ok(next.includes(readStatusActivity.toString()));
  assert.ok(next.includes('if(!quote.ok)return unavailable()'));
  assert.throws(()=>upgradeStatusActivity(next));
});
