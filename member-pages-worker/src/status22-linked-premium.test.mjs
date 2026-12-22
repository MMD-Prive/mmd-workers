import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {applyMyMmdFastTrustResponse} from './my-mmd-fast-trust-response.js';

async function run(change = () => {}, rotation = null) {
  const line = 'U' + 'a'.repeat(32);
  const secret = 'synthetic'.repeat(6);
  const member = 'rec' + 'M'.repeat(14), client = 'rec' + 'C'.repeat(14), term = 'rec' + 'T'.repeat(14);
  const session = {member_id:'test001', member_exists:true, liff_intent:'status', line_user_id:line,
    identity_key:createHmac('sha256',secret).update('identity:'+line).digest('hex'),expires_at:Date.now()+60000};
  const m = {member_id:'test001',line_id:line,'Verification Status':'Verified','Membership Tier':'Premium',
    'Membership Status':'Active','Membership Expiry':'2099-10-22','MMD — Member Entitlements':[term]};
  const t = {member:[member],client:[client],member_id:'test001',line_user_id:line,capability:'private_premium',
    package_code:'premium',access_status:'active',member_lifecycle_status:'active',start_at:'2020-01-01T00:00:00Z',
    expire_at:'2099-10-22T16:59:59.999Z'};
  const data = {level:'unknown',levelVerified:false,lifecycle:'checking',status:'checking',access:'checking',
    identity_recovery:{state:'linked'}};
  const records = [[{fields:{'Canonical Client':[client],'LINE User ID':line}}],[{id:member,fields:m}],[{id:term,fields:t}]];
  change({session,m,t,data,records});
  const newToken = 'b'.repeat(64);
  const key = token => 'liff:session:' + createHmac('sha256', secret).update('session:'+token).digest('hex');
  const rotated = {...session};
  if (rotation?.mutate) rotation.mutate(rotated, secret);
  const env = {LIFF_SESSION_SECRET:secret,LIFF_IDENTITY_KV:{get:async k => !rotation ? session :
    k === key(newToken) ? (rotation.missing ? null : rotated) :
    k === key('fixture') && rotation.oldStillPresent ? session : null},
    AIRTABLE_API_KEY:'fixture',AIRTABLE_BASE_ID:'fixture',AIRTABLE_HTTP:{fetch:async req=>{
      assert.equal(req.method,'GET');
      const rows=records.shift();
      return rows ? Response.json({records:rows,offset:rows.offset}) : new Response(null,{status:503});
    }}};
  const request = new Request('https://example.test/api/member/app/membership',{headers:rotation?.noRequest ? {} : {cookie:'__Host-mmd_liff_session=fixture'}});
  const headers = rotation ? {
    'x-mmd-member-app-api': rotation.marker ?? 'v1',
    'set-cookie': rotation.cookie ?? ('__Host-mmd_liff_session='+newToken+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=1800')
  } : {};
  const result = await applyMyMmdFastTrustResponse(request,Response.json(data,{headers}),env);
  if (rotation) assert.equal(result.headers.get('set-cookie'), headers['set-cookie']);
  return result.json();
}

test('status-only linked Premium preserves access and uses Bangkok expiry',async()=>{
  const r=await run();
  assert.equal(r.level,'premium');
  assert.equal(r.levelVerified,true);
  assert.equal(r.expiresAt,'2099-10-22');
  assert.equal(r.status,'active');
  assert.equal(r.access,'checking');
});
for (const [name,change] of Object.entries({
  duplicate:({records})=>records[1].push(records[1][0]),
  mismatch:({t})=>t.member_id='other',
  line:({t})=>t.line_user_id='other',
  wrongClient:({t})=>t.client=[],
  missingDate:({t})=>delete t.expire_at,
  conflict:({m})=>m['Membership Expiry']='2099-11-01',
  unavailable:({records})=>records.pop(),
  restricted:({m})=>m.status='blocked',
  expired:({t})=>t.expire_at='2021-01-01T00:00:00Z',
  signup:({session})=>session.liff_intent='signup',
  renew:({session})=>session.liff_intent='renew',
  pending:({session})=>session.member_exists=false,
  review:({data})=>data.identity_recovery.state='review_required',
  public:({m})=>m['Membership Tier']='Standard',
  grace:({session})=>session.read_grace_only=true,
  invalidIdentity:({session})=>session.identity_key='invalid'
})) test('withhold linked Premium: '+name,async()=>assert.notEqual((await run(change)).level,'premium'));

function repeatedImports({records}) {
  const [first] = records[0];
  records[0].push(structuredClone(first), structuredClone(first));
}

test('three OA imports of the same LINE and client retain one linked Premium term', async () => {
  const result = await run(repeatedImports);
  assert.equal(result.level, 'premium');
  assert.equal(result.levelVerified, true);
  assert.equal(result.expiresAt, '2099-10-22');
  assert.equal(result.access, 'checking');
});

for (const [name, mutate] of Object.entries({
  'different client': fields => fields['Canonical Client'] = ['rec' + 'D'.repeat(14)],
  'missing client': fields => delete fields['Canonical Client'],
  'multiple clients': fields => fields['Canonical Client'].push('rec' + 'D'.repeat(14)),
  'different LINE': fields => fields['LINE User ID'] = 'U' + 'b'.repeat(32),
  'missing LINE': fields => delete fields['LINE User ID'],
  'query limit reached': (_, rows) => { while (rows.length < 20) rows.push(structuredClone(rows[0])); },
  'incomplete page': (_, rows) => rows.offset = 'next-page',
})) test('repeated imports stay pending on ' + name, async () => {
  const result = await run(input => {
    repeatedImports(input);
    mutate(input.records[0][1].fields, input.records[0]);
  });
  assert.notEqual(result.level, 'premium');
  assert.notEqual(result.levelVerified, true);
  assert.ok(!result.expiresAt);
});

for (const [stage, change] of Object.entries({
  session: ({session}) => session.read_grace_only = true,
  oa_links: ({records}) => records[0].offset = 'next',
  identity_state: ({data}) => data.identity_recovery.state = 'review_required',
  dashboard_shape: ({data}) => data.displayOnly = true,
  member_record: ({m}) => m.member_id = 'other',
  entitlement_record: ({t}) => t.client = [],
  expiry_mismatch: ({m}) => m['Membership Expiry'] = '2099-10-23',
  lookup_error: ({records}) => records[1][0].fields.invalidJson = 1n,
})) test('pending diagnostic contains only fixed labels: ' + stage, async ctx => {
  const log = ctx.mock.method(console, 'info', () => {});
  const result = await run(change);
  assert.notEqual(result.levelVerified, true);
  assert.ok(!result.expiresAt);
  const event = 'status22_linked_registry_pending';
  assert.deepEqual(log.mock.calls.map(c => c.arguments).filter(args => args[0]?.event === event), [[{event, stage}]]);
});

test('dashboard rotation after deleting old KV session can display linked Premium', async () => {
  const r = await run(repeatedImports, {});
  assert.equal(r.level, 'premium');
  assert.equal(r.expiresAt, '2099-10-22');
  assert.equal(r.access, 'checking');
});
test('same identity rotation with old KV record still visible uses committed current session', async () => {
  assert.equal((await run(repeatedImports, {oldStillPresent:true})).level, 'premium');
});
for (const [name, rotation] of Object.entries({
  'missing committed session': {missing:true, oldStillPresent:true},
  'untrusted marker': {marker:'other'},
  'absent request session cookie': {noRequest:true},
  'clear session': {cookie:'__Host-mmd_liff_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0', oldStillPresent:true},
  'unrelated cookie': {cookie:'other=1', oldStillPresent:true},
  'multiple cookies': {cookie:'__Host-mmd_liff_session='+'b'.repeat(64)+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=1800, other=1', oldStillPresent:true},
  'different LINE': {oldStillPresent:true, mutate:(s,secret)=>{s.line_user_id='U'+'d'.repeat(32); s.identity_key=createHmac('sha256',secret).update('identity:'+s.line_user_id).digest('hex');}},
  'different member': {oldStillPresent:true, mutate:s=>s.member_id='different'},
  'rotated session expired': {oldStillPresent:true, mutate:s=>s.expires_at=Date.now()-1},
  'rotated session not status': {oldStillPresent:true, mutate:s=>s.liff_intent='renew'},
  'rotated session read grace': {oldStillPresent:true, mutate:s=>s.read_grace_only=true},
})) test('rotation retains pending on '+name, async () => {
  const r = await run(repeatedImports, rotation);
  assert.notEqual(r.levelVerified, true);
  assert.ok(!r.expiresAt);
});

test('rotation still requires a uniquely verified registry record and exact expiry', async () => {
  for (const change of [({records})=>records[1].push(records[1][0]), ({m})=>m['Membership Expiry']='2099-11-01',
    ({t})=>t.access_status='blocked']) {
    const r=await run(change, {});
    assert.notEqual(r.levelVerified,true);
    assert.ok(!r.expiresAt);
  }
});
