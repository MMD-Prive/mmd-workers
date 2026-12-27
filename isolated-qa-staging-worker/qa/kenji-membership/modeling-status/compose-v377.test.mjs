import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {compose, changes} from './compose-v377.mjs';

test('reject incomplete and changed exports', () => {
  assert.throws(() => compose({}), /Missing/);
  assert.throws(() => compose({'kenji-lv15.mjs':'unknown'}), /Unexpected/);
});

test('directory proof is single-use and requires matching owner and session', async () => {
  const code = changes['staging-access.mjs'][0][1].split('export async function stageAccess')[0];
  const e = {};
  let owner = {subject:'qa',accountKey:'key'};
  const {issue,take} = runInNewContext(code.replaceAll('export ','') +
    ';({issue:kenjiDirectory,take:consumeKenjiDirectory})', {
      stageAccess:async()=>({status:200,privateMember:true,subject:'qa',accountKey:'key'}),
      verifiedHomeAccount:async()=>owner
    });
  const req = cookie => new Request('https://qa.invalid',{headers:{cookie}});
  let count=0;
  for (const [key,cookie,want] of [['key','x',200],['other','x',403],['key','y',403]]) {
    const proof=await issue(req('x'),e);
    owner={subject:'qa',accountKey:key};
    const consume=p=>take(req(cookie),e,p,()=>count++);
    assert.equal((await consume({...proof})).status,403);
    assert.equal((await consume(proof)).status,want);
    assert.equal((await consume(proof)).status,403);
  }
  assert.equal(count,1);
});

test('Premium checks the QA channel and times both reads', async () => {
  const ops=changes['kenji-lv15.mjs'];
  const overlap=ops.find(([from])=>from.includes('const m=await e.QA_STANDARD_READER'))[1];
  const run=runInNewContext('(async (e,a,ms)=>{const deferPremium=null;'+overlap+
    'return [m,ready]})',{origin:'https://qa.invalid',Request,r:new Request('https://qa.invalid'),
    skin:async()=>({ok:true})});
  let reads=0;
  const env={QA_LIFF_ID:'wrong',QA_STANDARD_READER:{readMembership:async()=>++reads}};
  assert.equal((await run(env,{},{})).error,403);
  assert.equal(reads,0);
  env.QA_LIFF_ID='2012247942-w3oDpgpB';
  const ms={};
  const [member,activity]=await run(env,{},ms);
  assert.equal(member,1);
  assert.equal(activity.ok,true);
  assert.ok(ms.premium>=0 && ms.receiptActivity>=0);
});
