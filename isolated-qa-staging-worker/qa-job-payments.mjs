import {registryForOwner} from './qa-job-register.mjs';
import {fixtureForJob} from './qa-job-ledger.mjs';
import {readCreditSession,sessionCreditIdentity} from '../payments-worker/double-moment-balance.js';
import {readVerifiedSessionBalance} from '../payments-worker/verified-session-balance.js';
import {projectJob} from '../shared/create-job-payment-view.mjs';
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

const check=value=>{if(!value)throw Error('job_payment_review')};
async function project(job,env,signal,readRegistered) {
  signal.throwIfAborted();
  const simulated=Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1');
  if(simulated)env=await fixtureForJob(env,job);
  const registered=readRegistered?await readRegistered(job.session_id):null;
  const db=registered?null:ledger(env,signal);
  const session=registered?registered.session:await readCreditSession(db,job.session_id);
  signal.throwIfAborted();
  const identity=sessionCreditIdentity(session);
  check(identity.client_record_id===env.QA_MODELING_CLIENT_RECORD_ID);
  check(identity.session_id===job.session_id);
  const summary=registered?registered.summary:await readVerifiedSessionBalance(db,session);
  return projectJob(session,summary,simulated);
}

const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
const pending='<p>กำลังตรวจสอบเอกสารงานและยอดชำระ กรุณารอก่อนโอนเพิ่มครับ</p>';
function details(item,index) {
  if(!item)return '<details><summary>งานที่ '+index+' · รอตรวจสอบ</summary>'+pending+'</details>';
  const {date,total,deposit,paid,credit,received,left}=item;
  const status=left===0?'ชำระครบแล้ว':received?'ยืนยันมัดจำแล้ว':'รอตรวจสอบยอดมัดจำ';
  const rows=[['ราคาตามเอกสารงาน',total],['มัดจำตามเอกสาร',deposit],['มัดจำที่ยืนยันแล้ว',received],
    ['ชำระแล้วรวมมัดจำ',paid],['เครดิตที่ใช้',credit],['คงเหลือตามยอดที่ยืนยัน',left]];
  if(item.history.length)rows.splice(3,0,...item.history.map(r=>[r.date+(r.stage==='deposit'?' · รับมัดจำจำลอง':' · รับส่วนที่เหลือจำลอง'),r.amount]));
  if(credit)rows.splice(-1,0,['ในจำนวนนี้เป็นเครดิตซื้อ',item.creditPaid],['ในจำนวนนี้เป็นเครดิตโบนัส',item.creditBonus]);
  return '<details><summary>งานที่ '+index+' · '+date+' · '+status+'</summary><div class="receipt-detail">'+
    rows.map(([label,n])=>'<p>'+label+' <strong>'+money(n)+'</strong></p>').join('')+
    (left?'<p>หากแจ้งโอนแล้ว กรุณารอตรวจยอด ไม่ต้องโอนซ้ำครับ</p>':'')+'</div></details>';
}

export async function jobPaymentSection(request,env,subject) {
  const url=new URL(request.url);
  if(env.QA_JOB_REVIEW_ENABLED!=='true'||request.method!=='GET'||
     url.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||
     url.pathname!=='/qa/kenji-cta/resume/member/payments'||url.search||
     !subject||subject!==env.QA_LINE_SUBJECT)return '';
  const section=body=>'<section class="flow content" aria-label="ยอดงานจอง"><h2>ยอดงานจอง</h2>'+(Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1')?'<p><strong>ข้อมูลจำลองสำหรับ QA เท่านั้น · ไม่ต้องโอนเงินจริง</strong></p>':'')+body+'</section>';
  try{
    const signal=AbortSignal.timeout(4500);
    const jobs=await ownedJobs(env,subject,signal);
    if(!jobs.length)return section('<p>ยังไม่มีเอกสารงานครับ</p>');
    const load=async()=>{
      const items=[];
      const mode=env.QA_JOB_SOURCE;
      check(mode==='registry'||(mode===undefined&&Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1')));
      const reader=mode==='registry'?await registryForOwner(env,subject,signal):null;
      for(let i=0;i<jobs.length;i+=3) {
        signal.throwIfAborted();
        const batch=jobs.slice(i,i+3).map(job=>project(job,env,signal,reader).catch(()=>null));
        items.push(...await Promise.all(batch));
      }
      const seen=new Set(), conflicts=new Set();
      for(const item of items)for(const key of item?.keys||[]){
        if(seen.has(key))conflicts.add(key);
        seen.add(key);
      }
      return section(items.map((item,i)=>details(item?.keys.some(k=>conflicts.has(k))?null:item,i+1)).join(''));
    };
    signal.throwIfAborted();
    return await Promise.race([load(),new Promise(resolve=>{
      signal.addEventListener('abort',()=>resolve(section(pending)),{once:true});
    })]);
  }catch{return section(pending)}
}
