import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createPremium90Authority, PREMIUM90_CAMPAIGN } from '../payments-worker/care-back-premium90-authority.mjs';
import { resolveMemberEntitlements, GRACE_DAYS } from '../auth-worker/src/member-entitlement-resolver.js';
import { previewPremium90 } from './care-back-phase2-premium-preview.mjs';

const member = 'member_fixture';
const fingerprint = 'b'.repeat(64);
const before = '2029-06-30T13:00:00.000Z';
const extended = '2029-09-28T13:00:00.000Z';
const fresh = createPlan('renewal', 'first');
const renewal = createPlan('renewal');
function createPlan(action, suffix = action) {
  return previewPremium90({
    memberId: member, memberState: 'premium', grantState: 'absent',
    entitlement: { id: 'term_initial', memberId: member, tier: 'premium', uniqueCurrentTerm: true, expireAt: before, revision: fingerprint },
    evidence: [{ memberId: member, paymentRef: 'payment_' + suffix, action, tier: 'premium', disposition: 'confirmed',
      authoritative: true, provenPaidLowerBoundAt: '2026-12-05T10:00:00+07:00',
      earliestProvenConfirmedAt: '2026-12-05T11:00:00+07:00' }],
  });
}

function harness(t, { path = ':memory:', eligible = 'premium', reconciled = 1, initialize = true } = {}) {
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec('PRAGMA busy_timeout=5000');
  const storage = {
    sql: { exec(query, ...params) {
      const q = db.prepare(query);
      if (/^\s*CREATE/i.test(query)) { q.run(...params); return { toArray: () => [] }; }
      if (/^\s*INSERT/i.test(query)) { q.run(...params); return { toArray: () => [] }; }
      return { toArray: () => q.all(...params) };
    }},
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = fn(); db.exec('COMMIT'); return result; }
      catch (err) { db.exec('ROLLBACK'); throw err; }
    },
  };
  const authority = createPremium90Authority(storage);
  if (initialize) db.prepare('INSERT INTO premium90_terms VALUES (?,?,?,?,?,?,?)')
    .run(member, 'term_initial', fingerprint, before, 1, eligible, reconciled);
  return {
    db, authority,
    expiry: () => db.prepare('SELECT expiry FROM premium90_terms WHERE member=?').get(member).expiry,
    count: () => db.prepare('SELECT COUNT(*) AS n FROM premium90_grants WHERE member=?').get(member).n,
  };
}
const apply = (authority, plan = fresh, expectedRevision = 1) =>
  authority.apply({ member, plan, expectedRevision });

test('two verified renewals resolve one bonus key and cannot add 180 days', t => {
  const { authority, expiry, count } = harness(t);
  assert.equal(fresh.grantKey, renewal.grantKey);
  assert.equal(apply(authority).status, 'applied');
  assert.equal(apply(authority, renewal).status, 'already_applied');
  assert.equal(expiry(), extended);
  assert.equal(count(), 1);
});

test('signup, Standard and untyped legacy plans never change the paid expiry', t => {
  const { authority, expiry, count } = harness(t);
  assert.equal(createPlan('signup').status, 'skip');
  for (const plan of [createPlan('signup'), {...fresh,action:'signup'}, {...fresh,tier:'standard'},
    {...fresh,action:undefined,tier:undefined}]) {
    assert.equal(apply(authority,plan).reason, 'verified_plan_required');
  }
  assert.equal(expiry(),before);
  assert.equal(count(),0);
});

test('SQLite abort after grant insertion rolls back the grant and expiry together', t => {
  const {db, authority, expiry, count} = harness(t);
  db.exec("CREATE TRIGGER fail_term BEFORE UPDATE ON premium90_terms BEGIN SELECT RAISE(ABORT, 'simulated term failure'); END");
  assert.throws(() => apply(authority), /simulated term failure/);
  assert.equal(count(), 0);
  assert.equal(expiry(), before);
  db.exec('DROP TRIGGER fail_term');
  assert.equal(apply(authority).status, 'applied');
  assert.equal(expiry(), extended);
});

test('unknown grant coverage refuses write even with valid evidence; blocked or Standard stand unchanged', t => {
  for (const [eligible,reconciled,reason] of [['premium',0,'grant_history_not_reconciled'],
    ['blocked',1,'premium_term_not_adjustable'],['standard',1,'premium_term_not_adjustable']]) {
    const { authority, expiry, count } = harness(t,{eligible,reconciled});
    assert.equal(apply(authority).reason,reason);
    assert.equal(expiry(),before);
    assert.equal(count(),0);
  }
});

test('wrong account, revision and fingerprint or fabricated extra days cannot update the term', t => {
  const { authority, expiry, count } = harness(t);
  assert.equal(apply(authority,{...fresh, grantKey: PREMIUM90_CAMPAIGN+':other'}).reason,'verified_plan_required');
  assert.equal(apply(authority,fresh,2).reason,'stale_premium_term');
  assert.equal(apply(authority,{...fresh,expectedRevision:'a'.repeat(64)}).reason,'stale_premium_term');
  assert.equal(apply(authority,{...fresh,after:'2030-01-01T00:00:00.000Z'}).reason,'invalid_exact_expiry_delta');
  assert.equal(expiry(),before);
  assert.equal(count(),0);
});

test('a fresh renewal uses the effective expiry instead of discarding a granted bonus', t => {
  const { authority, expiry, count } = harness(t);
  const later = {member,expectedRevision:1,entitlementId:'term_next',sourceFingerprint:'c'.repeat(64),
    start:before,expiry:'2030-09-28T13:00:00.000Z'};
  apply(authority);
  assert.equal(authority.advancePaidTerm(later).reason,'stale_premium_term');
  assert.equal(authority.advancePaidTerm({...later,expectedRevision:2}).reason,'stale_premium_term');
  assert.equal(authority.advancePaidTerm({...later,expectedRevision:2,start:extended}).status,'advanced');
  const replay=apply(authority);
  assert.equal(replay.status,'already_applied');
  assert.equal(replay.after,extended);
  assert.equal(replay.effectiveExpiry,later.expiry);
  assert.equal(expiry(),later.expiry);
  assert.equal(count(),1);
});

test('when a renewal wins the race, an old preview cannot overwrite the new expiry', t => {
  const { authority, expiry, count } = harness(t);
  const later={member,expectedRevision:1,entitlementId:'term_next',sourceFingerprint:'c'.repeat(64),
    start:before,expiry:'2030-06-30T13:00:00.000Z'};
  assert.equal(authority.advancePaidTerm(later).status,'advanced');
  assert.equal(apply(authority).reason,'stale_premium_term');
  assert.equal(expiry(),later.expiry);
  assert.equal(count(),0);
});

test('two separate SQLite connections racing and a response lost before restart keep one bonus', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'premium90-sqlite'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const path = join(dir,'qa.sqlite');
  const {expiry,count} = harness(t,{path});
  const core = new URL('../payments-worker/care-back-premium90-authority.mjs',import.meta.url).href;
  const program = `
    import { DatabaseSync } from 'node:sqlite';
    import { parentPort, workerData } from 'node:worker_threads';
    import { createPremium90Authority } from ${JSON.stringify(core)};
    const db = new DatabaseSync(workerData.path);
    db.exec('PRAGMA busy_timeout=5000');
    const store={sql:{exec(q,...v){
      const s=db.prepare(q);
      if(/^\\s*(CREATE|INSERT)/i.test(q)){s.run(...v);return {toArray:()=>[]};}
      return {toArray:()=>s.all(...v)};
    }},transactionSync(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
    const result=createPremium90Authority(store).apply(workerData.input);
    db.close();
    parentPort.postMessage(result.status);
  `;
  const run = plan => new Promise((resolve,reject) => {
    const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(program)), {
      workerData: {path,input:{member,expectedRevision:1,plan}},
    });
    w.on('message',resolve); w.on('error',reject);
    w.on('exit',code=>{ if (code!==0) reject(new Error('worker '+code)); });
  });
  assert.deepEqual((await Promise.all([run(fresh),run(renewal)])).sort(),['already_applied','applied']);
  assert.equal(await run(fresh),'already_applied');
  assert.equal(expiry(),extended);
  assert.equal(count(),1);
});

test('real MY MMD entitlement resolver preserves access at old cutoff and expires from the new date', t => {
  const { authority } = harness(t);
  const receipt = apply(authority);
  const resolve = (expire_at, now) => resolveMemberEntitlements([{fields:{
    entitlement_id:'term_initial', package_code:'premium', access_status:'active',
    start_at:'2027-06-30T13:00:00.000Z', expire_at
  }}],{ now });
  const oldEdge = Date.parse(before) + 1000;
  assert.equal(resolve(before,oldEdge).entitlements[0].lifecycle,'grace');
  const after = resolve(receipt.effectiveExpiry,oldEdge);
  assert.equal(after.entitlements[0].expire_at,extended);
  assert.equal(after.access.new_drive_grants_allowed,true);
  assert.equal(after.access.new_telegram_grants_allowed,true);
  const graceEnd = Date.parse(extended) + GRACE_DAYS * 86_400_000;
  assert.equal(resolve(extended,graceEnd).entitlements[0].lifecycle,'grace');
  assert.equal(resolve(extended,graceEnd).access.new_drive_grants_allowed,false);
  assert.equal(resolve(extended,graceEnd+1000).entitlements[0].lifecycle,'expired');
});

test('one-time cutover retains a prior earned receipt and rejects reset or unknown history', t => {
  const {authority,expiry,count}=harness(t,{initialize:false});
  const init={member,entitlementId:'term_initial',sourceFingerprint:fingerprint,expiry:extended};
  assert.equal(authority.initializeReconciledPremium({...init,grantHistory:{state:'unknown'}}).reason,'reconciled_baseline_required');
  assert.equal(authority.initializeReconciledPremium({...init,grantHistory:{state:'applied',before,after:extended}}).reason,'prior_bonus_receipt_not_proven');
  assert.equal(count(),0);
  const prior={state:'applied',grantKey:fresh.grantKey,entitlementId:'term_initial',before,after:extended};
  assert.equal(authority.initializeReconciledPremium({...init,grantHistory:prior}).status,'initialized');
  assert.equal(apply(authority).status,'already_applied');
  assert.equal(authority.initializeReconciledPremium({...init,expiry:before,grantHistory:{state:'absent'}}).reason,'authority_already_initialized');
  assert.equal(expiry(),extended);
  assert.equal(count(),1);
});
