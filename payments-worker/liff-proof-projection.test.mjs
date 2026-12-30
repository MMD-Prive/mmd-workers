import test from 'node:test';
import assert from 'node:assert/strict';
import { syncLiffProofProjection, syncLiffSignupMaterialization } from './liff-proof-projection.mjs';

function harness() {
  const payment = { id: 'recPayment', fields: { 'Payment Reference': 'pay1', session_id: 'liff1', payment_stage: 'membership', 'Package Code': 'premium', Amount: 2500, 'Payment Status': 'Pending', 'Verification Status': 'pending_review' } };
  const renewal = { id: 'recRenewal', fields: { renewal_session_id: 'liff1', requested_package: 'premium', renewal_amount_thb: 2500, renewal_flow_status: 'identity_linked' } };
  const proof = { id: 'recProof', createdTime: '2026-11-22T04:00:00.000Z', fields: { proof_id: 'proof1', payment_ref: 'pay1', amount_thb: 2500, status: 'pending', payment: ['recPayment'] } };
  const writes = [];
  const h = { payment, renewal, proof, writes, ambiguous: false, failRenewal: false, truncated: false };
  h.env = { AIRTABLE_BASE_ID: 'base', AIRTABLE_API_KEY: 'fixture', AIRTABLE_TABLE_PAYMENTS: 'payments', AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS: 'renewals', AIRTABLE_TABLE_PAYMENT_PROOFS: 'proofs', AIRTABLE_HTTP: {
    async fetch(req) {
      const url = new URL(req.url), table = url.pathname.split('/')[3];
      if (req.method === 'GET') {
        assert.ok(url.searchParams.get('filterByFormula'));
        if (table === 'payments') return Response.json({ records: [payment] });
        if (table === 'renewals') return Response.json({ records: h.ambiguous ? [renewal, { ...renewal, id: 'recOther' }] : [renewal], ...(h.truncated ? { offset: 'more' } : {}) });
        throw Error('unexpected read');
      }
      assert.equal(req.method, 'PATCH');
      const { fields } = await req.json();
      if (table === 'renewals' && h.failRenewal) return Response.json({}, { status: 503 });
      writes.push({ table, fields });
      Object.assign(table === 'renewals' ? renewal.fields : proof.fields, fields);
      return Response.json({ id: table === 'renewals' ? renewal.id : proof.id, fields });
    }
  } };
  return h;
}

test('LIFF upload links evidence to the exact session; official verification alone adds verified timestamp', async () => {
  const h = harness();
  const first = await syncLiffProofProjection(h.env, h.proof);
  assert.equal(first.status, 'linked'); assert.equal(first.verified, false);
  assert.deepEqual(h.proof.fields['MMD — LIFF Renewal Sessions'], ['recRenewal']);
  assert.equal(h.renewal.fields.proof_uploaded_at, h.proof.createdTime);
  assert.equal(h.renewal.fields.verified_at, undefined);
  assert.equal(h.payment.fields['Payment Status'], 'Pending');
  // A proof marked verified cannot certify money by itself.
  h.proof.fields.status = 'verified';
  await syncLiffProofProjection(h.env, h.proof);
  assert.equal(h.renewal.fields.verified_at, undefined);
  h.payment.fields['Payment Status'] = 'Paid'; h.payment.fields['Verification Status'] = 'verified';
  assert.equal((await syncLiffProofProjection(h.env, h.proof)).verified, true);
  const verifiedAt = h.renewal.fields.verified_at;
  await syncLiffProofProjection(h.env, h.proof);
  assert.equal(h.renewal.fields.verified_at, verifiedAt);
  assert.equal(h.renewal.fields.renewal_flow_status, 'identity_linked');
  assert.ok(h.writes.every(w => ['proofs', 'renewals'].includes(w.table)));
  assert.ok(h.writes.every(w => !('Payment Proof' in w.fields) && !('renewal_flow_status' in w.fields)));
});

for (const [name, change] of [
  ['ambiguous session', h => { h.ambiguous = true; }],
  ['incomplete candidates', h => { h.truncated = true; }],
  ['wrong amount', h => { h.renewal.fields.renewal_amount_thb = 1000; }],
  ['wrong package', h => { h.renewal.fields.requested_package = 'standard'; }],
  ['cancelled session', h => { h.renewal.fields.renewal_flow_status = 'cancelled'; }],
  ['another payment', h => { h.proof.fields.payment = ['recOther']; }],
  ['another LIFF session', h => { h.proof.fields['MMD — LIFF Renewal Sessions'] = ['recOther']; }],
]) test(`projection refuses ${name} without writing`, async () => {
  const h = harness(); change(h);
  assert.equal((await syncLiffProofProjection(h.env, h.proof)).status, 'review_required');
  assert.equal(h.writes.length, 0);
});

test('partial projection failure preserves evidence and is repairable by replay', async () => {
  const h = harness(); h.failRenewal = true;
  const result = await syncLiffProofProjection(h.env, h.proof);
  assert.equal(result.status, 'review_required'); assert.equal(result.retry_on_replay, true);
  assert.deepEqual(h.proof.fields['MMD — LIFF Renewal Sessions'], ['recRenewal']);
  h.failRenewal = false;
  assert.equal((await syncLiffProofProjection(h.env, h.proof)).status, 'linked');
  assert.equal(h.renewal.fields.proof_uploaded_at, h.proof.createdTime);
});

test('ordinary service payments never mutate LIFF', async () => {
  const h = harness(); h.payment.fields.payment_stage = 'deposit';
  assert.equal((await syncLiffProofProjection(h.env, h.proof)).status, 'not_applicable');
  assert.equal(h.writes.length, 0);
});


function materializationHarness(pkg = 'premium') {
  const amount = { mmd_member: 690, elite: 4990, standard: 1199, premium: 2999 }[pkg];
  const publicLevel = ['mmd_member', 'elite'].includes(pkg);
  const line = 'U' + 'a'.repeat(32);
  const sess = publicLevel ? 'publicmem_' + pkg + '_' + 'b'.repeat(24) : 'liff1';
  const at = '2026-12-25T20:44:00.000Z';
  const payment = { id:'recPayment', fields:{ 'Payment Reference':'pay1', 'Payment Status':'Paid', 'Verification Status':'verified', 'Payment Intent Status':'Confirmed', 'Package Code':pkg, Amount:amount, payment_stage:'membership', session_id:sess, Member:['recMember'] } };
  const renewal = { id:'recRenewal', fields:{ renewal_session_id:'liff1', payment_intent_session_id:sess, liff_intent:'signup', requested_package:publicLevel?'standard':pkg, renewal_amount_thb:amount, line_user_id:line, renewal_flow_status:'renewal_pending_payment', verified_at:'2026-12-25T20:43:57.365Z', 'Payment Proof':['recProof','recPendingOther'] } };
  const proof = { id:'recProof', fields:{ payment_ref:'pay1', status:'verified', amount_thb:amount, verified_at:'2026-12-25', payment:['recPayment'], 'MMD — LIFF Renewal Sessions':['recRenewal'] } };
  const entitlement = { id:'recEntitlement', createdTime:at, fields:{ payment_ref:'pay1', member:['recMember'], member_id:'member1', line_user_id:line, capability:publicLevel?'public_member':pkg==='premium'?'private_premium':'private_standard', entitlement_level:publicLevel?'public':pkg==='premium'?'premium':'standard_basic', ...(publicLevel?{}:{package_code:pkg}), target_package_label:pkg==='mmd_member'?'MMD Member':pkg==='elite'?'Elite Membership':pkg, expire_at:'2029-06-23T16:59:59.000Z', member_status:'active', member_lifecycle_status:'active', access_status:'active' } };
  const member = { id:'recMember', fields:{ member_id:'member1', line_id:line, 'Membership Status':'Active', 'MMD — Member Entitlements':['recEntitlement'] } };
  const db = { payments:[payment], renewals:[renewal], proofs:[proof], entitlements:[entitlement], members:[member] };
  const writes = [];
  const h = { payment, renewal, proof, entitlement, member, db, writes, failPatch:false, freshOverride:null, truncate:false };
  h.env = { AIRTABLE_BASE_ID:'base', AIRTABLE_API_KEY:'fixture', AIRTABLE_TABLE_PAYMENTS:'payments', AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS:'renewals', AIRTABLE_TABLE_PAYMENT_PROOFS:'proofs', AIRTABLE_TABLE_MEMBER_ENTITLEMENTS:'entitlements', AIRTABLE_TABLE_MEMBERS:'members', AIRTABLE_HTTP:{ async fetch(req){
    const url = new URL(req.url), [, , , table, id] = url.pathname.split('/');
    const rows = db[table]; assert.ok(rows, 'unexpected table');
    if(req.method==='GET'){
      if(!id) { assert.ok(url.searchParams.get('filterByFormula')); return Response.json({records:rows,...(h.truncate?{offset:'next'}:{})}); }
      const row=rows.find(r=>r.id===id); assert.ok(row);
      if(table==='renewals' && h.freshOverride) return Response.json({...row,fields:{...row.fields,...h.freshOverride}});
      return Response.json(row);
    }
    assert.equal(req.method,'PATCH'); assert.equal(table,'renewals'); assert.equal(id,'recRenewal');
    if(h.failPatch) return Response.json({}, {status:503});
    const {fields}=await req.json(); writes.push({table,id,fields}); Object.assign(renewal.fields,fields);
    return Response.json(renewal);
  }}};
  h.input={payment_ref:'pay1',proof_record_id:'recProof',entitlement_record_id:'recEntitlement',renewal_record_id:'recRenewal'};
  return h;
}

for(const pkg of ['mmd_member','elite','standard','premium']) test(`signup materialization: ${pkg} paid evidence, dry-run, one status correction and no replay`,async()=>{
  const h=materializationHarness(pkg);
  const snapshot=structuredClone([h.payment,h.proof,h.entitlement,h.member]);
  const dry=await syncLiffSignupMaterialization(h.env,h.input);
  assert.equal(dry.status,'ready',JSON.stringify(dry)); assert.equal(h.writes.length,0);
  assert.deepEqual(dry.fields,{renewal_flow_status:'materialized','Member Entitlement':['recEntitlement'],materialized_at:h.entitlement.createdTime});
  const first=await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false});
  assert.equal(first.status,'materialized',JSON.stringify(first)); assert.equal(first.duplicate,false);
  assert.equal(h.writes.length,1); assert.deepEqual(h.writes[0].fields,dry.fields);
  const replay=await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false});
  assert.equal(replay.duplicate,true); assert.equal(h.writes.length,1);
  assert.deepEqual([h.payment,h.proof,h.entitlement,h.member],snapshot);
  assert.deepEqual(h.renewal.fields['Payment Proof'],['recProof','recPendingOther']);
  assert.equal(h.renewal.fields.verified_at,'2026-12-25T20:43:57.365Z');
});

for(const [name,change] of [
  ['pending money',h=>h.payment.fields['Payment Status']='Pending'],
  ['payment not confirmed',h=>h.payment.fields['Payment Intent Status']='Cancelled'],
  ['unverified proof',h=>h.proof.fields.status='pending'],
  ['wrong proof reference',h=>h.proof.fields.payment_ref='pay-other'],
  ['session amount differs',h=>h.renewal.fields.renewal_amount_thb=1],
  ['session package differs',h=>h.renewal.fields.requested_package='standard'],
  ['wrong LINE account',h=>h.entitlement.fields.line_user_id='U'+'c'.repeat(32)],
  ['entitlement inactive',h=>h.entitlement.fields.access_status='revoked'],
  ['wrong member',h=>h.member.fields.member_id='different'],
  ['member suspended',h=>h.member.fields['Membership Status']='Suspended'],
  ['ambiguous payment',h=>h.db.payments.push({...h.payment,id:'recOther'})],
  ['ambiguous entitlement',h=>h.db.entitlements.push({...h.entitlement,id:'recOther'})],
  ['ambiguous session',h=>h.db.renewals.push({...h.renewal,id:'recOther'})],
  ['truncated result',h=>h.truncate=true],
  ['blocked session',h=>h.renewal.fields.renewal_flow_status='cancelled'],
  ['conflicting existing entitlement',h=>h.renewal.fields['Member Entitlement']=['recOther']],
  ['session changes after read',h=>h.freshOverride={renewal_flow_status:'cancelled'}],
  ['member entitlement not linked',h=>h.member.fields['MMD — Member Entitlements']=[]],
]) test(`signup materialization holds ${name} with no write`,async()=>{
  const h=materializationHarness(); change(h);
  assert.equal((await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false})).status,'review_required');
  assert.equal(h.writes.length,0);
});
test('signup materialization leaves renewal (not signup) alone',async()=>{
  const h=materializationHarness();h.renewal.fields.liff_intent='renew';
  assert.equal((await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false})).status,'not_applicable');
  assert.equal(h.writes.length,0);
});
test('signup projection retry after partial failure never touches money',async()=>{
  const h=materializationHarness(); h.failPatch=true;
  assert.equal((await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false})).status,'review_required');
  assert.equal(h.writes.length,0);h.failPatch=false;
  assert.equal((await syncLiffSignupMaterialization(h.env,{...h.input,dry_run:false})).status,'materialized');
  assert.equal(h.writes.length,1);
});
