import {prepareHistoryPolicy} from './qa-member-activity.mjs';
import {privateBookingQa} from './private-handoff/worker.mjs';
import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
const pick=(lang,th,en,zh)=>({th,en,zh})[lang];
const labels={pending:['รอดำเนินการ','pending','待处理'],offered:['รอยืนยันนัด','awaiting confirmation','待确认'],confirmed:['ยืนยันนัดแล้ว','confirmed','已确认'],cancelled:['ยกเลิกแล้ว','cancelled','已取消'],completed:['ใช้บริการแล้ว','completed','已完成']};
const day=(date,lang)=>new Intl.DateTimeFormat({th:'th-TH',en:'en-GB',zh:'zh-CN'}[lang],{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(date);
export async function qaRequests(r,e,a,lang){
 const policy=await prepareHistoryPolicy(r,e);
 if(policy?.privateAllowed!==true||e.PRIVATE_HANDOFF_QA!=='true')throw Error('policy');
 const id=qaCustomerLinks(e).find(([s])=>s===a.subject)?.[1];
 if(!id||id!==(a.standard?'qa-private-line-fixture':'qa-private-line-second-fixture'))throw Error('scope');
 const signal=AbortSignal.timeout(9000);
 const view=privateBookingQa({store:e.QA_STORAGE,historySignal:signal,authorize:()=>({id,role:'customer',privateAllowed:policy.privateAllowed})});
 const res=await view(new Request('https://qa.internal/qa/private-booking/my-jobs'));
 if(!res.ok)throw Error('read');
 const {jobs,pending}=await res.json();
 if(!Array.isArray(jobs)||!Array.isArray(pending))throw Error('incomplete');
 const rows=[...jobs,...pending.map(x=>({...x,status:'pending'}))];
 if(!rows.length)return pick(lang,'ยังไม่พบคำขอในระบบทดสอบครับ','No QA requests found.','没有测试请求。');
 if(rows.length>60||new Set(rows.map(x=>x.booking_ref)).size!==rows.length)throw Error('ambiguous');
 // QA booking records are insert-only. Never sort by reference or by the time a job changed.
 for(let i=0;i<rows.length;i+=4){
  signal.throwIfAborted();
  await Promise.all(rows.slice(i,i+4).map(async x=>{
   if(!/^privateqa_[a-f0-9]{64}$/.test(x.booking_ref)||!Object.hasOwn(labels,x.status))throw Error('shape');
   const record=await e.QA_STORAGE.get('private-qa/v1/booking/'+x.booking_ref);
   const b=await record.json();
   if(b.ref!==x.booking_ref||b.clientId!==id||b.lane!=='private'||!Number.isFinite(record.uploaded?.getTime()))throw Error('owner');
   x.at=record.uploaded;
  }));
 }
 rows.sort((a,b)=>b.at-a.at);
 const recent=rows.slice(0,3).map(x=>day(x.at,lang)+' · '+pick(lang,...labels[x.status])).join(' / ');
 return pick(lang,'พบ '+rows.length+' คำขอ เรียงจากใหม่สุด (เวลาไทย) ','Found '+rows.length+' requests, newest first (Bangkok) ','共 '+rows.length+' 条，最新在前（曼谷） ')+recent;
}
export async function displaySvip(r,e,a,p){
 const v=await e.QA_STANDARD_READER.readKenjiHistory(a.subject,a.premiumSubject,'svip-status').catch(()=>null);
 if(v?.source!=='verified_registry'||v.tier!=='SVIP'||v.state!=='active'||!/^\d{4}-\d\d-\d\d$/.test(v.expiresAt)||
    v.expiresAt<new Date(Date.now()+25200000).toISOString().slice(0,10))return p;
 const current=await verifiedHomeAccount(r,e);
 if(!current||current.subject!==a.subject||current.accountKey!==a.accountKey)return {error:403};
 const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(v.expiresAt));
 return {...p,registry:{...v,date},summary:'ทะเบียนสมาชิกจริง · SVIP · ใช้งานอยู่ถึง '+date+' | '+p.summary};
}
export async function registry(e,a,p){
 if(p.registry?.source==='verified_registry'&&p.registry.tier==='SVIP')return 'SVIP';
 if(p.lane==='private'&&p.source==='verified_qa_membership')return 'Premium';
 const reader=e.QA_STANDARD_READER;
 const [privateTier,curated]=await Promise.all([reader.readStandard(a.subject,a.premiumSubject),reader.readCuratedMembership(a.subject,a.premiumSubject)]);
 const active=m=>m?.state==='active'&&!m.simulated&&!m.reviewRequired&&/^\d{4}-\d\d-\d\d$/.test(m.expiresAt)&&m.expiresAt>=new Date(Date.now()+25200000).toISOString().slice(0,10);
 if(!privateTier&&active(curated)&&curated.actual_access==='granted'&&['MMD Member','Elite'].includes(curated.tier))return 'Curated';
 // Standard and directory flags are not a grant of Private access.
 return null;
}
export async function answer(r,e,a,p,topic,lang,cards=[]){
 if(!a||!a.subject||!a.accountKey||!p.summary||!p.qaOnly)throw Error('missing session');
 const tier=topic==='status'?null:await registry(e,a,p).catch(()=>null);
 const real=pick(lang,'ทะเบียนสมาชิกจริง · ','Member registry · ','真实会员 · ');
 const unknown=pick(lang,'ยังยืนยันสิทธิ์ SĪGIL Private จากทะเบียนไม่ได้ครับ ให้เปิด MY MMD → ดูสถานะสมาชิก เพื่อตรวจสิทธิ์ ระดับที่ใช้ทดสอบไม่ยืนยันสิทธิ์จริง','SĪGIL Private access is unverified. Check MY MMD → Membership status. QA data does not grant access.','未能确认 SĪGIL Private 权益，请在 MY MMD 查看会员状态。测试数据不授予权益。');
 let text;
 if(topic==='private'){
  text=real+(tier==='SVIP'?pick(lang,'สมาชิก SĪGIL Private ระดับ SVIP ใช้งานอยู่ถึง '+p.registry.date+' ครับ สิทธิ์เฉพาะบริการต้องตรวจรายชื่อที่ได้รับอนุญาตแยกอีกครั้งครับ','Active SĪGIL Private SVIP until '+p.registry.expiresAt+'. Protected services require separate approval.','SĪGIL Private SVIP 有效至 '+p.registry.expiresAt+'，受限服务需另行核实。'):tier==='Premium'?pick(lang,'ตรวจพบสิทธิ์ SĪGIL Private ระดับ Premium ที่ใช้งานอยู่ครับ','Active SĪGIL Private Premium verified.','已确认 SĪGIL Private Premium 有效。'):tier==='Curated'?pick(lang,'ยืนยัน Curated ได้ แต่ยังไม่พบการยืนยันสิทธิ์ SĪGIL Private ครับ ตรวจได้ที่ MY MMD → ดูสถานะสมาชิก','Curated verified. Check SĪGIL Private separately in MY MMD → Membership status.','已确认 Curated。请在 MY MMD 查看 Private 权益。'):unknown);
 }else if(topic==='history'){
  if(tier){
   const result=await e.QA_STANDARD_READER.readKenjiHistory(a.subject,a.premiumSubject,tier==='SVIP'?'svip-history':'history').catch(()=>null);
   if(result?.kind==='no_linked_jobs'){
     text=real+pick(lang,'ไม่พบงานหรือการจองที่เชื่อมกับบัญชีนี้ครับ','No linked jobs or bookings found.','未找到关联订单或预约。');
     if(result.reviews)text+=pick(lang,' มีข้อมูลเก่าในส่วนตรวจสอบประวัติ จึงยังสรุปประวัติทั้งหมดไม่ได้ครับ',' Historical reviews are separate from confirmed bookings.',' 历史审核记录不等于已确认预约。');
     if(tier==='SVIP' && Array.isArray(result.pendingReceipts)){
       const lines=[];
       for(const g of result.pendingReceipts){
         if(g.state!=='pending_receipt'||!/^\d{4}-\d{2}-\d{2}$/.test(g.date)||!g.slips?.length)continue;
         if(!Array.isArray(g.slips)||g.slips.some(s=>!['deposit','balance'].includes(s?.role)||!Number.isSafeInteger(s.amount)||s.amount<=0))continue;
         cards.push({date:g.date,slips:g.slips.map(({role,amount})=>({role,amount}))});
         const money=n=>n.toLocaleString('en-US');
         const parts=g.slips.map(s=>(s.role==='deposit'?pick(lang,'มัดจำ','Deposit','订金'):pick(lang,'ยอดคงเหลือ','Balance','尾款'))+' '+money(s.amount));
         const total=parts.length>1?' · '+pick(lang,'รวม','Total','合计')+' '+money(g.slips.reduce((sum,s)=>sum+s.amount,0)):'';
         lines.push(g.date+' · '+parts.join(' + ')+total);
       }
       if(lines.length)text=real+pick(lang,'ประวัติการจองจากสลิป · รอตรวจรับเงิน (บาท)','Booking slips · Receipt pending verification (THB)','预约凭证 · 待核实到账（泰铢）')+'\n'+lines.join('\n')+'\n'+pick(lang,'ยังไม่ยืนยันการรับเงินหรือจบงานครับ','Receipt and service completion are unconfirmed.','尚未确认收款或服务完成。');
     }
   }
   else if(result?.kind==='jobs'&&result.items?.length)text=real+pick(lang,'คำขอล่าสุดก่อน (เวลาสร้างในไทย) ','Newest requests (Bangkok time) ','最新请求（曼谷） ')+result.items.map(x=>day(new Date(x.at),lang)+' · '+pick(lang,...labels[x.status])).join(' / ');
   else if(result?.kind==='services'&&result.completed?.length)text=real+pick(lang,'ยังยืนยันคำขอล่าสุดไม่ได้ วันที่ใช้บริการเสร็จแล้ว ','Latest request unverified. Completed services ','最新请求未确认，已完成服务 ')+result.completed.join(', ');
  }
  text=(text||real+pick(lang,'ยังยืนยันประวัติคำขอจริงไม่ได้ครับ','Real request history is unverified.','真实请求记录尚未确认。'));
 }else text=p.summary;
 const current=await verifiedHomeAccount(r,e);
 if(!current||current.subject!==a.subject||current.accountKey!==a.accountKey)throw Error('session changed');
 return text;
}
