import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {composeOwnerParity, transform} from './compose-v357.mjs';

// Only the QA membership branch and display function are needed. Keep assets,
// deployed bundles, credentials and real accounts out of the repository.
const skinSource = String.raw`export async function skin(request,env,ctx,base,fromKenji=false){
 const url=new URL(request.url);
 const section = activityRoute(url.pathname);
 if (url.origin === origin && (section || url.pathname === '/qa/next-lv/membership')) {
   const fail = status => Response.json({error:'membership_unavailable'}, {status, headers:{'Cache-Control':'private, no-store'}});
   if (env.QA_ENABLED !== 'true') return fail(404);
   if (request.method !== 'GET') return fail(405);
   if (url.search) return fail(400);
   if ((request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g) || []).length > 1) return fail(403);
   const start = Date.now();
   let at = start, phase = 'sessionLink', result = 'withheld', tier = 'unknown';
   const ms = {};
   const mark = next => {
     const now = Date.now();
     ms[phase] = now - at;
     at = now;
     phase = next;
   };
   try {
     // Request-local only. Discard unread evidence on every directory denial.
     let pending, historyPolicy;
     const access = await stageAccess(request, env, true, mark, (standard, accountKey) => {
       pending = loadQaReceiptBytes(env, standard, accountKey);
       // Session and linked subject passed. Overlap only the booking policy
       // check with the directory. No activity data is read until verified.
       if (fromKenji === true) historyPolicy = prepareHistoryPolicy(request,env);
     });
     if (access.status !== 200) return fail(access.status);
     if (!access.privateMember) return fail(403);
     if (!access.subject) return fail(401);
     // Display-only. A renewal quote is not proof of a term.
     tier = access.standard ? 'Standard' : 'Premium';
     mark('receipt');
     let proofCount = 0;
     const member = await verifyLinkedQaReceipt(env, access, await pending, payment => { proofCount++; access.qaPayment = payment; });
     if (member?.tier !== (access.standard ? 'Standard' : 'Premium')) return fail(503);
     // The same two independent evidence IDs are required by V5 Home.
     const proof = access.qaPayment;
     if (proofCount !== 1 || proof?.accountKey !== access.accountKey ||
         proof.stage !== 'membership' || !proof.memberId || !proof.ref ||
         !Array.isArray(proof.evidenceIds) || proof.evidenceIds.length !== 2 ||
         !proof.evidenceIds.every(v=>typeof v==='string' && v.trim()) ||
         new Set(proof.evidenceIds).size !== 2 ||
         !Number.isSafeInteger(proof.amount) || proof.amount <= 0 ||
         !(Date.parse(proof.verifiedAt) <= Date.now())) return fail(503);
     const data = {member,offer:null,qaOnly:true,source:'isolated_qa_receipt'};
     const m = data?.member;
     const day = m?.expiresAt;
     if (data?.error || data?.ok === false || data?.simulated || m?.simulated ||
         isTemporaryQa(data) || isTemporaryQa(m) ||
         !['active','grace','expired'].includes(m?.state) ||
         typeof m.tier !== 'string' || !m.tier.trim() ||
         typeof day !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) ||
         !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day) return fail(503);
     result = 'verified';
     // Give Wallet unused time after verification. Never shorten the direct
     // MY MMD read or consume the QA BFF's 550 ms formatting/transport margin.
     const activityDeadline = start + 3450;
     if (section) {
       const deadline = section === 'wallet' ? Math.max(Date.now() + 1800, activityDeadline) : undefined;
       const body = await activity(env,access,section,request,deadline);
       return Response.json(body,{headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
     }
     if (fromKenji === true) {
       mark('activity');
       data.activity = await statusActivity(env,{...access,historyPolicy},request,activityDeadline,ms);
     }
     return Response.json(data, {headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
   } catch { return fail(503); }
   finally {
     mark('end');
     // QA only. Fixed enums and elapsed times, no keys, URLs, inputs or account identifiers.
     console.info('QA_STATUS_MS_V2', {caller:fromKenji === true ? 'kenji' : 'membership',tier,result,...ms,total:at-start});
   }
 }
}`;
const pageSource = `function show(p){
 isPrivate=p?.source==='verified_qa_membership'&&p.lane==='private';
 const standard=p?.qaOnly===true&&p.source==='isolated_qa_receipt'&&p.lane==='curated'&&p.tier==='Standard'&&p.state==='active'&&!!p.summary;
 const curated=p?.source==='verified_qa_membership'&&p.lane==='curated';
 example=standard?{tier:'Standard · QA',expiry:p.date,points:p.points?.confirmedBalance,qaStatus:true}:isPrivate?{tier:'SĪGIL Private · Premium',expiry:p.expiry}:curated?{tier:'Curated · '+p.tier,expiry:p.expiry}:null;
 root.dataset.lane=example?p.lane:'guest';
 notice=standard?'QA · Standard · ข้อมูลทดสอบ':isPrivate?'QA · ยืนยันสิทธิ์ SĪGIL Private แล้ว':curated?'QA · ยืนยันสิทธิ์ Curated แล้ว':'กรุณาเข้าสู่ระบบ MY MMD บน QA ด้วยบัญชีที่มีสิทธิ์';
 render();

}`;
const input = {
  'kenji-lv15.mjs': readFileSync(new URL('./kenji-lv15.mjs', import.meta.url), 'utf8'),
  'hardlock-home.mjs': skinSource,
  'kenji-page.mjs': 'export default ' + JSON.stringify(pageSource) + ';',
};
const modules = transform(input);
const scope3534 = (_, activity) => activity;
test('Only approved complete module sets can be composed', () => {
  assert.throws(() => composeOwnerParity({}), /Missing QA module/);
  assert.throws(() => composeOwnerParity(input), /Unreviewed QA input/);
});
const html=JSON.parse(modules['kenji-page.mjs'].slice(15).trim().replace(/;$/,''));
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
function setup(standard,opts={}) {
 const calls=[];
 const tier=standard?'Standard':'Premium';
 const accountKey=standard?'fixture-a':'fixture-b';
 const subject=standard?'first':'second';
 const access={subject,premiumSubject:'second',standard,accountKey,privateMember:true,status:200};
 const stageAccess=async(r,e,privateView,mark,load)=>{
   if(load)load(standard,accountKey);
   return {...access,privateMember:privateView||!standard,...(load?opts.swap:{})};
 };
 const payment={accountKey,stage:'membership',memberId:'fixture',ref:'payment-ref',
   evidenceIds:['p','q'],amount:standard?1199:2999,verifiedAt:'2026-01-01',...opts.proof};
 const verify=async(e,a,bytes,cb)=>{
   cb(payment);
   return {tier,state:'active',expiresAt:standard?'2099-05-23':'2100-03-31'};
 };
 const activity=async(e,a,key)=>{
   calls.push(key);
   assert.equal(a.accountKey,accountKey);
   assert.equal(a.qaPayment,payment);
   if(key==='wallet')return opts.noWallet?{state:'checking'}:{state:'resolved',verificationState:'verified_only',balance:{currency:'THB',available:standard?80:0}};
   assert.equal(key,'points');
   return {resolution:'resolved',reviewRequired:!!opts.review,summary:standard?
     {confirmedBalance:133,pendingBalance:30,expiredBalance:15,carryThb:4}:
     {confirmedBalance:26,pendingBalance:0,expiredBalance:0,carryThb:50}};
 };
 const raw=modules['hardlock-home.mjs'];
 const code=raw.replace('export ','')+'\nreturn skin';
 const skin=Function('origin','stageAccess','loadQaReceiptBytes','verifyLinkedQaReceipt','activity','activityRoute','isTemporaryQa','console',code)(
   origin,stageAccess,async()=>new Uint8Array(),verify,activity,path=>({'/api/member/app/credits':'wallet','/api/member/app/points':'points'})[path],()=>false,{info(){}});
 const kenji=Function('skin','scope3534','stageAccess','subjectDigest','html',modules['kenji-lv15.mjs'].replace(/^import .*$/gm,'').replace(/^export /gm,'')+'\nreturn kenji;')(skin,scope3534,stageAccess,async()=> 'test',html);
 const env={QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_SUBJECT:'first',QA_MODELING_SUBJECT_SHA256:'test',QA_ENABLED:'true',
   QA_STANDARD_READER:{readMembership:async()=>({tier:'Premium',state:'active',expiresAt:'2099-10-22',actual_access:'granted',reviewRequired:opts.denied})}};
 const request=(path,chat=false,topic='status')=>new Request(origin+path,{method:chat?'POST':'GET',
  headers:{'X-Kenji':'15','Content-Type':'application/json',Origin:origin,cookie:'__Host-mmd-qa=fixture'},
  body:chat?JSON.stringify({lang:'th',topic,occasion:'unspecified'}):undefined});
 return {calls,ask:topic=>kenji(request('/member/kenji/chat',true,topic),env),
   view:key=>skin(request('/api/member/app/'+key),env),profile:()=>kenji(request('/member/kenji/profile'),env)};
}

test('Premium history stays independent of activity ledgers',async()=>{
 const f=setup(false);
 const res=await f.ask('history');
 assert.equal(res.status,200);
 assert.deepEqual(f.calls,[]);
 const data=await res.json();
 assert.equal(data.points,undefined);
 assert.equal(data.walletThb,undefined);
});
for(const std of [true,false]){
 test('same session, app vs status and profile, '+(std?'Standard':'Premium'),async()=>{
   const f=setup(std);
   const p=await (await f.view('points')).json(),w=await (await f.view('credits')).json();
   const profile=await (await f.profile()).json();
   const reply=await f.ask();
   assert.equal(reply.status,200);
   const chat=await reply.json();
   for(const x of [profile,chat]){
     assert.equal(x.expiry,std?'2099-05-23':'2099-10-22');
     assert.equal(x.points.confirmedBalance,p.summary.confirmedBalance);
     assert.equal(x.points.pendingBalance,p.summary.pendingBalance);
     assert.equal(x.points.expiredBalance,p.summary.expiredBalance);
     assert.equal(x.walletThb,w.balance.available);
     assert.doesNotMatch(JSON.stringify(x),/fixture-|payment-ref|evidenceIds|accountKey/);
   }
   assert.equal(chat.answer,profile.summary);
   assert.match(chat.answer,std?/133.*30.*15.*4 บาท.*Wallet 80 บาท/:/26.*0.*0.*50 บาท.*Wallet 0 บาท/);
 });
 for(const [name,opts,code] of [['subject',{swap:{subject:'foreign'}},403],['owner',{swap:{accountKey:'foreign'}},403],['receipt',{proof:{accountKey:'foreign'}},503],['duplicate',{proof:{evidenceIds:['p','p']}},503]]){
   test((std?'Standard':'Premium')+' rejects '+name+' before ledger access',async()=>{
     const f=setup(std,opts);assert.equal((await f.ask()).status,code);assert.deepEqual(f.calls,[]);
   });
 }
}
test('Premium requires verified membership',async()=>{
 const f=setup(false,{denied:true});assert.equal((await f.ask()).status,403);assert.deepEqual(f.calls,[]);
});
test('review never appears as zero',async()=>{
 const f=setup(false,{review:true,noWallet:true});
 const chat=await (await f.ask()).json();
 assert.equal(chat.points,null);assert.equal(chat.walletThb,null);
 assert.match(chat.answer,/Points รอตรวจสอบ.*Wallet รอตรวจสอบ/);
});
test('Premium UI uses the status action and the verified points field',()=>{
 const show=html;
 const render=Function('p',"let example,isPrivate,notice;const root={dataset:{}};const render=()=>{};"+show+";show(p);return example");
 const view=render({source:'verified_qa_membership',qaOnly:true,lane:'private',date:'test',points:{confirmedBalance:26},summary:'test'});
 assert.equal(view.points,26);assert.equal(view.qaStatus,true);
 assert.match(view.tier,/Premium/);
});
