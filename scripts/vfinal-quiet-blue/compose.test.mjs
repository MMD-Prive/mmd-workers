import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {bundleHash} from '../vfinal-fast-home/staging.mjs';
import {compose,stagingVersion,baseline,imageSha} from './compose.mjs';
const folder=process.env.VFINAL_STAGING_SOURCE;
function load(dir,root=dir){
  return Object.fromEntries(readdirSync(dir,{withFileTypes:true}).flatMap(item=>{
    const path=join(dir,item.name);
    return item.isDirectory()?Object.entries(load(path,root)):[[path.slice(root.length+1),readFileSync(path)]];
  }));
}
test('composition pins 158 modules and preserves all other files',()=>{
  assert.ok(folder,'VFINAL_STAGING_SOURCE is required');
  const original=load(resolve(folder));
  assert.equal(Object.keys(original).length,158);
  assert.equal(bundleHash(original),baseline);
  const next=compose(stagingVersion,original);
  assert.equal(Object.keys(next).length,158);
  for(const key of Object.keys(original)){
    if(key!=='hardlock-home.mjs')assert.deepEqual(next[key],original[key],key);
  }
  const shell=next['hardlock-home.mjs'].toString();
  assert.match(shell,/_curated-new-year-2027\.png/);
  assert.match(shell,/_quiet-blue\.css/);
  assert.match(shell,/sigilFestiveNow/);
  assert.match(shell,/d713c0ad/);
  assert.equal(imageSha.length,64);
  assert.throws(()=>compose('wrong-version',original));
  assert.throws(()=>compose(stagingVersion,{...original,'hardlock-home.mjs':Buffer.from('changed')}));
});
