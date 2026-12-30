import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {bundleHash} from '../vfinal-fast-home/staging.mjs';
import {compose,stagingVersion,baseline,imageSha} from './compose.mjs';
function load(dir,root=dir){
  return Object.fromEntries(readdirSync(dir,{withFileTypes:true}).flatMap(item=>{
    const path=join(dir,item.name);
    return item.isDirectory()?Object.entries(load(path,root)):[[path.slice(root.length+1),readFileSync(path)]];
  }));
}
test('preserves Curated and all other staging modules on the pinned V Final baseline',()=>{
  assert.ok(process.env.VFINAL_STAGING_SOURCE,'VFINAL_STAGING_SOURCE is required');
  const original=load(resolve(process.env.VFINAL_STAGING_SOURCE));
  assert.equal(Object.keys(original).length,158);
  assert.equal(bundleHash(original),baseline);
  const next=compose(stagingVersion,original);
  assert.equal(Object.keys(next).length,158);
  for(const key of Object.keys(original)) if(key!=='hardlock-home.mjs')assert.deepEqual(next[key],original[key],key);
  const old=original['hardlock-home.mjs'].toString(), shell=next['hardlock-home.mjs'].toString();
  assert.match(shell,/_curated-new-year-2027\.png/);
  assert.match(shell,/_quiet-blue\.css/);
  assert.match(shell,/_sigil-new-year-2027\.png/);
  assert.match(shell,/_sigil-new-year\.css/);
  const css=readFileSync(new URL('./sigil-new-year.css',import.meta.url),'utf8');
  assert.match(css,/\.next-private-hero img/);
  assert.match(css,/content: url\("\.\/_sigil-new-year-2027\.png"\)/);
  assert.match(shell,/d713c0ad/);
  assert.equal(imageSha,'ed0e65216d1a175bf42b0c22d9fd40466176f6221ed19a658db7a62def9ba317');
  assert(old.includes('_quiet-blue.css'));
  assert.throws(()=>compose('wrong-version',original));
  assert.throws(()=>compose(stagingVersion,{...original,'hardlock-home.mjs':Buffer.from('changed')}));
});
