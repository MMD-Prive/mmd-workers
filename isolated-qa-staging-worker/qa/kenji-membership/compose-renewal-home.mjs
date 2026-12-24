import {createHash} from 'node:crypto';

// The receipt proves a QA term only. It never establishes a real registry link or service spend.
export async function homeTerm(env,access,subject,readers){
  if(env.QA_ENABLED!=='true'||access.status!==200||access.privateMember!==true||
     access.standard!==true||access.subject!==subject||subject!==env.QA_LINE_SUBJECT||
     !access.premiumSubject||access.premiumSubject===subject||!access.accountKey)return null;
  try {
    const {subjectDigest,readStandardReceipt}=readers;
    if(access.accountKey!==await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject)))return null;
    const receipt=await readStandardReceipt(env,subject,readers);
    if(receipt?.qaOnly!==true||receipt.source!=='isolated_qa_receipt'||receipt.state!=='active'||
       receipt.tier!=='Standard'||!/^\d{4}-\d\d-\d\d$/.test(receipt.expiresAt)||
       new Date(receipt.expiresAt).toISOString().slice(0,10)!==receipt.expiresAt)return null;
    return {ok:true,simulation:true,qaOnly:true,source:'isolated_qa_receipt',tier:'Standard',
      expiresAt:receipt.expiresAt,example:null,payment_available:false};
  }catch{return null;}
}

export function composeGateway(modules){
  const path='isolated-qa-staging-worker/renewal-auto.mjs';
  if(createHash('sha256').update(modules[path]||'').digest('hex')==='4a2a6f42bf176e0d32d335577e7a0c02bfb3846ac561553a212dce60a00c2df8'){
    return {[path]:freshLogin(modules[path])};
  }
  let s=modules[path];
  if(createHash('sha256').update(s||'').digest('hex')!=='683b4cda38ae7f59313dbc4b5ddc7d92b5ada9d615c1b7fd4a194adce85e8433')throw Error('Unexpected #3807 QA renewal module');
  function patch(before,after){
    if(s.split(before).length!==2)throw Error('QA renewal anchor changed');
    s=s.replace(before,()=>after);
  }
  const missing="    if(member?.state==='not_linked') return Response.json({ok:true,state:'not_linked'},{headers});";
  patch(missing,`    if(!rc22 && member?.state==='not_linked' && Object.keys(member).length===1){
      const term=await homeTerm(env,access,subject,{readStandardReceipt,qaCustomerLinks,subjectDigest,
        readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt});
      if(term)return Response.json(term,{headers});
    }
`+missing);
  const hold="    if(!result.example) return stop('รอตรวจสอบยอด');";
  patch(hold,`    if(result.qaOnly===true){
      el('tier').textContent='Standard · บัตรทดสอบ QA';
      return stop('รอตรวจสอบยอด · พบบัตรทดสอบเดียวกับหน้า Home แต่ยังไม่พบทะเบียนสมาชิกจริงที่เชื่อมกับ LINE นี้');
    }
`+hold);
  const failure='      const failure=await res.json().catch(()=>({}));';
  patch(failure,failure+`
      if(path==='/member/api/liff/start' && res.status===403 && failure.reason==='token_expired'){
        const retry=el('retry');
        retry.textContent='ยืนยัน LINE ผ่าน Home QA';
        retry.onclick=()=>location.assign('${freshPath}');
        throw Object.assign(new Error(),{hint:'การยืนยัน LINE หมดอายุแล้ว กรุณายืนยันผ่าน Home QA แล้วเปิดลิงก์ต่ออายุอีกครั้ง'});
      }`);
  return {[path]:`import {readStandardReceipt} from '../qa-standard-receipt.mjs';
import {qaCustomerLinks,subjectDigest} from '../private-handoff/customer-identity.mjs';
import {readQaDirectory} from '../staging-access.mjs';
import {loadQaReceiptBytes,verifyLinkedQaReceipt} from '../qa-linked-receipt.mjs';
`+s+'\n'+homeTerm.toString()+'\n'};
}

const freshPath='/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry';
// Home can still be open while the ID token required by Renewal has expired.
// Use the existing explicit Home verification path. Never forward caller input.
export function freshLogin(source){
  const anchor="retry.onclick=()=>location.assign('/my-mmd/home');";
  if(source.split(anchor).length!==2)throw Error('Unexpected QA retry');
  return source.replace(anchor,`retry.onclick=()=>location.assign('${freshPath}');`);
}

import legacy from '../../../scripts/line-official-legacy/canonical-parser.js';
import {projectOwnerMembershipContext} from '../../../member-pages-worker/src/kenji-owner-membership-context.js';
import {draftFromLineRename} from '../../../admin-worker/src/line-rename-draft.js';

// Offline QA comparison only. Both evidence inputs must come from a trusted
// owner snapshot. Never derive the LINE subject from a chat name or OA URL.
export function previewLegacyTerm({lineUserId, clients, staging, snapshot, confirmation, matching, now=Date.now()}) {
  if (!snapshot || !staging?.[0]?.fields || !Number.isFinite(now) || !Array.isArray(staging) || staging.length!==1 ||
      !Array.isArray(clients) || snapshot?.lineUserId!==lineUserId) return null;
  const context=projectOwnerMembershipContext({lineUserId,clients,staging,now});
  const fields=staging[0]?.fields;
  if ((matching && matching.lineUserId!==lineUserId) || !context || context.conflict || snapshot.sourceHash!==fields['Source Hash']) return null;
  const markers=[...fields['Current LINE Rename'].matchAll(/(?:^|[\s-])(SVIP|VIP|Black\s*Card)(?=$|[\s-])/gi)];
  if (markers.length) {
    if (markers.length!==1 || !fields['Current LINE Rename'].slice(0,markers[0].index).trim()) return null;
    const tier=markers[0][1].replace(/\s/g,'').toUpperCase();
    const bound=confirmation?.lineUserId===lineUserId && confirmation.sourceHash===snapshot.sourceHash &&
      confirmation.tier===tier && confirmation.verified===true;
    const term=bound ? specialTerm(tier,lineUserId,confirmation,matching,now) : null;
    return {qaOnly:true,source:'oa_owner_preview',world:'private',tier,access_verified:false,
      payment_available:false,offer:null,...(term??{state:'review',expiresAt:null,visibility:null})};
  }
  // A QA preview of the owner's old naming only. Live pages read the confirmed fields instead.
  const nickname=fields['Current LINE Rename'], start=draftFromLineRename(nickname).start;
  if (!start || context.expire_at) return null;
  const tags=snapshot.tags;
  if (typeof tags!=='string' || !/(?:^|\s)#client(?:\s|$)/i.test(tags) ||
      !/^\s*#\w+(?:\s+#\w+)*\s*$/.test(tags) || /#|\bx\d+\b/i.test(nickname)) return null;
  const p=legacy.parseCanonicalLineOfc({nickname,tags});
  const lite=/(?:^|\s)lite\s*\d/i.test(nickname);
  if (p.membership_status!=='member' || p.membership_tier!=='none' ||
      p.membership_package!==(lite?'standard_lite':'premium') ||
      p.client_level!==(lite?'standard':'premium') ||
      p.parse_warnings.some(w=>w!=='inferred_premium_from_member_signal')) return null;
  const dates=[...new Set(p.member_since_candidates.map(c=>c.member_since))].sort();
  const months=dates.filter(d=>/^\d{4}-\d{2}$/.test(d));
  const today=new Date(now+7*3600000).toISOString().slice(0,10);
  if (start>today || months.at(-1)!==start.slice(0,7) ||
      dates.some(d=>d.length===4 && !months.some(m=>m.startsWith(d)))) return null;
  const tier=lite?'Standard':'Premium';
  const end=confirmation?.expiresAt;
  if (confirmation && (confirmation.lineUserId!==lineUserId ||
      confirmation.sourceHash!==snapshot.sourceHash || confirmation.start!==start ||
      confirmation.tier!==tier || typeof end!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
      !Number.isFinite(Date.parse(end)) || new Date(end).toISOString().slice(0,10)!==end ||
      end<=start)) return null;
  return {qaOnly:true,source:'oa_owner_preview',world:'private',tier,
    firstTaggedMonth:months[0],renewalMonths:months.slice(1),start,
    ...(matching ? visibility(matching.earnedPoints) : {}),
    purchasedTag:p.has_purchased,expiresAt:end??null,state:!end?'review':today<=end?'active':'expired',
    access_verified:false,payment_available:false,offer:null};
}

// Ranking only, after existing Model and entitlement filters. No ledger mutations.
function visibility(earnedPoints,bonus=0,full=false) {
  if (!Number.isSafeInteger(earnedPoints) || earnedPoints<0) return {visibility:null};
  const score=earnedPoints+bonus;
  if (!Number.isSafeInteger(score)) return {visibility:null};
  return {earnedPoints,bonus,score,visibility:full?'Full':score>=5000?'Priority Matching':
    score>=2500?'EMs Matching':score>=1200?'GWs Matching':score>=500?'Expanded':'Basic'};
}
function day(value) {
  return typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
function plusSixMonths(date) {
  const [y,m,d]=date.split('-').map(Number);
  const last=new Date(Date.UTC(y,m+6,0)).getUTCDate();
  return new Date(Date.UTC(y,m+5,Math.min(d,last))).toISOString().slice(0,10);
}
function specialTerm(tier,subject,grant,input,now) {
  const today=new Date(now+7*3600000).toISOString().slice(0,10);
  if (!day(grant.start) || grant.start>today || input?.lineUserId!==subject) return null;
  // Black Card follows the existing contract. Chamber admission is always a separate owner decision.
  if (tier==='SVIP') return {state:'owner_review',room:'The Chamber',visibility:null,expiresAt:null};
  let end=grant.expiresAt;
  if (tier==='VIP') {
    if (input.historyComplete!==true || !Array.isArray(input.services)) return null;
    const jobs=new Map();
    for (const row of input.services) {
      if (!row || row.lineUserId!==subject) return null;
      if (row.kind==='membership' || row.kind==='tip') continue;
      if (row.kind!=='service' || typeof row.completed!=='boolean' || typeof row.verified!=='boolean') return null;
      if (!row.completed || !row.verified) continue;
      if (!Number.isSafeInteger(row.netSatang)) return null;
      if (row.netSatang<=0) continue;
      if (!day(row.serviceDay) || typeof row.jobId!=='string' || !row.jobId.trim() ||
          (jobs.has(row.jobId) && jobs.get(row.jobId)!==row.serviceDay)) return null;
      jobs.set(row.jobId,row.serviceDay);
    }
    end=plusSixMonths(grant.start);
    for (const date of [...jobs.values()].sort()) {
      if (date>today || date>end) break;
      if (date>=grant.start) end=plusSixMonths(date);
    }
  }
  if (!day(end) || end<grant.start) return null;
  const active=today<=end;
  const remaining=(Date.parse(end)-Date.parse(today))/86400000;
  const reminder=tier==='VIP' && [30,7].includes(remaining) ? remaining : null;
  return {state:active?'active':'expired',expiresAt:end,earlyPreview:active?['EMs','GWs']:[],
    room:active && tier==='BLACKCARD'?'The Black Room':null,reminderDays:reminder,
    ...visibility(input.earnedPoints,active && tier==='VIP'?1200:0,active && tier==='BLACKCARD')};
}

// QA only. The trusted fixture is scoped to the same opaque account as Home.
// A receipt or a deposit alone does not prove completion of a service.
export async function vipNotice(env,key,now,write=false) {
  if (env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true'||
      env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||!/^([a-f0-9]{64})$/.test(key)) return null;
  const store=env.QA_STORAGE;
  const root='kenji-cta/home/v1/'+key+'/';
  const obj=await store.get(root+'vip.json');
  if (!obj || !obj.etag || obj.size>65536) return null;
  const v=await obj.json();
  const today=new Date(now+25200000).toISOString().slice(0,10);
  if (v.environment!=='isolated-qa'||v.synthetic!==true||v.accountKey!==key||
      v.completeThrough!==today||v.grant?.tier!=='VIP'||v.grant.verified!==true||
      v.grant.accountKey!==key||v.grant.active!==true) return null;
  const t=specialTerm('VIP',key,v.grant,v.matching,now);
  if (!t?.reminderDays) return null;
  const id=root+'notifications/vip/'+t.expiresAt+'-'+t.reminderDays+'.json';
  const notice={day:today,end:t.expiresAt,days:t.reminderDays};
  if (write) {
    await store.put(id,JSON.stringify(notice),{onlyIf:new Headers({'If-None-Match':'*'})});
  }
  const saved=await store.get(id);
  if (!saved || JSON.stringify(await saved.json())!==JSON.stringify(notice)) return null;
  return notice;
}

export async function syncVipNotices(env,keys,now) {
  if (env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||keys.length!==2||
      keys[0]===keys[1]) return;
  await Promise.all(keys.map(key=>vipNotice(env,key,now,true)));
}

export function composeVipNotices(modules) {
  const entry='entry3250.mjs',home='home-grants.mjs';
  let a=modules[entry],b=modules[home];
  const hash=s=>createHash('sha256').update(s||'').digest('hex');
  if(hash(a)!=='93f152a63eb824371591411dd13ddd6e11c9b914cbf3ba376bb59099d716ae57'||
     hash(b)!=='f6d1072981d6d77a9f2f3f73d33db0c6c98276b277187dd772bdc95c3881688b')
    throw Error('Unexpected QA Home or schedule');
  function edit(s,from,to){
    if(s.split(from).length!==2)throw Error('Unexpected VIP anchor');
    return s.replace(from,()=>to);
  }
  a="import {syncVipNotices} from './home-grants.mjs';\n"+
    "import {qaCustomerLinks as vipLinks,subjectDigest as vipDigest} from './private-handoff/customer-identity.mjs';\n"+
    edit(a,'await syncPointsJournal(env);',`await syncPointsJournal(env);
    if(env.QA_ENABLED==='true' && env.PRIVATE_HANDOFF_QA==='true') {
      const links=vipLinks(env);
      if(links.length===2 && links[0][1]==='qa-private-line-fixture' && links[1][1]==='qa-private-line-second-fixture') {
        const keys=await Promise.all(links.map(async ([s])=>vipDigest('kenji-cta/checkout/v2:'+await vipDigest(s))));
        await syncVipNotices(env,keys,Date.now());
      }
    }`);
  b=edit(b,'return Response.json({ok:true,world,rows},{headers});',`const vip=world==='private' && rows.length ? await vipNotice(env,account.accountKey,Date.now()).catch(()=>null) : null;
    return Response.json({ok:true,world,rows,...(vip?{vip}:{})},{headers});`);
  b=edit(b,'rt.qaHome=data.rows.map',`rt.vipReminder=world==='private' && [7,30].includes(data.vip?.days) ?
      'VIP จะหมดอายุใน '+data.vip.days+' วัน ('+dates.format(new Date(data.vip.end))+') หากไม่ได้ใช้บริการ โบนัส 1,200 คะแนนจะหมดพร้อมสิทธิ์ VIP โดยคะแนนสะสมเดิมยังอยู่' : '';
    rt.qaHome=data.rows.map`);
  b=edit(b,"async function readHome(rt,m){","async function readHome(rt,m){\n  rt.vipReminder='';");
  b=edit(b,"(cards||(rt.qaReadError?",`(sig()&&rt.vipReminder?'<p class="quiet-meta" role="status" style="color:#ffe2a9;background:#211e19;padding:14px;display:block">QA · จำลองการแจ้งเตือน · '+esc(rt.vipReminder)+'</p>':'')+
        (cards||(rt.qaReadError?`);
  b+='\n'+[visibility,day,plusSixMonths,specialTerm,vipNotice].map(fn=>fn.toString()).join('\n')+
    '\nexport '+syncVipNotices.toString()+'\n';
  return {[entry]:a,[home]:b};
}
