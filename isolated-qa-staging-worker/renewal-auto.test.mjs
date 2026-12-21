import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {autoRenewal} from './renewal-auto.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
const route='/member/liff?intent=renew&view=package';
const subject='U'+'1'.repeat(32);
const member={tier:'Standard',state:'active',expiresAt:'2030-12-31'};
import {renewalPreview} from './qa-renewal-read-diagnostic.mjs';
import {spendProjection} from '../member-pages-worker/test/fixtures/renewal-spend.mjs';

async function preview(record,overrides={}) {
  const line=record.tier==='Premium'?'U'+'3'.repeat(32):subject;
  const client_id='rec12345678901234';
  const projection=spendProjection({client_id,member_id:'member1',computed_at:new Date().toISOString(),
    eligible_service_spend_365d_thb:record.tier==='Premium'?20000:10000,...overrides});
  const AIRTABLE_HTTP={async fetch(req){
    const formula=new URL(req.url).searchParams.get('filterByFormula');
    if(req.method!=='GET')throw Error('write');
    if(formula.includes(line))return Response.json({records:[{id:client_id}]});
    if(!formula.includes('client:'+client_id))throw Error('unexpected account');
    return Response.json({records:[{fields:{projection_json:JSON.stringify(projection)}}]});
  }};
  return renewalPreview({AIRTABLE_HTTP,AIRTABLE_API_KEY:'fixture',AIRTABLE_BASE_ID:'fixture'},line,'member1',record);
}
const get=path=>autoRenewal(new Request(origin+path),env,{});
function lookup({record=member,overrides={},identity=subject,privateMember=true,standard=true,body={id_token:'fake'},source=origin}={}){
  return autoRenewal(new Request(origin+'/qa/renewal/current',{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)}),{...env,QA_STANDARD_READER:{readRenewalView:async (s,p)=>{assert.equal(s,subject);assert.equal(p,'premium');return record && {...record,renewalPreview:await preview(record,overrides)};}}},{
    readSmallBody:r=>r.text(),verifyLineToken:async()=>({subject:identity}),
    stageAccess:async()=>({status:200,privateMember,subject,standard,premiumSubject:'premium'}),
  });
}
test('direct and LINE state without a world, existing explicit routes unaffected',async()=>{
  for(const path of [route,'/member/liff?liff.state='+encodeURIComponent('/?intent=renew&view=package')]){
    const page=await (await get(path)).text();
    assert.match(page,/ต่ออายุสมาชิก/);assert.doesNotMatch(page,/hype|my-mmd\/home/i);
  }
  for(const path of [route+'&world=private',route+'&world=public','/member/liff?intent=status']) assert.equal(await get(path),null);
});
test('Standard and Premium display only the current projection on repeated reads',async()=>{
  for(const tier of ['Standard','Premium']) for(let i=0;i<2;i++){
    const res=await lookup({standard:tier==='Standard',record:{...member,tier,hidden:'private'}});
    assert.deepEqual(await res.json(),{ok:true,tier,expiresAt:member.expiresAt,simulation:true,example:tier==='Standard'?1000:2500});
  }
});
test('denied identity, changed session, unapproved account and client-controlled package',async()=>{
  for(const input of [{identity:null},{identity:'U'+'2'.repeat(32)},{privateMember:false},{source:'https://example.org'},{body:{id_token:'fake',tier:'Premium'}}])
    assert.equal((await lookup(input)).ok,false);
});
test('malformed, restricted, simulated and mismatched membership never quote',async()=>{
  for(const changes of [{expiresAt:'2030-02-30'},{state:'restricted'},{tier:'Premium'},{simulated:true}])
    assert.equal((await lookup({record:{...member,...changes}})).ok,false);
  assert.equal((await (await lookup({record:{...member,state:'expired',expiresAt:'2020-01-01'}})).json()).example,null);
});
test('rendered client stops after failed login, successful preview has no payment writes',async()=>{
  const code=(await (await get(route)).text()).match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1];
  for(const ok of [true,false]){
    const calls=[],elements={};
    await runInNewContext(code,{crypto,location:{origin},window:{addEventListener(){}},document:{getElementById:id=>elements[id]??={}},
      liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'mock'},
      fetch:async path=>{calls.push(path);return calls.length===1?Response.json({ok}):lookup();}});
    if(ok){assert.match(elements.care.textContent,/รอตรวจ/);assert.equal(elements.tier.textContent,'Standard');elements.slip.onclick();elements.track.onclick();}
    assert.deepEqual(calls,ok?['/member/api/liff/start','/qa/renewal/current']:['/member/api/liff/start']);
  }
});

test('no matching LINE account is distinct from outage and discloses no offer',async()=>{
  const result=await lookup({record:{state:'not_linked',tier:'Premium',hidden:'private'}});
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{ok:true,state:'not_linked'});
  assert.equal((await lookup({record:null})).status,503);
});

test('sample uses no login, network or stored profile and resets each scenario',async()=>{
  const page=await (await get(route)).text();
  assert.doesNotMatch(page,/liff.logout|ใช้บัญชี LINE อื่น/);
  assert.match(page,/href="\/qa\/renewal\/sample"/);
  const path='/qa/renewal/sample';
  const res=await get(path);
  assert.match(res.headers.get('content-security-policy'),/connect-src 'none'/);
  const html=await res.text();
  assert.doesNotMatch(html,/liff\.|fetch\(|id_token/);
  const code=html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1];
  const n={};
  runInNewContext(code,{document:{getElementById:id=>n[id]??={}}});
  for(let i=0;i<4;i++){
    n.cases.selectedIndex=i;
    n.cases.onchange();
    assert.equal(n.result.hidden,true);
    if(i===2)assert.match(n.care.textContent,/1\+1/);
    if(i===3)assert.match(n.care.textContent,/90 วัน/);
    n.slip.onclick();assert.match(n.progress.textContent,/^01/);
    n.track.onclick();assert.match(n.progress.textContent,/^02/);
    assert.equal(n.after.textContent,'');
    n.finish.onclick();assert.match(n.progress.textContent,/^03/);
    assert.equal(n.result.hidden,false);
  }
  assert.equal(await autoRenewal(new Request('https://example.org'+path),env,{}),null);
  assert.equal((await autoRenewal(new Request(origin+path),{},{})).status,404);
  assert.equal((await autoRenewal(new Request(origin+path,{method:'POST'}),env,{})).status,405);
});

test('only eligible, current spend for one matching member produces a QA price',async()=>{
  for(const tier of ['Standard','Premium']){
    const record={...member,tier};
    for(const overrides of [{member_id:'other'},{identity:{member_linked:true,state:'ready',member_match_count:2}},
      {computed_at:'2020-01-01T00:00:00Z'},{eligible_service_spend_365d_thb:null},
      {eligible_service_spend_365d_thb:tier==='Standard'?9999.99:19999.99},{history_backfill_status:'blocked'},
      {history_backfill_status:'incomplete'},{missing_or_unverified_amount_count:1},
      {unresolved_history_reviews:1},{amount_anomaly_count:1},{completed_service_count:0}]){
      const res=await lookup({record,standard:tier==='Standard',overrides});
      assert.deepEqual(await res.json(),{ok:true,tier,expiresAt:member.expiresAt,simulation:true,example:null});
    }
    assert.equal(await renewalPreview({},subject,'member1',record),null);
    assert.deepEqual(Object.keys(await preview(record)).sort(),
      ['amount_thb','membership_start_at','membership_years','package_code','status']);
  }
});
test('old reader, invalid preview and wrong tier cannot unlock a price', async()=>{
  for(const renewalPreview of [undefined,{status:'ready',package_code:'standard',amount_thb:1000},
    await preview({...member,tier:'Premium'})]){
    const res=await autoRenewal(new Request(origin+'/qa/renewal/current',{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({id_token:'fake'})}),
      {...env,QA_STANDARD_READER:{readRenewalView:async()=>({...member,renewalPreview})}},
      {readSmallBody:r=>r.text(),verifyLineToken:async()=>({subject}),
       stageAccess:async()=>({status:200,subject,privateMember:true,standard:true,premiumSubject:'premium'})});
    assert.equal((await res.json()).example,null);
  }
});
