import {runInNewContext} from 'node:vm';
import {watchHome} from './staging.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {neutralRuntime,composeNeutral,neutralBase,curtain} from './neutral-home.mjs';

test('Home stays neutral for both URL hints until the resolver succeeds',()=>{
  let pending;
  neutralRuntime((anchor,replacement)=>{
    if(anchor.startsWith('const worldPending')) pending=replacement;
  });
  for(const hint of ['sigil','curated',null]) {
    const rt={session:'checking'};
    const check=Function('rt','worldInUrl','OPENING','current',pending+' return worldPending;')(rt,!!hint,[], 'home');
    for(const session of ['checking','required','error',undefined,'ok']) {
      rt.session=session;
      assert.equal(check(),session!=='ok');
    }
  }
  assert.match(curtain,/#app:not\(\.world-pending\)\{display:none!important/);
});

test('rejects drift before editing a QA export',()=>{
  assert.throws(()=>composeNeutral('unknown',{}),/baseline/);
  assert.throws(()=>composeNeutral(neutralBase,Object.fromEntries(Array.from({length:156},(_,n)=>[n,'']))),/baseline/);
});

for (const [from,to] of [['public','sigil'],['sigil','public']]) {
  test(from+' to '+to+' drops the delayed Home response even without a change event',async()=>{
    const document={cookie:'__Host-mmdHomeEpoch='+ 'a'.repeat(64)};
    let resolve,clears=0;
    const guard=runInNewContext('('+watchHome+')(clear)',{
      window:{fetch:()=>new Promise(r=>{resolve=r})},document,
      addEventListener(){},requestAnimationFrame(){},clear(){clears++}
    });
    const pending=guard.checked('/qa/next-lv/home-access');
    document.cookie='__Host-mmdHomeEpoch='+ 'b'.repeat(64);
    resolve(Response.json({audience:from},{headers:{'x-mmd-qa-home-proof':'a'.repeat(64)}}));
    await assert.rejects(pending,/Session unavailable/);
    assert.equal(guard.live(),false);
    assert.equal(clears,1);
  });
}
