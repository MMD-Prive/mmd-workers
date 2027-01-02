import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {patchVerifiedEntry,composeRuntimePins,baselineVersion} from './compose-runtime-pins.mjs';

test('rejects missing and unverified entries',()=>{
  assert.throws(()=>patchVerifiedEntry(),/baseline mismatch/);
  assert.throws(()=>patchVerifiedEntry('not a verified entry'),/baseline mismatch/);
});
test('rejects a different deployment or incomplete bundle',()=>{
  assert.throws(()=>composeRuntimePins('different',{}),/staging baseline mismatch/);
  assert.throws(()=>composeRuntimePins(baselineVersion,{}),/staging baseline mismatch/);
});
test('verified entry changes only the two runtime pins',{skip:!process.env.QA_ENTRY_FILE},()=>{
  const before=readFileSync(process.env.QA_ENTRY_FILE,'utf8');
  const after=patchVerifiedEntry(before);
  assert.match(after,/4a9d3c85aea1721ea39b6d4529222834e9a644142db1daf8eb48923884ecb5ed/);
  assert.match(after,/a31d54ce9d6d387323886e5277b66dd8ba269543019d4ea9eef8779fc26f7a1c/);
  assert.throws(()=>patchVerifiedEntry(before+'\n'),/baseline mismatch/);
});
