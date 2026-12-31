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
    const result=r.ok&&await r.json();
    return result?.ok===true&&result.history===true;
  }catch{return false;}
}

function details(row,i){
  if(!row)return pending;
  const {date,total,deposit,paid,received,credit,creditPaid,creditBonus,left}=row;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof date!=='string'||
    ![total,deposit,paid,received,credit,creditPaid,creditBonus,left].every(n=>Number.isSafeInteger(n)&&n>=0)||
    !deposit||deposit>total||received>paid||received>deposit||creditPaid+creditBonus!==credit||
    total-paid-credit!==left)return pending;
  const values=[['ราคาตามเอกสารงาน',total],['มัดจำตามเอกสาร',deposit],['มัดจำที่ยืนยันแล้ว',received],
    ['ชำระแล้วรวมมัดจำ',paid],['เครดิตที่ใช้',credit]];
  if(credit)values.push(['เครดิตซื้อ',creditPaid],['เครดิตโบนัส',creditBonus]);
  values.push([row.receiptOnly&&left?'ส่วนต่างตามเอกสาร':'คงเหลือตามยอดที่ยืนยัน',left]);
  const status=left===0?'ชำระครบแล้ว':received?'ยืนยันมัดจำแล้ว':'รอตรวจสอบยอดมัดจำ';
  let notice=left?'หากแจ้งโอนแล้ว กรุณารอตรวจยอด ไม่ต้องโอนซ้ำครับ':'';
  if(row.receiptOnly){
    const context=row.sessionPending?'งานยังรอยืนยัน':'ประวัติรับเงินเท่านั้น';
    notice=left?context+' · กรุณาตรวจสอบสถานะงานกับเปอร์ก่อนโอนเพิ่มครับ':'ชำระครบแล้ว ไม่ต้องโอนเพิ่มครับ';
  }
  return '<details><summary>งานที่ '+(i+1)+' · '+date+' · '+status+'</summary>'+
    values.map(([label,n])=>'<p>'+label+' <strong>'+(n/100).toLocaleString('th-TH',
      {minimumFractionDigits:2,maximumFractionDigits:2})+' บาท</strong></p>').join('')+
    (notice?'<p>'+notice+'</p>':'')+'</details>';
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
    const result=response.ok&&await response.json();
    if(result?.ok===true&&Array.isArray(result.items)){
      if(!result.items.length)return '';
      body=result.items.map(details).join('');
    }
  }catch{}
  return '<section aria-label="ยอดงานจอง" style="background:#191714;color:#f8edda;padding:20px;font:17px/1.65 system-ui"><h2>ยอดงานจอง</h2>'+body+'</section>';
}

export {details};
