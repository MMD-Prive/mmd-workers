import { exerciseRenewal, renewalFixture, setup, statusSource } from './care-back-phase2-premium-rehearsal.mjs';
import { handleMemberPaymentsBff } from '../member-pages-worker/src/member-payments-bff.js';
import { finalCallStatus } from '../shared/renewal-final-call.mjs';

import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createPremium90Authority } from '../payments-worker/care-back-premium90-authority.mjs';
import { reconcileCanonicalPremium90 } from './care-back-phase2-premium-reconcile.mjs';
import { resolveMemberEntitlements } from '../auth-worker/src/member-entitlement-resolver.js';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { previewCanonicalPremium90 as preview } from './care-back-phase2-premium-evidence.mjs';
const row = (id, fields) => ({ id, fields });
const asOf = '2027-01-01T04:10:00Z';
const memberId = 'member_1';
function fixture(paidAt='2026-10-29T10:00:00+07:00', confirmed='2026-10-29T12:00:00+07:00') {
  return { complete:true,
    members:[row('recM1',{ member_id:memberId, line_id:'U_test', 'Membership Tier':'Premium' })],
    payments:[row('recP1',{payment_ref:'pay_1',session_id:'renew_1',payment_stage:'membership',package_code:'premium','Payment Status':'Paid','Verification Status':'Verified','Payment Date':paidAt})],
    renewals:[row('recR1',{renewal_session_id:'renew_1',line_user_id:'U_test',liff_intent:'renew',requested_package:'premium',renewal_flow_status:'materialized','Member Entitlement':['recE1'],verified_at:'2026-12-01T00:00:00Z'})],
    proofs:[row('recS1',{ payment_ref:'pay_1',status:'verified',verified_at:'2026-12-01', member:['recM1'],'MMD — LIFF Renewal Sessions':['recR1'] })],
    entitlements:[row('recE1',{entitlement_id:'paid_term_1',payment_ref:'pay_1',member_id:memberId,member:['recM1'],package_code:'premium',access_status:'active',start_at:'2026-10-28T20:00:00+07:00',expire_at:'2029-06-30T20:00:00+07:00'})],
    audits:[row('recA1',{Action:'payment_review_decision',Target:'payment_proof',Result:'success',Reason:'approve','Event ID':'mmdpr_1','Source Ref':'payment-review:fixture','Created At (ISO)':confirmed,
      'Before JSON':JSON.stringify({proof_record_id:'recS1',payment_ref:'pay_1',payment_stage:'membership',renewal_session_id:'renew_1'}),
      'After JSON':JSON.stringify({authority:'payments-worker',session_id:'renew_1',payment_ref:'pay_1',payment_stage:'membership',money_truth_changed:true})})] };
}
const run = (s, grantState='absent') => preview(s, {memberId,asOf,grantState});
test('binds distinct historical or fresh verified renewals to the same bonus key and exact 90-day expiry', () => {
  const old=run(fixture());
  const fresh=run(fixture('2026-11-28T10:00:00+07:00','2026-11-28T12:00:00+07:00'));
  assert.equal(old.status,'preview');
  assert.deepEqual(fresh,old);
  assert.equal(old.after,'2029-09-28T13:00:00.000Z');
});
test('original on-time audit wins over late mutable session/proof timestamps or a later retry', () => {
  const s=fixture('2026-12-31T16:59:00.000Z','2026-12-31T16:59:59.999Z');
  const retry=structuredClone(s.audits[0]); retry.id='recA2'; retry.fields['Created At (ISO)']='2026-12-31T17:02:00Z';
  s.audits.push(retry);
  assert.equal(run(s).status,'preview');
  s.audits.shift();
  assert.equal(run(s).status,'review');
});
test('cutoff, date-only values, premature evidence and unverifiable kind fail closed', () => {
  for(const [paid,confirmed] of [
    ['2026-12-31T16:59:00.000Z','2026-12-31T17:00:00Z'],
    ['2026-12-31T16:59:00.000Z','2026-12-31'],
    ['2026-12-31','2026-12-31T16:59:59Z'],
    ['2026-12-31T16:59:00.000Z','2026-12-31T16:58:59Z'],
    ['2026-09-30T16:59:00.000Z','2026-09-30T17:01:00Z']
  ]) assert.equal(run(fixture(paid,confirmed)).status,'review');
  const s=fixture(); s.renewals[0].fields.liff_intent='signup'; assert.equal(run(s).status,'skip');
  const t=fixture(); t.payments[0].fields.package_code='standard'; assert.equal(run(t).status,'skip');
});
test('ambiguous payment/member/expiry and incorrect audit or proof link do not produce a plan', () => {
  const mutators=[
    s=>s.payments.push({...s.payments[0],id:'recP2'}),
    s=>s.members.push(row('recM2',{member_id:'member_2',line_id:'U_test'})),
    s=>s.proofs[0].fields.member=['recM2'],
    s=>s.audits[0].fields['Before JSON']=JSON.stringify({payment_ref:'pay_2'}),
    s=>s.entitlements.push(row('recE2',{...s.entitlements[0].fields,entitlement_id:'other_term'})),
    s=>s.complete=false
  ];
  for(const mutate of mutators) { const s=fixture();mutate(s);assert.equal(run(s).status,'review'); }
});
test('a missing or pending durable grant state is review, and proven applied is not planned again', () => {
  for(const state of ['unknown','pending']) assert.equal(run(fixture(),state).status,'review');
  assert.equal(run(fixture(),'applied').reason,'already_applied');
  const s=fixture(); s.members[0].fields['Membership Status']='blocked'; assert.equal(run(s).reason,'membership_not_adjustable');
});
test('CLI emits only aggregate review and never a candidate or identifier', async () => {
  const dir=await mkdtemp(join(tmpdir(),'careback-readonly-'));
  try {
    const p=join(dir,'fixture.json');
    await writeFile(p,JSON.stringify(fixture()),{mode:0o600});
    const script=fileURLToPath(new URL('./care-back-phase2-premium-evidence.mjs',import.meta.url));
    const output=execFileSync(process.execPath,[script,p,asOf],{encoding:'utf8'});
    assert.deepEqual(JSON.parse(output),{ mode:'offline_read_only_unknown_grant_state', counts:{ grant_state_not_proven:1 } });
    assert.doesNotMatch(output,/recM1|pay_1|U_test|member_1/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('real date-only schema requires matching proof day and precise on-time audit', () => {
  const s=fixture('2026-12-31','2026-12-31T16:59:59.999Z');
  s.proofs[0].fields.paid_at='2026-12-31';
  s.payments[0].fields['Payment Status']={ name:'Paid' };
  s.audits[0].fields.Result={ name:'success' };
  assert.equal(run(s).status,'preview');
  s.audits[0].fields['Created At (ISO)']='2026-12-31T17:00:00Z';
  assert.equal(run(s).status,'review');
  s.audits[0].fields['Created At (ISO)']='2026-12-31T16:59:59.999Z';
  s.proofs[0].fields.paid_at='2026-12-02';
  assert.equal(run(s).status,'review');
});

test('advance renewal targets the proven paid terminal term before, at and after handoff', () => {
  const s=fixture();
  const old=s.entitlements[0].fields;
  const join='2027-06-30T20:00:00+07:00';
  old.expire_at=join;
  old.payment_ref='prior_paid';
  s.renewals[0].fields['Member Entitlement']=['recE2'];
  s.entitlements.push(row('recE2',{...old,entitlement_id:'advance_term_2',start_at:join,expire_at:'2029-06-30T20:00:00+07:00',payment_ref:'pay_1'}));
  for (const now of [asOf,join,'2027-06-30T20:00:01+07:00']) {
    const p=preview(s,{memberId,asOf:now,grantState:'absent'});
    assert.equal(p.entitlementId,'advance_term_2');
    assert.equal(p.after,'2029-09-28T13:00:00.000Z');
  }
  const broken=structuredClone(s);
  broken.renewals[0].fields['Member Entitlement']=['recE1'];
  assert.equal(run(broken).reason,'qualifying_earned_term_not_proven');
  broken.renewals[0].fields['Member Entitlement']=['recE2'];
  broken.entitlements[1].fields.start_at='2027-06-30T20:00:01+07:00';
  assert.equal(run(broken).reason,'paid_term_chain_not_contiguous');
});

test('a qualifying December successor changes the target but does not earn a second grant', () => {
  const s=fixture();
  const join='2029-06-30T20:00:00+07:00';
  const later=fixture('2026-12-05T10:00:00+07:00','2026-12-05T12:00:00+07:00');
  const spec=[
    ['payments','recP1','recP2'],['renewals','recR1','recR2'],
    ['proofs','recS1','recS2'],['audits','recA1','recA2']
  ];
  for(const [table,from,to] of spec){
    const json=JSON.stringify(later[table][0]).replaceAll(from,to)
      .replaceAll('renew_1','renew_2').replaceAll('pay_1','pay_2')
      .replaceAll('recR1','recR2').replaceAll('recS1','recS2');
    s[table].push(JSON.parse(json));
  }
  s.renewals[1].fields['Member Entitlement']=['recE2'];
  s.entitlements.push(row('recE2',{...s.entitlements[0].fields,entitlement_id:'dec_term_2',
    start_at:join,expire_at:'2031-06-30T20:00:00+07:00',payment_ref:'pay_2'}));
  const options={memberId,asOf:'2026-12-06T00:00:00Z',grantState:'absent'};
  const p=preview(s,options);
  assert.equal(p.entitlementId,'dec_term_2');
  assert.equal(p.qualifiedPayments,2);
  assert.equal(p.after,'2031-09-28T13:00:00.000Z');
  for (const laterAsOf of ['2029-07-01T00:00:00Z','2029-07-20T00:00:00Z']) {
    assert.equal(preview(s,{...options,asOf:laterAsOf}).entitlementId,'dec_term_2');
  }
  assert.equal(preview(s,{...options,grantState:'applied'}).reason,'already_applied');
  const unsupported=structuredClone(s);unsupported.audits.pop();
  assert.equal(preview(unsupported,options).reason,'paid_successor_not_proven');
  const decemberOnly=structuredClone(s);
  for(const [table] of spec) decemberOnly[table].shift();
  assert.equal(preview(decemberOnly,options).status,'preview');
});

test('verified payment with missing, dangling, unrelated or duplicate earned term stays in review', () => {
  const prior = fixture();
  prior.entitlements[0].fields.payment_ref = 'prior_paid';
  prior.renewals[0].fields.renewal_flow_status = 'pending';
  delete prior.renewals[0].fields['Member Entitlement'];
  assert.equal(run(prior).reason,'qualifying_earned_term_not_proven');
  prior.renewals[0].fields['Member Entitlement'] = ['recMissing'];
  assert.equal(run(prior).reason,'qualifying_earned_term_not_proven');
  prior.renewals[0].fields['Member Entitlement'] = ['recE1'];
  assert.equal(run(prior).reason,'qualifying_earned_term_not_proven');
  const earned=fixture();
  assert.equal(run(earned).entitlementId,'paid_term_1');
  earned.entitlements.push(row('recOtherMember',{...earned.entitlements[0].fields,
    entitlement_id:'unrelated_term',member_id:'unrelated',member:['recM2']}));
  assert.equal(run(earned).reason,'qualifying_earned_term_not_proven');
});

test('an explicit proof Payment link cannot name an unrelated or mixed row', () => {
  const s=fixture();
  s.payments.push(row('recOther',{ 'Payment Reference':'pay_other' }));
  const f=s.proofs[0].fields;
  for(const good of [undefined,[],['recP1'],[{id:'recP1'}]]) {
    f.payment=good;
    assert.equal(run(s).status,'preview');
  }
  for(const bad of [['recOther'],['recP1','recOther'],['recP1','recP1'],[{id:'recOther'}],'recP1']) {
    f.payment=bad;
    assert.equal(run(s).reason,'verified_proof_payment_link_conflict');
  }
});
test('known canonical Payment, proof and renewal amounts must agree in satang', () => {
  const s=fixture();
  const [p,f,r]=[s.payments[0].fields,s.proofs[0].fields,s.renewals[0].fields];
  p.Amount=2500; f.amount_thb='2500.00'; r.renewal_amount_thb=2500;
  assert.equal(run(s).status,'preview');
  f.amount_thb=2499;
  assert.equal(run(s).reason,'verified_renewal_amount_conflict');
  f.amount_thb=2500; r.renewal_amount_thb=2499;
  assert.equal(run(s).reason,'verified_renewal_amount_conflict');
  delete p.Amount;
  assert.equal(run(s).reason,'verified_renewal_amount_conflict');
  delete r.renewal_amount_thb;
  assert.equal(run(s).status,'preview');
  for (const invalid of [false,0,-1,'2,500','2500.005',2500.005]) {
    f.amount_thb=invalid;
    assert.equal(run(s).reason,'verified_renewal_amount_conflict');
  }
});


test('a Premium renewal confirmed during the extension is still eligible once', () => {
  const s = fixture('2026-12-01T10:00:00+07:00', '2026-12-02T12:00:00+07:00');
  assert.equal(run(s).status, 'preview');
  assert.equal(run(s, 'applied').reason, 'already_applied');
});

test('December Premium signup uses the same single account key as a renewal', () => {
  const a=fixture('2026-12-05T10:00:00+07:00','2026-12-05T12:00:00+07:00');
  const renewal=run(a);
  a.renewals[0].fields.liff_intent='signup';
  const signup=run(a);
  assert.equal(signup.status,'preview');
  assert.equal(signup.grantKey,renewal.grantKey);
  assert.equal(signup.after,renewal.after);
  assert.equal(run(a,'applied').reason,'already_applied');
});
test('signup with no session projection requires the exact audited paid-term materialization', () => {
  const s=fixture('2026-12-05T10:00:00+07:00','2026-12-05T12:00:00+07:00');
  const f=s.entitlements[0].fields, a=s.audits[0].fields;
  s.renewals[0].fields.liff_intent='signup';
  delete s.renewals[0].fields['Member Entitlement'];
  f.line_user_id='U_test';
  f.source_ref='payment:pay_1';
  const after=JSON.parse(a['After JSON']);
  after.membership_write_through={status:'materialized',action:'signup',package_code:'premium',capability:'private_premium',
    start_at:f.start_at,expire_at:f.expire_at};
  a['After JSON']=JSON.stringify(after);
  assert.equal(run(s).status,'preview');
  for (const mutate of [
    t=>t.entitlements[0].fields.source_ref='payment:different',
    t=>t.entitlements[0].fields.expire_at='2029-06-30T21:00:00+07:00',
    t=>t.renewals[0].fields['Member Entitlement']=['recWrong'],
    t=>{const j=JSON.parse(t.audits[0].fields['After JSON']);j.membership_write_through.action='renewal';t.audits[0].fields['After JSON']=JSON.stringify(j);}
  ]) {
    const x=structuredClone(s);mutate(x);assert.equal(run(x).reason,'qualifying_earned_term_not_proven');
  }
});
test('a reversal marker is held for review rather than granting against stale verified proof', () => {
  const s=fixture('2026-12-05T10:00:00+07:00','2026-12-05T12:00:00+07:00');
  s.proofs.push(row('rec_reversal',{payment_ref:'pay_1',status:'refunded'}));
  assert.equal(run(s).reason,'premium_payment_reversal_in_review');
});

test('verified signup and renewal evidence flows through the bonus authority to the existing status resolver', t => {
  for (const action of ['signup', 'renew']) {
    const snapshot = fixture('2026-11-27T10:00:00+07:00', '2026-12-31T23:59:59+07:00');
    snapshot.renewals[0].fields.liff_intent = action;
    const plan = run(snapshot);
    assert.equal(plan.status, 'preview', action);
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const authority = createPremium90Authority({
      sql: { exec(query, ...params) {
        const statement = db.prepare(query);
        const rows = statement.columns().length ? statement.all(...params) : [];
        if (!statement.columns().length) statement.run(...params);
        return { toArray: () => rows };
      }},
      transactionSync(operation) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = operation();
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    });
    const initialized = authority.initializeReconciledPremium({
      member: memberId, entitlementId: plan.entitlementId,
      sourceFingerprint: plan.expectedRevision, expiry: plan.before,
      grantHistory: { state: 'absent' },
    });
    assert.equal(initialized.status, 'initialized');
    const input = { memberId, asOf, expectedRevision: initialized.effectiveRevision, grantState: 'absent' };
    assert.equal(reconcileCanonicalPremium90(authority, snapshot, { ...input, grantState: 'unknown' }).status, 'review');
    assert.equal(reconcileCanonicalPremium90(authority, snapshot, { ...input, expectedRevision: 2 }).reason, 'stale_premium_term');
    const grant = reconcileCanonicalPremium90(authority, snapshot, input);
    assert.equal(grant.status, 'applied');
    assert.equal(reconcileCanonicalPremium90(authority, snapshot, input).status, 'already_applied');
    const effective = snapshot.entitlements.map(record => record.fields.entitlement_id === grant.effectiveEntitlementId
      ? { ...record, fields: { ...record.fields, expire_at: grant.effectiveExpiry } }
      : record);
    const status = resolveMemberEntitlements(effective, { now: Date.parse(asOf) });
    assert.equal(status.entitlements.find(term => term.entitlement_id === plan.entitlementId)?.expire_at,
      '2029-09-28T13:00:00.000Z');

    const successor = {
      member: memberId, expectedRevision: grant.effectiveRevision,
      entitlementId: 'paid_successor', sourceFingerprint: 'c'.repeat(64),
      start: grant.effectiveExpiry, expiry: '2031-09-28T13:00:00.000Z',
    };
    assert.equal(authority.advancePaidTerm({ ...successor, start: plan.before }).reason, 'stale_premium_term');
    const renewed = authority.advancePaidTerm(successor);
    assert.equal(renewed.status, 'advanced');
    effective.push(row('recSuccessor', {
      ...effective[0].fields, entitlement_id: successor.entitlementId, payment_ref: 'pay_successor',
      start_at: successor.start, expire_at: renewed.effectiveExpiry,
    }));
    const afterRenewal = resolveMemberEntitlements(effective, { now: Date.parse(successor.start) + 1000 });
    assert.equal(afterRenewal.entitlements.find(term => term.entitlement_id === successor.entitlementId)?.expire_at,
      '2031-09-28T13:00:00.000Z');
    const replayAfterRenewal = reconcileCanonicalPremium90(authority, snapshot, input);
    assert.equal(replayAfterRenewal.status, 'already_applied');
    assert.equal(replayAfterRenewal.effectiveExpiry, renewed.effectiveExpiry);
  }
});

function storage(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return {
    sql: { exec(query, ...params) {
      const stmt = db.prepare(query);
      if (!stmt.columns().length) { stmt.run(...params); return { toArray:()=>[] }; }
      const rows = stmt.all(...params);
      return { toArray:()=>rows };
    }},
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = fn(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
}

test('approval, durable grant, membership-stage session, status and post-expiry access',async t=>{
  const result = await exerciseRenewal(storage(t));
  assert.equal(result.paymentStatus,'confirmed');
  assert.equal(result.replay,'already_applied');
  assert.equal(result.afterBonus,'2029-09-28T13:00:00.000Z');
});
test('unreconciled history, signup, Standard, reversal, duplicate and mismatched terms never grant',async t=>{
  const data = await renewalFixture();
  const unknown = setup(storage(t),data,false);
  assert.equal((await unknown.dispatch()).care_back_premium90,'review');
  const { dispatch,authority } = setup(storage(t),data);
  for(const mutate of [
    s=>s.complete=false,
    s=>s.renewals[0].fields.liff_intent='signup',
    s=>s.renewals[0].fields.requested_package='standard',
    s=>s.members[0].fields['Membership Status']='blocked',
    s=>s.members[0].fields['Membership Tier']='VIP',
    s=>s.proofs.push({id:'other',fields:{payment_ref:data.paymentRef,status:'reversed'}}),
    s=>s.proofs[0].fields.payment=['wrong'],
    s=>s.payments[0].fields.Member=['wrong'],
    s=>s.payments[0].fields['Verification Status']='unverified',
    s=>s.payments[0].fields.Amount=2000,
    s=>s.entitlements[1].fields.expire_at='2029-06-29T13:00:00Z',
    s=>s.entitlements[1].fields.membership_term='2_years',
    s=>s.audits[0].fields['Event ID']='mmdpr_other',
    s=>s.audits[0].fields['Created At (ISO)']='2026-12-31T17:00:00Z',
    s=>s.audits[0].fields['After JSON']='{}',
    s=>s.audits.push(s.audits[0]),
  ]) {
    const copy=structuredClone(data.snapshot);
    mutate(data.snapshot);
    assert.equal((await dispatch()).care_back_premium90,'review',String(mutate));
    Object.assign(data.snapshot,copy);
    assert.equal(authority.read(memberId).status,'absent');
  }
  for(const patch of [{ duplicate:true },{ manual_membership_review_required:true },{ payment_ref:'wrong' }])
    assert.equal((await dispatch(patch)).care_back_premium90,'review');
  assert.equal(authority.read(memberId).status,'absent');
});
test('private evidence and member BFF require identical receipt, session and effective term',async t=>{
  const data=await renewalFixture();
  const {dispatch,authority}=setup(storage(t),data);
  const replies = await Promise.all([dispatch(),dispatch()]);
  assert.deepEqual(replies.map(x=>x.care_back_premium90).sort(),['already_applied','applied']);
  const read=async amend=>{
    const service=statusSource(authority,data,amend);
    const response=await handleMemberPaymentsBff(new Request('https://mmdbkk.com/v1/member/payments/care-back-renewal'),
      {MY_STATUS_CARE_BACK_EVIDENCE:service},undefined,async()=>data.session);
    assert.match(response.headers.get('cache-control'),/no-store/);
    return response.json();
  };
  const membershipExpiresAt='2029-09-28T13:00:00.000Z';
  assert.deepEqual(await read(),{ ok:true,paymentStatus:'confirmed',premium90:'applied',membershipExpiresAt });
  const response=await statusSource(authority,data).fetch(new Request('https://internal/v1/member/evidence?memberId='+memberId));
  const evidence=await response.json();
  assert.equal(finalCallStatus(evidence,memberId,Date.parse('2026-12-13T08:00:00Z'),data.paymentRef).membershipExpiresAt,membershipExpiresAt);
  for(const key of ['before','after','campaign','entitlementId','paymentRef','revision','memberId'])
    assert.deepEqual(await read(g=>g.receipt[key]='wrong'),{ok:true,paymentStatus:'confirmed',premium90:'review'});
  assert.deepEqual(await read(g=>delete g.receipt),{ok:true,paymentStatus:'confirmed',premium90:'review'});
  assert.equal(authority.read(memberId).revision,2);
});
