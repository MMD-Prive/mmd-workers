import {hasPaymentReport} from './kenji-oa-membership.mjs';
import {readPaymentContinuity} from './kenji-line-continuity-runtime.mjs';

const root='https://member-pages-worker.internal/__internal/kenji/owned-jobs';
const headers={'x-mmd-internal-call':'true','x-mmd-service-binding':'member-dashboard-chat-worker'};
const pending='<p>กำลังตรวจสอบเอกสารงานและยอดชำระ กรุณารอก่อนโอนเพิ่มครับ</p>';

export async function canReviewJobs(env,subject){
  if(!env.MEMBER_PAGES_WORKER?.fetch||!/^U[0-9a-f]{32}$/i.test(subject))return false;
  try{
    const r=await env.MEMBER_PAGES_WORKER.fetch(new Request(root,{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(7000),
      headers:{...headers,'content-type':'application/json'},body:JSON.stringify({line_user_id:subject})
    }));
    const result=r.ok&&!r.redirected&&await r.json();
    return result?.ok===true&&result.history===true;
  }catch{return false;}
}

async function clearForPayment(env,conversation) {
  const current=await readPaymentContinuity(env,conversation);
  return !!current && !current.matrix.handoff_required && !hasPaymentReport(current,Date.now());
}

function details(row,i,clear){
  if(!row)return pending;
  const {job,date,total,deposit,paid,received,credit,creditPaid,creditBonus,left,action}=row;
  const legacy=row.receiptOnly===true;
  if(!legacy&&(typeof job!=='string'||!/^[-_a-zA-Z0-9]{1,120}$/.test(job)))return pending;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof date!=='string'||
    ![total,deposit,paid,received,credit,creditPaid,creditBonus,left].every(n=>Number.isSafeInteger(n)&&n>=0)||
    !deposit||deposit>total||received>paid||received>deposit||creditPaid+creditBonus!==credit||
    total-paid-credit!==left)return pending;
  const values=[['ราคาตามเอกสารงาน',total],['มัดจำตามเอกสาร',deposit],['มัดจำที่ยืนยันแล้ว',received],
    ['ชำระแล้วรวมมัดจำ',paid],['เครดิตที่ใช้',credit]];
  if(credit)values.push(['เครดิตซื้อ',creditPaid],['เครดิตโบนัส',creditBonus]);
  values.push([legacy&&left?'ส่วนต่างตามเอกสาร':'คงเหลือตามยอดที่ยืนยัน',left]);
  const depositDue=received===0 && !paid && !credit;
  const canPay=clear && row.receiptOnly===false && !row.sessionPending && left>0 && action?.state==='due' &&
    typeof action.key==='string' && /^[a-f0-9]{64}$/.test(action.key) &&
    (depositDue ? action.stage==='deposit' && action.amount===deposit && deposit<=left :
      received===deposit && action.stage==='final' && action.amount===left);
  const label=depositDue?'ชำระมัดจำ':'ชำระยอดคงเหลือ';
  let notice=left?'หากส่งสลิปแล้ว กรุณารอผลตรวจ ไม่ต้องโอนซ้ำครับ':'';
  if(legacy){
    const context=row.sessionPending?'งานยังรอยืนยัน':'ประวัติรับเงินเท่านั้น';
    notice=left?context+' · กรุณาตรวจสอบสถานะงานกับเปอร์ก่อนโอนเพิ่มครับ':'ชำระครบแล้ว ไม่ต้องโอนเพิ่มครับ';
  }
  const jobNumber=legacy?'':'เลขงาน '+job+' · ';
  const status=left===0?'ชำระครบแล้ว':legacy?(received?'ยืนยันมัดจำแล้ว':'รอตรวจสอบยอดมัดจำ'):canPay?label:
    action?.state==='waiting'?'ยังไม่ถึงกำหนดชำระ':'กำลังตรวจสอบยอด';
  const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
  const button=canPay?'<form method="post" action="/my-mmd/payments?view=job_history">'+
    '<button style="width:100%;padding:14px;border:0;border-radius:10px;background:#f4d49a;color:#261920;font:inherit;font-weight:600" name="selection" value="'+action.key+'">'+
    label+' '+money(action.amount)+'</button></form>':'';
  return '<details name="booking" style="border-top:1px solid #695746;padding:16px 0">'+
    '<summary style="cursor:pointer;overflow-wrap:anywhere">งานที่ '+(i+1)+' · '+jobNumber+date+' · '+status+'</summary>'+
    values.map(([label,n])=>'<p>'+label+' <strong>'+money(n)+'</strong></p>').join('')+
    (notice?'<p>'+notice+'</p>':'')+button+'</details>';
}

export async function jobPanel(request,env){
  const url=new URL(request.url);
  if(!['https://mmdbkk.com','https://www.mmdbkk.com'].includes(url.origin)||
    !/^\/my-mmd\/payments\/?$/.test(url.pathname)||url.search||request.method!=='GET'||
    request.headers.get('sec-fetch-site')==='cross-site'||!request.headers.has('cookie')||
    !env.MEMBER_PAGES_WORKER?.fetch)return '';
  let body=pending;
  try{
    const response=await env.MEMBER_PAGES_WORKER.fetch(new Request(root+'/history',{
      headers:{...headers,cookie:request.headers.get('cookie')},redirect:'manual',signal:AbortSignal.timeout(7200)
    }));
    if(response.status===401)return '';
    const result=response.ok&&!response.redirected&&await response.json();
    if(result?.ok===true&&Array.isArray(result.items)){
      if(!result.items.length)return '';
      const clear=result.items.some(r=>r?.receiptOnly===false&&!r.sessionPending&&r.action?.state==='due') && await clearForPayment(env,result.conversation);
      body=(clear&&result.items.length>1?'<p>เลือกเลขงานที่ต้องการ แล้วตรวจยอดก่อนชำระครับ</p>':'')+
        result.items.map((row,i)=>details(row,i,clear)).join('');
    }
  }catch{}
  return '<section aria-label="ยอดงานจอง" style="background:#191714;color:#f8edda;padding:20px;font:17px/1.65 system-ui"><h2>ยอดงานจอง</h2>'+body+'</section>';
}

// No public job/ref/amount parameters. A stale page always requires a fresh
// owner, matching selection, live ledger, active checkout and a clear LINE history.
export async function continueJob(request,env) {
  const url=new URL(request.url);
  const secure={'cache-control':'private, no-store','referrer-policy':'no-referrer'};
  const hold=()=>new Response('กำลังตรวจสอบรายการ กรุณาเปิดรายการเดิมอีกครั้ง หากโอนแล้วไม่ต้องโอนซ้ำครับ',
    {status:409,headers:{...secure,'content-type':'text/plain;charset=utf-8'}});
  if (!['https://mmdbkk.com','https://www.mmdbkk.com'].includes(url.origin) ||
      url.pathname!=='/my-mmd/payments'||url.search!=='?view=job_history'||request.method!=='POST'||
      request.headers.get('origin')!==url.origin||!request.headers.has('cookie')||
      (request.headers.get('sec-fetch-site')||'same-origin')!=='same-origin'||
      request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||
      Number(request.headers.get('content-length'))>90)return hold();
  try {
    const body=await request.arrayBuffer();
    if(body.byteLength!==74)return hold(); // "selection=" followed by 64 hex digits
    const selection=/^selection=([a-f0-9]{64})$/.exec(new TextDecoder().decode(body))?.[1];
    if (!selection) return hold();
    const response=await env.MEMBER_PAGES_WORKER.fetch(new Request(root+'/continue',{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(7200),
      headers:{...headers,'content-type':'application/json',cookie:request.headers.get('cookie')},
      body:JSON.stringify({selection})
    }));
    const result=response.ok&&!response.redirected&&await response.json();
    if(result?.ok!==true || typeof result.destination!=='string' ||
      !/^https:\/\/mmdbkk\.com\/sigil\/pay\?t=[a-zA-Z0-9_-]+\.[0-9a-f]{64}$/.test(result.destination) ||
      !await clearForPayment(env,result.conversation))return hold();
    return new Response(null,{status:303,headers:{...secure,location:result.destination}});
  }catch{return hold();}
}
