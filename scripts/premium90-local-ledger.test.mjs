import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalLedger } from './premium90-local-ledger.mjs';
import { PREMIUM90_CAMPAIGN as campaign } from '../payments-worker/care-back-premium90-authority.mjs';

const sha = s=>createHash('sha256').update(s).digest('hex');
const kinds=['member','record','term','payment'];
const raw=JSON.stringify({campaign,mode:'deny_only',coverageComplete:false,holds:[
  {reason:'legacy_plus90',hashes:kinds.map(k=>sha(campaign+':'+k+':legacy'))}
]});
const plan={action:'renewal',tier:'premium',status:'preview',days:90,entitlementId:'term1',
  grantKey:campaign+':fixture',expectedRevision:'b'.repeat(64),
  before:'2029-06-30T13:00:00.000Z',after:'2029-09-28T13:00:00.000Z'};
const request={member:'fixture',expectedRevision:1,plan};
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'premium90-mock-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'mock.db');
  const open=()=>openLocalLedger(path,raw,sha(raw));
  open().close();
  return {path,open};
}
test('all four hold aliases survive reopen; other accounts remain unknown',t=>{
  const {open}=fixture(t);
  const ledger=open();
  try {
    for(const kind of kinds) assert.equal(ledger.blocked(kind,'legacy'),true);
    for(const overrides of [{member:'legacy'},{paymentRef:'legacy'},{memberRecord:'legacy'},
        {plan:{...plan,entitlementId:'legacy'}}]) {
      assert.equal(ledger.apply({...request,...overrides}).reason,'historical_grant_hold');
    }
    assert.equal(ledger.read('fixture').reason,'grant_history_not_reconciled');
    assert.equal(ledger.apply(request).status,'review');
    assert.equal(ledger.summary().terms,0);
    assert.equal(ledger.summary().grants,0);
  } finally {ledger.close()}
});
test('a committed mock grant survives restart and cannot be granted twice',t=>{
  const {path,open}=fixture(t);
  const db=new DatabaseSync(path);
  db.prepare('INSERT INTO premium90_terms VALUES(?,?,?,?,?,?,?)')
    .run(request.member,plan.entitlementId,plan.expectedRevision,plan.before,1,'premium',1);
  db.close();
  const first=open();
  try {assert.equal(first.apply(request).status,'applied')} finally {first.close()}
  const next=open();
  try {
    assert.equal(next.apply(request).status,'already_applied');
    assert.equal(next.read(request.member).expiry,plan.after);
    assert.equal(next.summary().grants,1);
    assert.equal(next.summary().integrity,'ok');
  } finally {next.close()}
});
test('reject changed pin, replacement index and lost hold without automatic reset',t=>{
  const {path}=fixture(t);
  assert.throws(()=>openLocalLedger(path,raw+' ',sha(raw)),/pin_mismatch/);
  assert.throws(()=>openLocalLedger(path,raw+' ',sha(raw+' ')),/history_changed/);
  const db=new DatabaseSync(path);
  db.exec("DELETE FROM premium90_holds WHERE kind='member'");
  db.close();
  assert.throws(()=>openLocalLedger(path,raw,sha(raw)),/history_inconsistent/);
});
