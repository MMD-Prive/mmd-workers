import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { activeVersion } from './admin-current-session-code-only.mjs';
import { coordinate, validatePlan } from './job-board-coordinated-release.mjs';
import { pins as screening } from './job-board-screening-release.mjs';
import { pins as presentation } from './job-board-presentation-release.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const publicName = 'public-access-worker';
const targets = ['partner-shortlist-worker','admin-worker','immigrate-worker'];
const publicPin = pins => pins.find(p => p.name === publicName);
const code = name => 'export default '+JSON.stringify(name)+';';
const previous = name => 'export const previous = '+JSON.stringify(name)+';';

function fixture(manifest = screening) {
  const pins = structuredClone(manifest);
  const writes = [], changes = {}, states = {}, modules = new Map();
  for (const p of pins) {
    const completed = p.name === publicName && p.hash === p.expected;
    const source = completed ? code(p.name) : previous(p.name);
    p.hash = hash(source);
    p.expected = hash(code(p.name));
    modules.set(p.base,source);
    p.count = 1;
    states[p.name] = {base:p.base,latest:p.latest,deploy:p.deploy};
  }
  function advance(name, source = code(name)) {
    const id = randomUUID();
    modules.set(id,source);
    states[name] = {base:id,latest:id,deploy:randomUUID()};
  }
  if (manifest === screening) advance(publicName);
  const connect = pin => ({
    snapshot: async () => ({...states[pin.name]}),
    moduleFor: async id => Buffer.from(modules.get(id)),
    async api(path,body) {
      const {name} = pin;
      if (!body) {
        const id = path.split('/').pop();
        assert.ok(modules.has(id));
        const runtime = {compatibility_date:'2026-01-01'};
        return {id,resources:{script:{},script_runtime:runtime,bindings:[
          {name:changes[id] || 'STORE',type:'kv_namespace'}
        ]}};
      }
      assert.notEqual(name,publicName);
      const state = states[name];
      if (path === '/versions?bindings_inherit=strict') {
        writes.push('upload '+name);
        const id = randomUUID();
        modules.set(id,await body.get(pin.entry).text());
        state.latest = id;
        return {id};
      }
      assert.equal(path,'/deployments');
      assert.deepEqual(JSON.parse(body).versions,[{version_id:state.latest,percentage:100}]);
      writes.push('deploy '+name);
      state.base = state.latest;
      state.deploy = randomUUID();
      return {id:state.deploy};
    }
  });
  const run = (opts = {}) => coordinate({pins,patch:code,connect,sourceSha:'a'.repeat(40),
    message:'test',save:()=>{},authorize:async()=>{},...opts});
  return {run,writes,states,advance,changes,pins,modules};
}

test('reviewed public digest tracks the automatic builds, distinct from an overlay',()=>{
  assert.equal(publicPin(presentation).expected,publicPin(screening).hash);
  assert.equal(publicPin(screening).expected,'654173ee9d03f1be2bdf22b3c6c5c3e888dd53c3cc60330ab586333a3cdbee50');
  assert.throws(()=>validatePlan([...screening,screening[0]]));
});

for (const [scope,manifest] of [['#3650',presentation],['#3658',screening]]) {
  test(scope+' automatic build is read-only, three uploads then three promotions, retry is a no-op',async()=>{
    const {run,writes,states} = fixture(manifest);
    const before = {...states[publicName]};
    const receipts = await run();
    assert.deepEqual(writes,['upload','deploy'].flatMap(action=>targets.map(name=>action+' '+name)));
    assert.equal(publicPin(receipts).verified_existing,true);
    assert.deepEqual(publicPin(receipts).observed,before);
    writes.length = 0;
    assert.ok((await run()).every(r=>r.verified_existing));
    assert.deepEqual(writes,[]);
  });
}

for (const [reason,mutate] of [
  ['unexpected public code',f=>f.advance(publicName,'unexpected')],
  ['stale public baseline',f=>{const {base,deploy,latest}=publicPin(f.pins);f.states[publicName]={base,deploy,latest};}],
  ['pending upload',f=>{f.states[publicName].latest=randomUUID();}],
  ['public configuration drift',f=>{f.changes[f.states[publicName].base]='DIFFERENT';}],
  ['unrelated admin deploy',f=>f.advance('admin-worker','unreviewed')],
  ['wrong candidate',f=>{f.pins.find(p=>p.name==='immigrate-worker').expected='f'.repeat(64);}]
]) {
  test(reason+' stops before any write', async()=>{
    const f = fixture();
    mutate(f);
    await assert.rejects(f.run());
    assert.deepEqual(f.writes,[]);
  });
}

test('a partial release skips only the exact matching active candidate',async()=>{
  const f = fixture();
  f.advance(targets[0]);
  await f.run();
  assert.deepEqual(f.writes,['upload','deploy'].flatMap(a=>targets.slice(1).map(n=>a+' '+n)));
});

test('unapproved release never connects',async()=>{
  const f = fixture();
  await assert.rejects(f.run({authorize:async()=>{throw Error('approval missing');},
    connect:()=>assert.fail('unexpected connection')}),/approval missing/);
  assert.deepEqual(f.writes,[]);
});

test('another auto deployment during staging stops traffic changes even with identical bytes',async()=>{
  const f = fixture();
  await assert.rejects(f.run({authorize:async()=>{if(f.writes.length===3)f.advance(publicName);}}),/changed during release/);
  assert.deepEqual(f.writes,targets.map(n=>'upload '+n));
});

test('split traffic is never accepted as an automatic release',()=>{
  assert.throws(()=>activeVersion({id:randomUUID(),strategy:'percentage',versions:[
    {version_id:randomUUID(),percentage:50},{version_id:randomUUID(),percentage:50}]}),/split traffic/);
});

test('read-only Admin with matching bytes is verified and never uploaded or deployed',async()=>{
  const f = fixture(presentation);
  const p = f.pins.find(p=>p.name==='admin-worker');
  p.readOnly=true;
  p.expected=p.hash;
  // #3650's historical fixture includes a later pending Admin version. The
  // #3711 live read-only pin is fully deployed, so align the simulated latest.
  p.latest=p.base;
  f.states[p.name].latest=p.base;
  const before={...f.states[p.name]};
  const receipts=await f.run();
  assert.deepEqual(f.states[p.name],before);
  assert.equal(receipts.find(r=>r.name===p.name).verified_existing,true);
  assert.deepEqual(f.writes,['upload','deploy'].flatMap(a=>targets.filter(n=>n!==p.name).map(n=>a+' '+n)));
});
test('read-only Admin cannot have changed target bytes',()=>{
  const f=fixture(presentation);
  f.pins.find(p=>p.name==='admin-worker').readOnly=true;
  assert.throws(()=>validatePlan(f.pins),/read-only worker/);
});

test('read-only Admin with a pending version stops before any write',async()=>{
  const f=fixture(presentation);
  const p=f.pins.find(p=>p.name==='admin-worker');
  p.readOnly=true;
  p.expected=p.hash;
  await assert.rejects(f.run(),/pending version/);
  assert.deepEqual(f.writes,[]);
});
