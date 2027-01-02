import {observeCreditB} from './payment-evidence.mjs';
import {trialFor,jobTrialPage} from './qa-job-slip-trial.mjs';
import {legacyPanel} from './pr3550/qa.mjs';
import {fixtureForJob,reviewSet,trialOwner,trialLedger} from './qa-job-ledger.mjs';
import {readCreditSession,sessionCreditIdentity} from './qa-credit-read.mjs';
import {readVerifiedSessionBalance} from './qa-verified-read.mjs';
import {sessionBalanceView} from './qa-session-view.mjs';
import {ownedJobs} from './qa-kenji-job-reader.mjs';

// Only a dedicated staging transport can perform reads. No global fetch,
// production defaults or submission/activation endpoints.
function ledger(env,signal) {
  const {QA_JOB_AIRTABLE_HTTP:http,QA_JOB_BASE_ID:base,QA_JOB_SESSIONS:jobs,QA_JOB_PAYMENTS:payments,
    QA_JOB_READER_KEY:key,QA_JOB_CREDITS:credits}=env;
  if (!http?.fetch || !credits?.readBalance || !key || !/^app\w{14}$/.test(base) || jobs===payments ||
      ![jobs,payments].every(t=>/^tbl\w{14}$/.test(t))) throw Error('qa_ledger_unavailable');
  const paths=[jobs,payments].map(t=>'/v0/'+base+'/'+t);
  return {
    AIRTABLE_BASE_ID:base,AIRTABLE_TABLE_SESSIONS:jobs,AIRTABLE_TABLE_PAYMENTS:payments,
    AIRTABLE_API_KEY:key,AIRTABLE_HTTP:{async fetch(req) {
      const url=new URL(req.url);
      if(req.method!=='GET'||url.origin!=='https://api.airtable.com'||!paths.includes(url.pathname))
        throw Error('qa_read_only');
      const response=await http.fetch(new Request(req,{signal,redirect:'manual'}));
      if(!response.ok||response.redirected)throw Error('qa_ledger_read_failed');
      return response;
    }},
    DOUBLE_MOMENT_CREDIT_READER:session=>credits.readBalance(sessionCreditIdentity(session))
  };
}

const cents=n=>{
  if(typeof n!=='number'||!Number.isSafeInteger(Math.round(n*100))||n<0||
     Math.abs(n*100-Math.round(n*100))>0.00001)throw Error('invalid_amount');
  return Math.round(n*100);
};
const check=value=>{if(!value)throw Error('job_payment_review')};

function documentTerms(fields) {
  // Same server-authored snapshot as canonical-confirm-link. Never use free text,
  // a template date, the chat, an estimated rate or a new deposit percentage.
  const notes=[fields.fldEcDkF7CH9VixWM,fields.fldwl9Gs5tYlXG5ls].filter(Boolean);
  check(notes.length>0 && new Set(notes).size===1 && !notes[0].includes('[MMD_JOB_HOLD_V1]'));
  const marker='[SIGIL Pricing v1] ';
  const lines=notes[0].split(/\r?\n/).filter(l=>l.startsWith(marker));
  check(lines.length===1);
  const price=JSON.parse(lines[0].slice(marker.length));
  check(price.deposit_policy==='private_model_v1' && price.deposit_below_minimum===false);
  const total=cents(price.net_price_thb), deposit=cents(price.deposit_due_thb);
  check(total>0 && total===cents(fields.fldhwC79ndbnEXSZz) && deposit>0 && deposit<=total);
  return {total,deposit};
}

async function project(job,env,signal,data) {
  signal.throwIfAborted();
  const simulated=Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1');
  if(simulated)env=await fixtureForJob(env,job,data);
  return projectBalance(job,env,signal,simulated);
}

async function projectBalance(job,env,signal,simulated){
  const db=ledger(env,signal);
  const session=await readCreditSession(db,job.session_id);
  signal.throwIfAborted();
  const identity=sessionCreditIdentity(session);
  check(identity.client_record_id===env.QA_MODELING_CLIENT_RECORD_ID);
  const f=session.fields, terms=documentTerms(f);
  const ref=f.fldojgjSQLaO0uQLX;
  const date=f.fldpnqoIsUMfN7y3c;
  check(typeof date==='string' && new Date(date).toISOString().slice(0,10)===date);
  check(typeof ref==='string' && ref.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.fldpnqoIsUMfN7y3c));
  const summary=await readVerifiedSessionBalance(db,session);
  const view=sessionBalanceView(summary,job.session_id);
  check(cents(view.total_amount_thb)===terms.total && view.overpaid_amount_thb===0);
  const deposits=summary.records.filter(p=>p.stage==='deposit');
  check(deposits.length===1 && deposits[0].ref===ref && cents(deposits[0].amount)===terms.deposit);
  for(const p of summary.records){
    check(['deposit','final'].includes(p.stage) && !p.reversed);
    const owners=p.record.fields.fldcrLuJijj7xr0y8;
    check(Array.isArray(owners)&&owners.length===1&&owners[0]===identity.client_record_id);
  }
  check(summary.records.every(p=>p.verified || (p.status==='pending' && p.verification==='pending_review')));
  check(summary.records.length<=2);
  const paid=cents(view.verified_paid_thb),credit=cents(view.credit_applied_thb);
  const received=cents(view.verified_deposit_thb),left=cents(view.remaining_amount_thb);
  check(received===0||received===terms.deposit);
  check(received>0||(!paid&&!credit&&summary.records.length===1));
  const final=summary.records.find(p=>p.stage==='final');
  if(final)check(final.verified?left===0:cents(final.amount)===left);
  const history=simulated?summary.records.filter(p=>p.verified).map(p=>({
    date:p.record.fields.qaDate,stage:p.stage,amount:cents(p.amount)
  })):[];
  let review;
  if(simulated) {
    const bill=summary.records.find(p=>!p.verified);
    const {id,hasProof}=env.QA_REVIEW_JOB;
    check(left===0 ? !bill : bill && bill.stage===(received?'final':'deposit') &&
      cents(bill.amount)===(received?left:terms.deposit) && !bill.transaction &&
      bill.intent===(hasProof?'pending_review':'pending_confirmation'));
    review={id,hasProof,due:bill && !hasProof ? cents(bill.amount) : 0};
  }
  return {review,history,creditPaid:cents(view.paid_credit_thb),creditBonus:cents(view.bonus_credit_thb),date:f.fldpnqoIsUMfN7y3c,total:terms.total,deposit:terms.deposit,paid,credit,received,left};
}

const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
const pending='<p>กำลังตรวจสอบเอกสารงานและยอดชำระ กรุณารอก่อนโอนเพิ่มครับ</p>';
function details(item,index) {
  if(!item)return '<details><summary>งานที่ '+index+' · รอตรวจสอบ</summary>'+pending+'</details>';
  const {date,total,deposit,paid,credit,received,left}=item;
  const status=left===0?'ชำระครบแล้ว':item.review?.hasProof?'ส่งสลิปแล้ว · รอตรวจสอบ · ไม่ต้องโอนซ้ำ':
    received?'ยืนยันมัดจำแล้ว':item.review?'ยังไม่ชำระมัดจำ':'รอตรวจสอบยอดมัดจำ';
  const rows=[['ราคาตามเอกสารงาน',total],['มัดจำตามเอกสาร',deposit],['มัดจำที่ยืนยันแล้ว',received],
    ['ชำระแล้วรวมมัดจำ',paid],['เครดิตที่ใช้',credit],['คงเหลือตามยอดที่ยืนยัน',left]];
  if(item.history.length)rows.splice(3,0,...item.history.map(r=>[r.date+(r.stage==='deposit'?' · รับมัดจำจำลอง':' · รับส่วนที่เหลือจำลอง'),r.amount]));
  if(credit)rows.splice(-1,0,['ในจำนวนนี้เป็นเครดิตซื้อ',item.creditPaid],['ในจำนวนนี้เป็นเครดิตโบนัส',item.creditBonus]);
  if(item.review?.due)rows.push([received?'ยอดเรียกเก็บส่วนที่เหลือจำลอง':'ยอดเรียกเก็บมัดจำจำลอง',item.review.due]);
  return '<details><summary>'+(item.review?.id||'งานที่ '+index)+' · '+date+' · '+status+'</summary><div class="receipt-detail">'+
    rows.map(([label,n])=>'<p>'+label+' <strong>'+money(n)+'</strong></p>').join('')+
    (item.trialLink?'<p><a class="promotion-link" href="'+item.trialLink+'">'+item.trialLabel+' ↗</a></p>':'')+
    (left&&!item.trialConfirmed?'<p>หากแจ้งโอนแล้ว กรุณารอตรวจยอด ไม่ต้องโอนซ้ำครับ</p>':'')+'</div></details>';
}

export async function jobPaymentSection(request,env,subject) {
  const url=new URL(request.url);
  if(env.QA_JOB_REVIEW_ENABLED!=='true'||request.method!=='GET'||
     url.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||
     url.pathname!=='/qa/kenji-cta/resume/member/payments'||url.search||
     !subject||!trialOwner(env,subject))return '';
  const section=body=>'<section class="flow content" aria-label="ยอดงานจอง"><h2>ยอดงานจอง</h2>'+(Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1')?'<p><strong>ข้อมูลจำลองสำหรับ QA เท่านั้น · ไม่ต้องโอนเงินจริง</strong></p>':'')+body+'</section>';
  try{
    const signal=AbortSignal.timeout(4500);
    const trial=await loadTrial(env,subject,signal);
    const panel=section(details(trial.view,1));
    if(subject!==env.QA_LINE_SUBJECT)return panel;
    const owned=await ownedJobs(env,subject,signal);
    if(!owned.length)return panel;
    const {jobs,data}=Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1')
      ? await reviewSet(env,owned) : {jobs:owned};
    const load=async()=>{
      const items=[];
      for(let i=0;i<jobs.length;i+=3) {
        signal.throwIfAborted();
        const batch=jobs.slice(i,i+3).map(async job=>{
          try {
            const item=await project(job,env,signal,data);
            return item.review?.id==='QA-A'?{...item,review:{...item.review,id:'ประวัติ A',due:0}}:item;
          } catch {return null}
        });
        items.push(...await Promise.all(batch));
      }
      const previous=panel+section(items.filter(item=>item?.review?.id!=='QA-C').map((item,i)=>details(item,i+1)).join(''));
      if (!env.QA_JOB_FIXTURE_LEDGER_V1) return previous;
      let result;
      try {result=(await legacyPanel(env,subject))+previous;} catch {result=section(pending)+previous;}
      signal.throwIfAborted();
      await observeCreditB(env,subject,items);
      return result;
    };
    signal.throwIfAborted();
    return await Promise.race([load(),new Promise(resolve=>{
      signal.addEventListener('abort',()=>resolve(section(pending)),{once:true});
    })]);
  }catch{return section(pending)}
}

async function loadTrial(env,subject,signal){
  const {job,db,data}=await trialLedger(env,subject,signal);
  let item;
  try{item=await projectBalance(job,db,signal,true)}
  catch{throw Error('qa_balance_check')}
  return trialFor(env,subject,item,data);
}

export function jobTrialResponse(request,env,account,page) {
  return jobTrialPage(request,env,account,async (id,subject)=>{
    const trial=await loadTrial(env,subject,AbortSignal.timeout(4500));
    check(trial.slip.job===id);
    return trial;
  },page);
}
