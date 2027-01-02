import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,relative} from 'node:path';
import {composePremiumLines,baselineVersion} from './compose.mjs';

const css=readFileSync(new URL('./premium-lines.css',import.meta.url),'utf8');
function modulesAt(root){function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)])}return Object.fromEntries(walk(root).map(p=>[relative(root,p),readFileSync(p,'utf8')]))}
test('rejects an incorrect version or incomplete export',()=>{
  assert.throws(()=>composePremiumLines('wrong',{},css),/baseline mismatch/);
  assert.throws(()=>composePremiumLines(baselineVersion,{},css),/baseline mismatch/);
});
test('verified bundle changes only the QA skin module and rejects drift',{skip:!process.env.QA_BASELINE_DIR},()=>{
  const files=modulesAt(process.env.QA_BASELINE_DIR),result=composePremiumLines(baselineVersion,files,css);
  assert.equal(Object.keys(result).length,167);
  assert.deepEqual(Object.keys(files).filter(k=>files[k]!==result[k]),['hardlock-home.mjs']);
  assert.match(result['hardlock-home.mjs'],/_premium-lines\.css/);
  assert.throws(()=>composePremiumLines(baselineVersion,{...files,'entry3250.mjs':files['entry3250.mjs']+'\n'},css),/bundle mismatch/);
  assert.throws(()=>composePremiumLines(baselineVersion,files,css+'\n'),/style mismatch/);
});
