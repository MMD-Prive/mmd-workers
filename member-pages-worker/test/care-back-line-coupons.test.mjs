import assert from 'node:assert/strict';
import test from 'node:test';
import {createHmac} from 'node:crypto';
import {lineCoupons} from '../src/care-back-line-coupons.js';
import {CAMPAIGN, PHASE2_CONFIRMED_BEFORE_MS as cutoff} from '../../scripts/care-back-phase2-premium-preview.mjs';

const base = 'https://mmdbkk.com/api/member/app/coupons';
const memberId = 'fixture-member';
const paymentRef = 'fixture-payment';
const token = 'local-test-cookie';
const secret = 'local-test-only-'.repeat(3);
const cookie = '__Host-mmd_liff_session='+token;
const key = 'liff:session:'+createHmac('sha256',secret).update('session:'+token).digest('hex');
const pairId = 'care-back-1plus1';
const bonusId = 'care-back-premium90';
const before = '2028-01-01T21:00:00.000Z';
const after = new Date(Date.parse(before)+90*86400000).toISOString();
const session = {
  member_exists:true, member_id:memberId, line_user_id:'U'+'a'.repeat(32),
  identity_key:'b'.repeat(64), expires_at:cutoff+60000, member_profile:{tier:'premium'},
  payment_ref:paymentRef, payment_stage:'renewal', payment_package_code:'premium'
};

function history(granted=false) {
  return {memberId, onePlusOne:{signupDate:'2026-09-29',grantState:'absent'},
    premium90:{memberId, historyComplete:true, grantState:granted?'applied':'absent', memberState:'premium',
      evidence:[{memberId,paymentRef,action:'renewal',tier:'premium',disposition:'confirmed',authoritative:true,
        provenPaidLowerBoundAt:'2026-12-02T12:00:00+07:00',earliestProvenConfirmedAt:'2026-12-02T13:00:00+07:00'}],
      entitlement:{id:'fixture-term',paymentRef,memberId,tier:'premium',uniqueCurrentTerm:true,
        revision:'1',expireAt:granted?after:before},
      ...(granted ? {receipt:{campaign:CAMPAIGN,memberId,paymentRef,entitlementId:'fixture-term',revision:'1',before,after}} : {})
    }
  };
}

async function read({body=history(), row={}, query='', headers={}, method='GET', env={}, wallet}={}) {
  let reads=0;
  const response=await lineCoupons(new Request(base+query,{method,headers:{cookie,...headers}}),{
    MY_MMD_CARE_BACK_LIFF_ENABLED:'true',
    LIFF_SESSION_SECRET:secret,
    LIFF_IDENTITY_KV:{get(k){reads++;return k===key?{...session,...row}:null}},
    MY_STATUS_CARE_BACK_EVIDENCE:body && {fetch(req) {
      if (req.method!=='GET' || req.url!=='https://care-back-evidence.internal/v1/member/evidence?memberId='+memberId)
        return new Response(null,{status:403});
      return Response.json(body);
    }},
    CARE_BACK_STORE:{openOrResume(){throw Error('unexpected claim')},
      readCouponWallet:()=>wallet||{status:'wish_required'}},
    ...env
  });
  assert.ok(reads<=1);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  const payload=await response.json();
  for (const value of [memberId,session.line_user_id,paymentRef,token,secret,'fixture-term','private-code'])
    assert.equal(JSON.stringify(payload).includes(value),false);
  return {status:response.status,items:payload.data?.coupons};
}
const get = async options=>{
  const {status,items}=await read(options);
  assert.equal(status,200);
  return items;
};
const card=(items,id)=>items.find(i=>i.id===id);
const freeze=(t,ms=cutoff-1)=>t.mock.method(Date,'now',()=>ms);

test('disabled by default, signed read only, no client-selected account or invalid session',async t=>{
  freeze(t);
  for (const [opts,expected] of [
    [{env:{MY_MMD_CARE_BACK_LIFF_ENABLED:undefined}},404],
    [{env:{QA_ENABLED:'true'}},404],
    [{method:'POST'},405],[{headers:{origin:'https://example.invalid'}},403],
    [{query:'?memberId=other'},400],[{query:'?status=bad'},400],
    [{query:'?status=cb90-'+'a'.repeat(64)+'&status=x'},400],
    [{headers:{cookie:''}},401],[{headers:{cookie:cookie+'; '+cookie}},401],
    [{headers:{cookie:cookie+'x'}},401],[{row:{read_grace_only:true}},401],
    [{row:{expires_at:cutoff-1}},401],[{row:{expires_at:'bad'}},401],
    [{row:{member_exists:false}},401],[{row:{member_id:'CB_QA_member'}},401]
  ]) assert.equal((await read(opts)).status,expected);
});

test('1+1 requires proven absence and strict signup date, ordinary coupons stay separate',async t=>{
  freeze(t);
  const items=await get({wallet:{status:'ready',approved_discount_percent:5,expires_at:after,code:'private-code'}});
  assert.equal(card(items,pairId).state,'eligible');
  assert.equal(card(items,'care-back').valueLabel,'ส่วนลด 5%');
  assert.equal(card(items,bonusId).state,'eligible');
  assert.equal(card(items,bonusId).expiresAt,undefined);
  for (const change of [{grantState:'applied'},{signupDate:'2026-09-30'},{signupDate:'2026-02-30'},{grantState:'unknown'},{memberId:'other'}]) {
    const body=history();
    Object.assign(body.onePlusOne,change);
    assert.equal(card(await get({body}),pairId),undefined);
  }
});

test('missing or simulated evidence never makes an offer or proves a grant',async t=>{
  freeze(t);
  for (const body of [null,{}, {...history(true),memberId:'other'}, {...history(true),qaHistory:true},
      {...history(true),accountChecked:true},{...history(true),simulated:true}]) {
    const items=await get({body});
    assert.equal(card(items,bonusId).state,'review_required');
    assert.equal(card(items,pairId),undefined);
    assert.ok(items.every(i=>!i.reference && !i.cta && !i.expiresAt));
  }
});

test('MY STATUS re-reads the exact applied term, not a projected expiry, without disclosing the ledger',async t=>{
  freeze(t);
  const body=history(true);
  const card90=card(await get({body}),bonusId);
  assert.equal(card90.state,'issued');
  assert.equal(card90.expiresAt,'2028-04-01');
  assert.equal(card90.issuedAt,'2026-12-02T06:00:00.000Z');
  assert.match(card90.reference,/^cb90-[0-9a-f]{64}$/);
  const query='?status='+card90.reference;
  for (let i=0;i<2;i++) assert.deepEqual(await get({body,query}),[card90]);
  assert.deepEqual(await get({body,query,row:{line_user_id:'U'+'c'.repeat(32)}}),[]);
  assert.deepEqual(await get({body,query,row:{payment_ref:'unrelated'}}),[]);
  assert.deepEqual(await get({body,query:'?status=cb90-'+'0'.repeat(64)}),[]);
  body.premium90.entitlement.revision='2';
  assert.deepEqual(await get({body,query}),[]);
});

test('incomplete, ambiguous, reversed and inconsistent renewals never show a new expiry',async t=>{
  freeze(t);
  for (const change of [p=>p.historyComplete=false,p=>p.evidence.push(p.evidence[0]),
      p=>p.evidence[0].disposition='reversed',p=>p.evidence[0].authoritative=false,
      p=>p.entitlement.paymentRef='other',p=>p.receipt.before=after,p=>p.receipt.memberId='other',
      p=>p.receipt.revision='other',p=>p.receipt.after=before,p=>delete p.receipt]) {
    const body=history(true);
    change(body.premium90);
    assert.equal(card(await get({body}),bonusId).state,'review_required');
  }
});

test('Bangkok cutoff excludes new offers and late confirmations but retains existing grants',async t=>{
  const clock=freeze(t);
  const body=history();
  body.premium90.evidence[0].earliestProvenConfirmedAt='2026-12-31T23:59:59.999+07:00';
  assert.equal(card(await get({body}),bonusId).state,'eligible');
  clock.mock.mockImplementation(()=>cutoff);
  assert.equal(card(await get({body}),pairId),undefined);
  assert.equal(card(await get({body}),bonusId).state,'review_required');
  const previous=history(true);
  previous.onePlusOne.grantState='applied';
  const items=await get({body:previous});
  assert.equal(card(items,pairId),undefined);
  assert.equal(previous.onePlusOne.grantState,'applied');
  assert.equal(card(items,bonusId).state,'issued');
  previous.premium90.evidence[0].earliestProvenConfirmedAt='2027-01-01T00:00:00+07:00';
  assert.equal(card(await get({body:previous}),bonusId).state,'review_required');
});
