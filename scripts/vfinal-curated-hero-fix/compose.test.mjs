import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {compose, stagingVersion, baseline, bundleHash} from './compose.mjs';
const root = process.env.VFINAL_STAGING_SOURCE;
if (!root) throw Error('Set VFINAL_STAGING_SOURCE to the verified staging modules');
function read(dir, out={}) {
  for (const e of readdirSync(dir,{withFileTypes:true})) {
    const path=join(dir,e.name);
    if (e.isDirectory()) read(path,out);
    else if (e.isFile()) out[relative(root,path)]=readFileSync(path);
  }
  return out;
}
const modules=read(root);
test('pins all 158 staging modules and changes only the intended late Curated rule',()=>{
  assert.equal(Object.keys(modules).length,158);
  assert.equal(bundleHash(modules),baseline);
  const result=compose(stagingVersion,modules);
  for (const key of Object.keys(modules)) {
    if (key !== 'hardlock-home.mjs') assert.deepEqual(result[key],modules[key],key);
  }
  const old=modules['hardlock-home.mjs'].toString();
  const updated=result['hardlock-home.mjs'].toString();
  assert.equal(updated,old.replace('content:url("./curated-now.webp");','content:url("./_curated-new-year-2027.png");'));
  assert.match(updated,/_sigil-new-year-2027\.png/);
  assert.match(updated,/_quiet-blue\.css/);
});
test('rejects a different version or any changed module',()=>{
  assert.throws(()=>compose('other',modules));
  const altered={...modules,'hardlock-home.mjs':Buffer.concat([modules['hardlock-home.mjs'],Buffer.from(' ')] )};
  assert.throws(()=>compose(stagingVersion,altered));
});
