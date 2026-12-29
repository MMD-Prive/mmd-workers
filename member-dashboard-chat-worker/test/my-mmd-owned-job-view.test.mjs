import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('hidden and restored page clears old receipts and reloads for the current session', async () => {
  const script = await readFile(new URL('../src/my-mmd-owned-job-view.js', import.meta.url), 'utf8');
  const listeners = {}, win = {}, pending = [];
  let clears = 0, renders = 0;
  const ctx = {
    RT: {LIVE:new Set(), PAGES:{}, rt:{session:'ok'}},
    current:'owned-job-receipts', world:'sigil', bind(){},
    app:{replaceChildren(){clears++},querySelector(){return null}},
    document:{body:{dataset:{}},visibilityState:'visible',addEventListener:(k,f)=>listeners[k]=f},
    window:{addEventListener:(k,f)=>win[k]=f},
    fetch:()=>new Promise(resolve=>pending.push(resolve)),
    render(){renders++;ctx.RT.PAGES['owned-job-receipts']()}, go(){},
  };
  vm.runInNewContext(script,ctx);
  ctx.RT.PAGES['owned-job-receipts']();
  assert.equal(pending.length,1);
  ctx.document.visibilityState='hidden'; listeners.visibilitychange();
  assert.equal(clears,1);
  ctx.document.visibilityState='visible'; listeners.visibilitychange();
  assert.equal(clears,2); assert.equal(pending.length,2);
  pending[0]({ok:true,json:async()=>({ok:true,items:[{date:'2026-01-01'}]})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(renders,1,'stale request must not render');
  win.pagehide(); assert.equal(clears,3);
  win.pageshow({persisted:true}); assert.equal(clears,4); assert.equal(pending.length,3);
  win.blur(); assert.equal(clears,5);
  win.focus(); assert.equal(clears,6); assert.equal(pending.length,4);
  pending[2]({ok:true,json:async()=>({ok:true,items:[{date:'2026-01-01'}]})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(renders,3,'response from before window switch must not render');
});
