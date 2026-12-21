import test from 'node:test';
import assert from 'node:assert/strict';
import {handleMembershipQa} from '../../../../admin-worker/src/kenji-oa-3545-qa.mjs';
import {readPaymentEvidence} from '../evidence.mjs';
import {recordJobTrialEvidence} from './payment-evidence.mjs';
import {composeJobOrdering} from './compose-v328.mjs';

function fixture(id, reverse = false) {
  const a = id === 'A', store = new Map(), at = Date.now() - 100;
  const env = {
    QA_ENABLED:'true', QA_PAYMENT_EVIDENCE_ENABLED:'true',
    QA_LIFF_ID:'2012247942-w3oDpgpB', QA_LINE_CHANNEL_ID:'2012247942',
    QA_PAYMENT_EVIDENCE_VERSION:{id:'a20377bb-003e-4c20-ade9-17d295018f44'},
    QA_STORAGE:{
      async put(key, data) {
        // Force opposite lexical suffix orders without relying on random UUIDs.
        const suffix = reverse ? 99 - store.size : 10 + store.size;
        store.set(key.replace(/[0-9a-f-]{36}\.json$/,suffix+'.json'),JSON.parse(data));
        return true;
      },
      async list({prefix,limit}) {
        const keys = [...store.keys()].filter(k=>k.startsWith(prefix)).sort();
        return {objects:keys.slice(0,limit).map(key=>({key,size:500})),truncated:keys.length>limit};
      },
      async get(key) { return {json:async()=>structuredClone(store.get(key))}; }
    }
  };
  async function add(stage, offset=0) {
    const slip = {simulationOnly:true,job:'QA-'+id,ref:a?'QA-H-A-final':'QA-M-C-deposit',
      amountSatang:a?830000:600000};
    const final = stage==='final' ? {simulationOnly:true,job:'QA-C',ref:'QA-M-C-final',
      depositRef:slip.ref,stage:'final',currency:'THB',amountSatang:1400000} : null;
    const row = {state:final?'confirmed':stage};
    assert.ok(await recordJobTrialEvidence(env,{account:a?'secondary':'primary',slip,final,row},()=>at+offset));
  }
  async function check(state, balance, action=null) {
    const before = structuredClone(store);
    const request = new Request('https://qa.example/v1/admin/kenji/qa/line-oa',{
      method:'POST',headers:{origin:'https://qa.example','content-type':'application/json'},
      body:JSON.stringify({qaJob:id,text:a?'ชำระส่วนที่เหลือ':'มัดจำงาน',reportedAt:null})
    });
    const res = await handleMembershipQa(request,{id:'tester',role:'owner'},
      {KENJI_PAYMENT_QA_EVIDENCE:{read:()=>readPaymentEvidence(env)}});
    const data = await res.json();
    assert.deepEqual(store,before);
    if (state==='blocked') {
      assert.equal(res.status,409);
      assert.equal(data.action,undefined);
      assert.equal(data.balanceSatang,undefined);
      return;
    }
    assert.equal(res.status,200);
    assert.deepEqual([data.state,data.balanceSatang,data.action,data.send_enabled,data.production_write],
      [state,balance,action,false,false]);
  }
  return {add,check,store,env};
}

for (const reverse of [false,true]) {
  test('same ms, A and C receipt chains, reverse suffix order = '+reverse,async()=>{
    const a=fixture('A',reverse), c=fixture('C',reverse);
    for (const f of [a,c]) {
      await f.add('due');
      await f.add('review');
      await f.add('confirmed');
    }
    await a.check('settled',0);
    await c.check('deposit',1400000,'ดูยอดงานจอง');
    await c.add('final');
    await c.add('confirmed'); // late retry of the deposit cannot revive the CTA
    await c.check('settled',0);
    await c.check('settled',0);
    await c.add('review',1); // actual newer timestamps always win
    await c.check('received',2000000);
  });
}
test('conflicting same-ms evidence never enables a balance or CTA',async()=>{
  for(const bad of [{account:'secondary'},{workerVersion:null},{login:'unknown'},
    {refs:['QA#0000000000000000']},{httpStatus:503},{outcome:'pass'},
    {reason:'page_response'},{at:'2026-01-01T00:00:00.000Z'}]) {
    const f=fixture('C');
    await f.add('review');
    await f.add('confirmed');
    Object.assign(f.store.values().next().value,bad);
    await f.check('blocked');
  }
});
test('never choose from an incomplete group or fall back to older evidence',async()=>{
  const f=fixture('C');
  await f.add('confirmed',-1);
  for(let i=0;i<8;i++)await f.add('final');
  await f.check('settled',0);
  await f.add('confirmed');
  await f.check('blocked');
  const list=f.env.QA_STORAGE.list;
  f.env.QA_STORAGE.list=args=>list({...args,limit:1});
  await f.check('blocked');
});
test('offline ordering overlay refuses an unverified gateway',()=>{
  assert.throws(()=>composeJobOrdering('unrelated'),/Unexpected v328/);
});
