import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./studio-backfill.js', import.meta.url),'utf8');
const scope={window:{},URLSearchParams,AbortSignal};
vm.runInNewContext(source.replace('window.mountStudioBackfill=mount;', 'Object.assign(window,{classify,sourceTime,pages});'),scope);
const {classify,sourceTime,pages}=scope.window;
const model={id:'one',folder:'abc',name:'Model A',ready:true,world:'private'};
const row={folder:'abc',world:'private',photos:[{}]};
const db={models:[model],intakes:[],linked:new Set(),suspects:new Set(),names:new Set()};
for(const [title,changes,want] of [
  ['unique eligible model',{},'Ready'],
  ['no identity',{models:[]},'Needs Info'],
  ['multiple identities',{models:[model,model]},'Needs Info'],
  ['world mismatch',{models:[{...model,world:'public'}]},'Needs Info'],
  ['missing stats',{models:[{...model,ready:false}]},'Needs Info'],
  ['measurement evidence',{suspects:new Set(['one'])},'Needs Info'],
  ['possible duplicate',{names:new Set(['modela'])},'Needs Info'],
  ['resume saved intake',{intakes:[{model:'one',id:'saved'}]},'Review'],
  ['linked library card',{linked:new Set(['one'])},'Completed']
]) test(title,()=>assert.equal(classify(row,{...db,...changes})[0],want));
test('Travel and file limits',()=>{
  const travel={...row,world:'public'};
  assert.equal(classify(travel,{...db,models:[{...model,world:'public'}]})[0],'Ready');
  assert.equal(classify({...row,photos:[]},db)[0],'Needs Info');
  assert.equal(classify({...row,card:true},db)[0],'Needs Info');
});
test('Bangkok end exclusive and creation within range retained',()=>{
  const end=Date.parse('2026-12-18T00:00:00+07:00');
  assert.equal(sourceTime({created_at:'2026-12-17T16:59:59Z',updated_at:'2026-12-17T17:00:00Z'},end),end-1000);
  assert.equal(sourceTime({updated_at:'2026-12-17T17:00:00Z'},end),-Infinity);
});
test('page through results and fail on repeating cursor',async()=>{
  let i=0;
  scope.fetch=async()=>({ok:true,json:async()=>({ok:true,items:[++i],next_cursor:i===2?null:'more'})});
  assert.deepEqual([...await pages('',{})],[1,2]);
  await assert.rejects(pages('',{}),/ซ้ำ/);
});
