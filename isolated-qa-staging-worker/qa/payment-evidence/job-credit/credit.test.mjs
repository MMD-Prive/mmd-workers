import test from 'node:test';
import assert from 'node:assert/strict';
import {handleMembershipQa} from '../../../../admin-worker/src/kenji-oa-3545-qa.mjs';
import {readPaymentEvidence} from '../evidence.mjs';
import {observeCreditB,readCreditB} from './credit-evidence.mjs';
import {recordJobTrialEvidence} from '../job-settlement/payment-evidence.mjs';
import {composeCredit} from './compose-v325.mjs';

const primary = 'qa-primary';
const job = {
  review:{id:'QA-B',hasProof:false,due:0},
  history:[{stage:'deposit',amount:500000},{stage:'final',amount:650000}],
  total:2500000,deposit:500000,received:500000,paid:1150000,
  creditPaid:1000000,creditBonus:350000,credit:1350000,left:0
};
function fixture(){
  const storage = new Map();
  const env = {
    QA_JOB_REVIEW_ENABLED:'true', QA_LINE_SUBJECT:primary, QA_ENABLED:'true',
    QA_LIFF_ID:'2012247942-w3oDpgpB', QA_LINE_CHANNEL_ID:'2012247942',
    QA_PAYMENT_EVIDENCE_ENABLED:'true', QA_JOB_FIXTURE_LEDGER_V1:{version:'modeling-v1'},
    QA_PAYMENT_EVIDENCE_VERSION:{id:'a20377bb-003e-4c20-ade9-17d295018f44'},
    QA_STORAGE:{
      list:async()=>({objects:[]}),
      put:async(key,value)=>{
        assert.equal(key,'qa-evidence/payment-2027/v1/job-credit/'+env.QA_PAYMENT_EVIDENCE_VERSION.id+'.json');
        storage.set(key,value);
        return true;
      },
      get:async key=>storage.has(key)?{size:storage.get(key).length,json:async()=>JSON.parse(storage.get(key))}:null
    }
  };
  function call(extra={},role='owner',change={}){
    const request = new Request('https://qa.example/v1/admin/kenji/qa/line-oa',{
      method:'POST',headers:{origin:'https://qa.example','content-type':'application/json'},
      body:JSON.stringify({qaJob:'B',text:'ตรวจเครดิตงาน B',reportedAt:null,...extra})
    });
    return handleMembershipQa(request,{id:'tester',role},{KENJI_PAYMENT_QA_EVIDENCE:{
      read:async()=>{
        const data=await readPaymentEvidence(env);
        const creditJob=await readCreditB(env);
        if(creditJob)Object.assign(creditJob,change);
        return {...data,creditJob};
      }
    }});
  }
  return {env,call,storage};
}

test('B requires primary QA observation and an owner, with no caller amount',async()=>{
  const {env,call,storage}=fixture();
  assert.equal(await observeCreditB(env,'secondary',[job]),false);
  assert.equal(storage.size,0);
  assert.equal((await call()).status,409);
  assert.equal((await call({},'staff')).status,403);
  assert.equal((await call({amount:0})).status,400);
  assert.equal((await call({text:'โอนแล้ว'})).status,400);
});

test('B refreshes replace only one observation and never offer payment or LINE send',async()=>{
  const {env,call,storage}=fixture();
  const before=structuredClone(job);
  for(let i=0;i<2;i++){
    assert.ok(await observeCreditB(env,primary,[job]));
    const data=await (await call()).json();
    assert.equal(data.creditSatang,1350000);
    assert.equal(data.balanceSatang,0);
    assert.equal(data.action,null);
    assert.equal(data.send_enabled,false);
    assert.equal(data.production_write,false);
    assert.match(data.answer,/25,000 บาท.*11,500 บาท.*13,500 บาท.*10,000 บาท.*3,500 บาท.*0 บาท/);
    assert.equal(storage.size,1);
    assert.doesNotMatch([...storage.values()][0],/qa-primary|history/);
    assert.deepEqual(job,before);
  }
});

test('B denies stale, future, mismatched or missing observations',async()=>{
  const {env,call}=fixture();
  assert.ok(await observeCreditB(env,primary,[job]));
  for(const change of [
    {at:new Date(Date.now()-1800010).toISOString()},{at:new Date(Date.now()+60000).toISOString()},
    {workerVersion:null},{workerVersion:'285ac52a-e0f1-4d0b-ab83-f5e8e7f6fb06'},
    {account:'secondary'},{login:'unknown'},{amounts:{credit:2700000}},{job:'QA-A'}
  ]) assert.equal((await call({},'owner',change)).status,409);
  env.QA_STORAGE.get=async()=>{throw Error('offline')};
  assert.equal((await call()).status,409);
});

test('B invalidates a prior success on duplicates, pending proof or incomplete credit',async()=>{
  const {env,call}=fixture();
  for(const items of [[],[job,job],[{...job,history:[...job.history,job.history[0]]}],
    [{...job,review:{...job.review,hasProof:true}}],[{...job,credit:job.credit*2}],
    [{...job,creditBonus:0}],[{...job,left:1}]]){
    assert.ok(await observeCreditB(env,primary,[job]));
    assert.ok(await observeCreditB(env,primary,items));
    assert.equal((await call()).status,409);
  }
});

test('B offline composition refuses an unrecognized evidence source',()=>{
  assert.throws(()=>composeCredit({'payment-evidence.mjs':'other'}),/Unexpected isolated QA/);
});

test('A/B/C share one v328 snapshot, reject v327 and never mutate on repeat reads',async()=>{
  const {env,storage}=fixture();
  env.QA_STORAGE.list=async({prefix,limit})=>({
    objects:[...storage.keys()].filter(k=>k.startsWith(prefix)).sort().slice(0,limit)
      .map(key=>({key,size:storage.get(key).length}))
  });
  env.QA_STORAGE.put=async(key,value)=>{storage.set(key,value);return true};
  assert.ok(await recordJobTrialEvidence(env,{
    account:'secondary',row:{state:'confirmed'},
    slip:{simulationOnly:true,job:'QA-A',ref:'QA-H-A-final',amountSatang:830000}
  }));
  assert.ok(await recordJobTrialEvidence(env,{
    account:'primary',row:{state:'confirmed'},
    slip:{simulationOnly:true,job:'QA-C',ref:'QA-M-C-deposit',amountSatang:600000},
    final:{simulationOnly:true,job:'QA-C',ref:'QA-M-C-final',depositRef:'QA-M-C-deposit',
      stage:'final',currency:'THB',amountSatang:1400000}
  }));
  assert.ok(await observeCreditB(env,primary,[job]));
  assert.equal(storage.size,3);
  const before=new Map(storage);
  env.QA_STORAGE.put=async()=>assert.fail('Unexpected write during QA preview');
  const prompts={A:'ชำระส่วนที่เหลือ',B:'ตรวจเครดิตงาน B',C:'มัดจำงาน'};
  function preview(qaJob,oldVersion){
    const request=new Request('https://qa.example/v1/admin/kenji/qa/line-oa',{
      method:'POST',headers:{origin:'https://qa.example','content-type':'application/json'},
      body:JSON.stringify({qaJob,text:prompts[qaJob],reportedAt:null})
    });
    return handleMembershipQa(request,{id:'tester',role:'owner'},{KENJI_PAYMENT_QA_EVIDENCE:{
      read:async()=>{
        const data=await readPaymentEvidence(env);
        data.creditJob=await readCreditB(env);
        if(oldVersion){
          const previous='e998f4c0-2600-4b8e-a0f0-7e49974eac4a';
          for(const {result} of data.rows)if(result)result.workerVersion=previous;
          data.creditJob.workerVersion=previous;
        }
        return data;
      }
    }});
  }
  for(const id of 'ABCABC'){
    const response=await preview(id,false);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.deepEqual([data.qaJob,data.creditSatang,data.balanceSatang,data.state,
      data.action,data.send_enabled,data.production_write],
      [id,id==='B'?1350000:0,0,'settled',null,false,false]);
    assert.equal((await preview(id,true)).status,409);
  }
  assert.deepEqual(storage,before);
});
