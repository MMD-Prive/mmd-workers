import {test} from 'node:test';
import assert from 'node:assert/strict';
import {homeTerm,composeGateway} from './compose-renewal-home.mjs';

const subject='U'+'a'.repeat(32), premiumSubject='U'+'b'.repeat(32);
const env={QA_ENABLED:'true',QA_LINE_SUBJECT:subject};
const access={status:200,subject,standard:true,premiumSubject,privateMember:true,accountKey:'key'};
const receipt={qaOnly:true,source:'isolated_qa_receipt',state:'active',tier:'Standard',expiresAt:'2028-06-13',
  memberKey:'private',amount:1199,verifiedAt:'private'};
const readers={subjectDigest:async()=> 'key',readStandardReceipt:async()=>receipt};
test('only display the QA term, never proof identifiers, spend or a payment',async()=>{
  assert.deepEqual(await homeTerm(env,access,subject,readers),{ok:true,simulation:true,qaOnly:true,
    source:'isolated_qa_receipt',tier:'Standard',expiresAt:'2028-06-13',example:null,payment_available:false});
});
test('no receipt read outside the exact Standard QA session',async()=>{
  let reads=0;
  for(const diff of [{status:403},{standard:false},{privateMember:false},{accountKey:'other'},{subject:premiumSubject},{premiumSubject:subject}]){
    assert.equal(await homeTerm(env,{...access,...diff},subject,{...readers,readStandardReceipt:async()=>{reads++;}}),null);
  }
  assert.equal(reads,0);
});
test('receipt unavailable, invalid, another tier or stale',async()=>{
  for(const diff of [{tier:'Premium'},{state:'expired'},{qaOnly:false},{source:'other'},{expiresAt:'2027-02-29'}]){
    assert.equal(await homeTerm(env,access,subject,{...readers,readStandardReceipt:async()=>({...receipt,...diff})}),null);
  }
  assert.equal(await homeTerm(env,access,subject,{...readers,readStandardReceipt:async()=>{throw Error()}}),null);
});
test('refuse a changed gateway',()=>assert.throws(()=>composeGateway({}),/Unexpected/));

import {freshLogin} from './compose-renewal-home.mjs';
test('expired renewal uses explicit fresh verification instead of a cached Home',()=>{
  const old="retry.onclick=()=>location.assign('/my-mmd/home');";
  const result=freshLogin(old);
  assert.equal(result,"retry.onclick=()=>location.assign('/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry');");
  assert.throws(()=>freshLogin(result));
  assert.throws(()=>freshLogin(old+old));
});

import {previewLegacyTerm} from './compose-renewal-home.mjs';
function legacyCase(){
  const sourceHash='f'.repeat(64), lineUserId=subject;
  return {lineUserId,now:Date.parse('2026-12-21T00:00Z'),
    clients:[{id:'client',fields:{line_user_id:subject}}],
    staging:[{id:'row',fields:{'LINE User ID':subject,'Canonical Client':['client'],
      'Import ID':'line_ofc_per_rename_v1_'+subject.toLowerCase(),'Current LINE Rename':'ตัวอย่าง 15 พค 69',
      'Source Hash':sourceHash,'Imported At':'2026-12-20T00:00Z'}}],
    snapshot:{lineUserId,sourceHash,tags:'#client #purchased #mem2024 #memoct24 #mem2026 #memMay26'},
    confirmation:{lineUserId,sourceHash,start:'2026-05-15',tier:'Premium',expiresAt:'2027-05-15'}};
}
test('owner-confirmed term preserves signup month, renewal and Bangkok expiry',()=>{
  const x=legacyCase();
  assert.deepEqual(previewLegacyTerm(x),{qaOnly:true,source:'oa_owner_preview',world:'private',
    tier:'Premium',firstTaggedMonth:'2024-10',renewalMonths:['2026-05'],start:'2026-05-15',
    purchasedTag:true,expiresAt:'2027-05-15',state:'active',access_verified:false,payment_available:false,offer:null});
  x.now=Date.parse('2027-05-15T16:59:59.999Z');
  assert.equal(previewLegacyTerm(x).state,'active');
  x.now++;
  assert.equal(previewLegacyTerm(x).state,'expired');
});
test('Lite is Standard, never reuse the Premium confirmation or infer duration',()=>{
  const x=legacyCase();
  x.staging[0].fields['Current LINE Rename']='ตัวอย่าง Lite 15 พ.ค. 69';
  assert.equal(previewLegacyTerm(x),null);
  delete x.confirmation;
  const term=previewLegacyTerm(x);
  assert.equal(term.tier,'Standard');
  assert.equal(term.state,'review');
  assert.equal(term.expiresAt,null);
});
test('reject mismatched, ambiguous and incomplete OA evidence',()=>{
  for(const mutate of [
    x=>x.snapshot.lineUserId=premiumSubject,x=>x.staging.push(x.staging[0]),
    x=>x.confirmation.sourceHash='other',x=>x.snapshot.tags='#purchased #memMay26',
    x=>x.snapshot.tags='#client #memJun26',x=>x.snapshot.tags+=' #vip',x=>x.confirmation.expiresAt='2027-02-30'
  ]){const x=legacyCase();mutate(x);assert.equal(previewLegacyTerm(x),null);}
});

function special(tier='VIP',name=tier) {
  const x=legacyCase();
  x.staging[0].fields['Current LINE Rename']='ตัวอย่าง '+name;
  x.confirmation={lineUserId:subject,sourceHash:x.snapshot.sourceHash,tier,verified:true,start:'2026-08-31'};
  x.matching={lineUserId:subject,earnedPoints:800,historyComplete:true,services:[]};
  return x;
}
function on(x,date){return previewLegacyTerm({...x,now:Date.parse(date+'T12:00:00+07:00')});}
const job={lineUserId:subject,kind:'service',verified:true,completed:true,netSatang:100,
  serviceDay:'2027-02-20',jobId:'a'};
test('VIP overrides date, clamps calendar month and drops only its bonus once',()=>{
  const x=special('VIP','-vip- 15 พค 69');
  const term=on(x,'2027-02-28');
  assert.deepEqual([term.expiresAt,term.score,term.bonus,term.visibility],['2027-02-28',2000,1200,'GWs Matching']);
  assert.deepEqual(term.earlyPreview,['EMs','GWs']);
  for (const d of ['2027-03-01','2027-03-02']) {
    const t=on(x,d);
    assert.deepEqual([t.state,t.score,t.bonus,t.visibility,t.earlyPreview],['expired',800,0,'Expanded',[]]);
  }
});
test('reminder dates and reset from verified services only, no stacking or revival',()=>{
  const x=special();
  assert.equal(on(x,'2027-01-29').reminderDays,30);
  assert.equal(on(x,'2027-02-21').reminderDays,7);
  x.matching.services=[{...job,jobId:'b',serviceDay:'2027-08-20'},job,job];
  assert.equal(on(x,'2027-02-21').reminderDays,null);
  const t=on(x,'2027-09-01');
  assert.equal(t.expiresAt,'2028-02-20');
  assert.equal(t.score,2000);
  x.matching.services=[{...job,serviceDay:'2027-03-01'}];
  assert.equal(on(x,'2027-03-02').state,'expired');
});
test('unpaid, refunded, incomplete, membership and tips cannot extend VIP',()=>{
  for(const patch of [{verified:false},{netSatang:0},{completed:false},{kind:'membership'},{kind:'tip'}]){
    const x=special();
    x.matching.services=[{...job,...patch}];
    assert.equal(on(x,'2027-03-01').state,'expired');
  }
});
test('unverified markers, missing history and conflicting jobs require review',()=>{
  for(const change of [x=>delete x.confirmation,x=>x.confirmation.verified=false,
    x=>x.matching.historyComplete=false,x=>x.matching.services=[{...job,netSatang:null}],x=>x.matching.services=[{...job,lineUserId:premiumSubject}],
    x=>x.matching.services=[job,{...job,serviceDay:'2027-02-21'}]]){
    const x=special();change(x);assert.equal(previewLegacyTerm(x).state,'review');
  }
  assert.equal(previewLegacyTerm(special('VIP','VIP SVIP')),null);
});
test('Black Card uses its contract, SVIP requires owner, no automatic room grants',()=>{
  const x=special('BLACKCARD','Black Card');
  assert.equal(previewLegacyTerm(x).state,'review');
  x.confirmation.expiresAt='2029-08-31';
  const t=previewLegacyTerm(x);
  assert.deepEqual([t.visibility,t.score,t.room,t.access_verified],['Full',800,'The Black Room',false]);
  assert.equal(on(x,'2029-09-01').room,null);
  assert.equal(on(x,'2029-09-01').score,800);
  const s=previewLegacyTerm(special('SVIP','-svip-'));
  assert.deepEqual([s.state,s.room,s.access_verified],['owner_review','The Chamber',false]);
});
test('matching thresholds do not change membership or grant access',()=>{
  const x=legacyCase();
  for(const [earnedPoints,label] of [[0,'Basic'],[499,'Basic'],[500,'Expanded'],[1199,'Expanded'],
    [1200,'GWs Matching'],[2499,'GWs Matching'],[2500,'EMs Matching'],[4999,'EMs Matching'],[5000,'Priority Matching']]){
    const t=previewLegacyTerm({...x,matching:{lineUserId:subject,earnedPoints}});
    assert.deepEqual([t.visibility,t.tier,t.access_verified],[label,'Premium',false]);
  }
});

test('VIP expires at Bangkok midnight and a service on the last day renews it',()=>{
  const x=special();
  assert.equal(previewLegacyTerm({...x,now:Date.parse('2027-02-28T16:59:59.999Z')}).bonus,1200);
  assert.equal(previewLegacyTerm({...x,now:Date.parse('2027-02-28T17:00:00Z')}).bonus,0);
  x.matching.services=[{...job,serviceDay:'2027-02-28'}];
  assert.equal(on(x,'2027-03-01').expiresAt,'2027-08-28');
});

import {syncVipNotices,composeVipNotices,vipNotice} from './compose-renewal-home.mjs';

test('QA only, one stored reminder per owner, expiry and window, stale reminders hidden',async()=>{
  const a='a'.repeat(64),b='b'.repeat(64),objects=new Map();
  const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',
    PRIVATE_HANDOFF_QA:'true',QA_STORAGE:{
      async get(k){return objects.has(k)?{etag:'ok',json:async()=>objects.get(k)}:null},
      async put(k,v,opt){assert.equal(opt.onlyIf.get('If-None-Match'),'*');if(!objects.has(k))objects.set(k,JSON.parse(v));}
    }};
  const v={environment:'isolated-qa',synthetic:true,accountKey:a,completeThrough:'2027-01-29',
    grant:{tier:'VIP',accountKey:a,active:true,verified:true,start:'2026-08-31'},
    matching:{lineUserId:a,historyComplete:true,services:[]}};
  objects.set('kenji-cta/home/v1/'+a+'/vip.json',v);
  const time=()=>Date.parse(v.completeThrough+'T00:00:00+07:00');
  for(const [date,days,size] of [['2027-01-29',30,2],['2027-02-21',7,3]]){
    v.completeThrough=date;
    await Promise.all([1,2,3].map(()=>syncVipNotices(env,[a,b],time())));
    assert.equal(objects.size,size);
    assert.equal((await vipNotice(env,a,time())).days,days);
    assert.equal(await vipNotice(env,b,time()),null);
    assert.equal(await vipNotice({...env,QA_ENABLED:'false'},a,time()),null);
    assert.equal(await vipNotice(env,a,time()+86400000),null);
  }
  v.matching.services=[{...job,lineUserId:a}];
  assert.equal(await vipNotice(env,a,time()),null);
  v.matching.services=[];
  v.synthetic=false;
  assert.equal(await vipNotice(env,a,time()),null);
  v.synthetic=true;
  v.grant.accountKey=b;
  assert.equal(await vipNotice(env,a,time()),null);
});
test('refuse a different deployment',()=>assert.throws(()=>composeVipNotices({}),/Unexpected QA/));
