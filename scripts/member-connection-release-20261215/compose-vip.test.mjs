import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compose,productionReader,vipHome} from './compose-vip.mjs';
const {readVipTerm}=await import('data:text/javascript;base64,'+Buffer.from(productionReader()).toString('base64'));
function fixture(){
  const uid='U'+'1'.repeat(32),id='m-1';
  const session={lineUserId:uid,memberId:id,memberExists:true};
  const base={level:'vip',levelVerified:true,status:'active'};
  const member={member_id:id,'Membership Tier':'VIP','Verification Status':'Verified','Membership Status':'Active',Clients:['c']};
  const client={line_user_id:uid,Sessions:['s']};
  const grant={member:['m'],client:['c'],line_user_id:uid,capability:'vip',entitlement_level:'vip',package_code:'vip',source:'manual',start_at:'2026-06-28',access_status:'active',member_lifecycle_status:'active'};
  const job={session_id:'job',Client:['c'],member_id:id,'Session Status':'Completed',job_date:'2026-06-01'};
  const payment={session_id:'job',Client:['c'],Member:['m'],payment_stage:'full','Payment Status':'Paid','Verification Status':'verified',Amount:2500,'Payment Reference':'p'};
  const row=(id,fields)=>({id,fields});
  const tables={tblgWc5VRon5o8Mhk:[row('m',member)],tblVv58TCbwh5j1fS:[row('c',client)],
    tblNImdF9PKAxhXGi:[row('t',grant)],tblC98mKWbzmPuNzX:[row('s',job)],tblWGGJJOx5eBvBZJ:[row('p',payment)]};
  const env={AIRTABLE_BASE_ID:'appsV1ILPRfIjkaYg',AIRTABLE_API_KEY:'fixture',AIRTABLE_HTTP:{async fetch(req){
    assert.equal(req.method,'GET');
    const u=new URL(req.url);
    assert.equal(u.host,'api.airtable.com');
    assert.ok(u.searchParams.get('filterByFormula'));
    return Response.json({records:tables[u.pathname.split('/').pop()]});
  }}};
  return {session,base,member,client,grant,job,payment,tables,env,
    read:(date='2026-12-21',balance=800)=>readVipTerm(env,session,base,balance,Date.parse(date+'T00:00:00+07:00'))};
}
test('verified account: matching balance is separate; two Bangkok reminder days',async()=>{
  const x=fixture();
  for(const [date,days] of [['2026-11-28',30],['2026-12-21',7],['2026-12-28',null]]){
    const t=await x.read(date);
    assert.equal(t.reminderDays,days);
    assert.equal(t.matchingScore,2000);
    assert.equal(t.matchingBonus,1200);
    assert.equal(t.state,'active');
    assert.ok(!JSON.stringify(t).includes(x.session.lineUserId));
  }
  const expired=await x.read('2026-12-29');
  assert.equal(expired.matchingScore,800);
  assert.equal(expired.state,'expired');
});
test('verified job resets once; ignored after lapse',async()=>{
  const x=fixture();x.job.job_date='2026-12-20';
  const t=await x.read();
  assert.equal(t.expiresAt,'2027-06-20');assert.equal(t.reminderDays,null);
  x.job.job_date='2026-12-29';
  assert.equal((await x.read('2026-12-30')).state,'expired');
});
test('ambiguous or missing evidence suppresses expiry and bonus',async()=>{
  for(const alter of [
    x=>x.member['Membership Tier']='SVIP',x=>x.grant.capability='svip',
    x=>x.client.line_user_id='other',x=>x.session.readGraceOnly=true,
    x=>x.grant.source='import',x=>x.grant.access_status='revoked',
    x=>x.tables.tblNImdF9PKAxhXGi.push({fields:x.grant}),
    x=>x.client.Sessions.push('missing'),x=>x.grant.start_at=null,
    x=>x.env.AIRTABLE_HTTP.fetch=async()=>Response.json({records:[],offset:'more'}),
    x=>x.env.AIRTABLE_HTTP.fetch=async()=>{throw Error('timeout')},
    x=>x.payment['Payment Status']='Refunded',x=>x.payment['Verification Status']='pending_review',
    x=>x.payment.payment_stage='tips',x=>x.payment.payment_stage='deposit',x=>x.payment.Client=['other'],
    x=>x.tables.tblWGGJJOx5eBvBZJ.push({fields:x.payment})
  ]){
    const x=fixture();x.job.job_date='2026-12-20';alter(x);
    assert.deepEqual(await x.read(),{state:'review',expiresAt:null,reminderDays:null});
  }
  assert.equal((await fixture().read(undefined,null)).state,'review');
});
test('protected and non-VIP tiers untouched',async()=>{
  for(const level of ['svip','black_card','premium','standard']){
    const x=fixture();x.base.level=level;assert.equal(await x.read(),null);
  }
  const x=fixture();x.base.status='blocked';assert.equal(await x.read(),null);
});
test('in-app only: a single message after repeated reads',async()=>{
  const node={hidden:true},t=await fixture().read();
  const run=new Function('document','fetch','('+vipHome.toString()+')()');
  const fetch=async()=>Response.json({level:'vip',levelVerified:true,vipTerm:t});
  run({getElementById:()=>node},fetch);run({getElementById:()=>node},fetch);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(node.hidden,false);assert.equal(node.textContent.match(/1,200/g).length,1);assert.match(node.textContent,/7 วัน/);
});
test('reject changed production sources',()=>assert.throws(()=>compose('',''),/Production changed/));
