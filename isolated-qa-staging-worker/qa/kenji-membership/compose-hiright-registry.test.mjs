import test from 'node:test';
import assert from 'node:assert/strict';
import {patchHiright} from './compose-hiright-registry.mjs';

const source=`const show=async(line,mode)=>{
   const result=await reader.isolatedStatus(line,premium,mode);
   if(!result||result.payment_enabled!==false)return null;
   return result;
 };
 if(line===premium)return show(premium,'premium');
 return show(line,'verified');`;
const run=new (Object.getPrototypeOf(async()=>{}).constructor)('reader','line','premium',patchHiright(source));
const active={state:'active',tier:'Premium',expiresAt:'2028-10-22',payment_enabled:false,care:{status:'pending'}};
test('owner preserves valid care, retries unavailable status only and never derives spend',async()=>{
  for(const first of [active,null,Error('timeout'),{payment_enabled:true}]){
    const calls=[];
    const data=await run({isolatedStatus:(line,p,mode)=>{
      calls.push(mode);
      if(mode==='premium-display')return active;
      if(first instanceof Error)throw first;
      return first;
    }},'premium','premium');
    if(first===active)assert.equal(data,active);
    else if(first?.payment_enabled)assert.equal(data,null);
    else assert.deepEqual(data,{...active,care:null});
    assert.equal(calls.length,first===active||first?.payment_enabled?1:2);
  }
});
test('no cross-account fallback or elevated response',async()=>{
  for(const line of ['premium','other'])for(const patch of [{payment_enabled:true},{state:'blocked'},{tier:'Standard'},{expiresAt:null}]){
    assert.equal(await run({isolatedStatus:(l,p,mode)=>{
      if(line==='other')assert.equal(mode,'verified');
      return mode==='premium-display'?{...active,...patch}:null;
    }},line,'premium'),null);
  }
  assert.throws(()=>patchHiright(''),/drift/);
});
