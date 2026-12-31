import test from 'node:test';
import assert from 'node:assert/strict';
import {composeAccountEpoch} from './compose-account-epoch.mjs';

test('rejects any unreviewed staging entry',()=>{
 assert.throws(()=>composeAccountEpoch(Buffer.from('export default {}'),'export function withAccountEpoch(){}'),/differs from reviewed/);
});
