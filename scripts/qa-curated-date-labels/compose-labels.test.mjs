import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {composeLabels} from './compose-labels.mjs';

const base=process.env.QA_LABEL_BASELINE;
const names=['liff-home-return-shell.mjs','home-grants.mjs'];
const modules=base && Object.fromEntries(names.map(n=>[n,fs.readFileSync(new URL(n, 'file://'+base.replace(/\/$/,'')+'/'),'utf8')]));
test('rejects missing and unverified inputs',()=>{
  assert.throws(()=>composeLabels({}),/baseline mismatch/);
  assert.throws(()=>composeLabels({'liff-home-return-shell.mjs':'not a verified source'}),/baseline mismatch/);
});
test('adds the scoped labels and preserves other modules',{skip:!base},()=>{
  const result=composeLabels({...modules,'unrelated.mjs':'unchanged'});
  assert.match(result['liff-home-return-shell.mjs'],/วันที่มาจากหลักฐาน Standard QA/);
  assert.match(result['home-grants.mjs'],/MY STATUS · QA/);
  assert.equal(result['unrelated.mjs'],'unchanged');
});
test('fails closed when either source drifts',{skip:!base},()=>{
  for (const name of names) assert.throws(()=>composeLabels({...modules,[name]:modules[name]+'\n'}),/baseline mismatch/);
});
