import test from 'node:test';
import assert from 'node:assert/strict';
import {compose, privateRenewalEntry} from './compose-private-renew22.mjs';

const path = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/renewal';
const access = {status:200, privateMember:true, subject:'A', premiumSubject:'A'};
const expired = {tier:'Premium', state:'expired', expiresAt:null, reviewRequired:true};
function open({session=access, view=expired, url=path, flags={}, calls=[]}={}) {
  const env = {QA_ENABLED:'true', MY_MMD_QA_MEMBER_SESSION:'true',
    QA_LIFF_ID:'2012247942-w3oDpgpB', QA_LINE_CHANNEL_ID:'2012247942',
    QA_STANDARD_READER:{async readRenewalView(...args){ calls.push(args); return view; }},
    ...flags};
  return privateRenewalEntry(new Request(url),env,async (_,__,membershipView)=>membershipView ? session : null);
}

test('QA-A expired review and dated Premium use only the fixed renew22 location',async()=>{
  for(const view of [expired,{tier:'Premium',state:'active',expiresAt:'2027-01-01'}]){
    const calls=[];
    const res=await open({view,calls});
    assert.deepEqual(calls,[['A','A']]);
    assert.equal(res.status,303);
    assert.equal(res.headers.get('location'),'/member/liff?intent=renew&view=renew22');
    assert.match(res.headers.get('cache-control'),/no-store/);
  }
});
test('only verified Standard QA-C retains the menu; no Premium read',async()=>{
  const calls=[];
  assert.equal(await open({session:{...access,subject:'C',standard:true},calls}),null);
  for(const session of [{status:401},{...access,privateMember:false},{...access,subject:'C'},
    {...access,standard:true},{...access,premiumSubject:null}]){
    assert.equal((await open({session,calls})).status,403);
  }
  assert.deepEqual(calls,[]);
});
test('no tier override, off-host or disabled QA access',async()=>{
  const calls=[];
  for(const options of [{url:path+'?tier=Premium'},{url:'https://example.org/'},
    {flags:{QA_ENABLED:'false'}},{flags:{QA_LIFF_ID:'other'}}]){
    assert.equal((await open({...options,calls})).status,403);
  }
  assert.deepEqual(calls,[]);
});
test('missing evidence, invalid dates, simulation and payment authority fail closed',async()=>{
  for(const view of [null,{...expired,tier:'Standard'},{...expired,reviewRequired:false},
    {...expired,route:'standard-qa'},{...expired,example:1000},{...expired,payment_available:'true'},
    {...expired,simulated:true},{...expired,offer:{}},{...expired,amount_thb:1},
    {...expired,payment_available:true},{tier:'Premium',state:'active',expiresAt:'2026-02-30'}]){
    assert.equal((await open({view})).status,403);
  }
  assert.equal((await open({flags:{QA_STANDARD_READER:null}})).status,503);
});
test('refuse an unpinned Kenji module',()=>{
  assert.throws(()=>compose({'kenji-cta-qa.mjs':'changed'}),/QA (module|bundle) drift/);
});
