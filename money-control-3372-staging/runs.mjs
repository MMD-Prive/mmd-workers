import { runSuite } from './rehearsal.mjs';
import { ORIGIN } from './origin.mjs';

export const runPath='/internal/admin/payments/qa-runs';
const prefix='qa3372:';
export async function saveRun(store, trigger) {
  if (!store?.put || !store?.get) throw Error('qa_store_missing');
  const id=crypto.randomUUID();
  const suite=await runSuite();
  const report={id,created:new Date().toISOString(),trigger,...suite};
  report.dashboard={
    receipts:report.ledger.length,
    total:report.ledger.reduce((sum,x)=>sum+x.amount,0),
    inbox:report.ledger.map(x=>x.notification),
    balances:report.results.find(x=>x.id==='T08').observed,
  };
  const body=JSON.stringify(report);
  await store.put(prefix+id,body,{expirationTtl:604800});
  await store.put(prefix+'latest',id,{expirationTtl:604800});
  return report;
}
export async function runs(request,store) {
  const url=new URL(request.url);
  if(!store)return Response.json({error:'qa_store_missing'},{status:503});
  if(request.method==='POST'){
    if(request.headers.get('Origin')!==ORIGIN||url.search||request.headers.get('X-MMD-QA')!=='run')
      return new Response(null,{status:403});
    // Workers may expose a zero-byte POST as a stream. Accept only an empty body.
    if(request.body){
      const reader=request.body.getReader();
      try{for(;;){const {done,value}=await reader.read();if(done)break;
        if(value.byteLength){await reader.cancel();return new Response(null,{status:403})}
      }}finally{reader.releaseLock()}
    }
    return Response.json(await saveRun(store,'owner'));
  }
  if(request.method!=='GET')return new Response(null,{status:405});
  const id=url.searchParams.get('id')??await store.get(prefix+'latest');
  if(!/^[0-9a-f-]{36}$/.test(id||''))return new Response(null,{status:404});
  const report=await store.get(prefix+id,'json');
  return report?Response.json(report):new Response(null,{status:404});
}

export const panel=`<section id="qa-panel" style="padding:16px;background:#161618;color:#faf6ef;overflow-wrap:anywhere">
<h2>Staging · ธุรกรรมจำลอง</h2>
<p>ทดสอบรายส่วน 12 หัวข้อ · ข้อมูลสมมติทั้งหมด เก็บ 7 วัน ไม่มีการโอนเงินจริงหรือส่ง LINE</p>
<button type="button" id="qa-start">รันทดสอบจำลอง</button>
<a style="color:#ffdc9c" href="${runPath}" id="qa-link">ผลล่าสุดและกล่องข้อความจำลอง</a>
<p role="status" id="qa-state"></p><details><summary>ผลรายข้อและใบเสร็จจำลอง</summary><div id="qa-report"></div></details>
</section>
<script type="module">
const start=document.getElementById('qa-start'), state=document.getElementById('qa-state'), report=document.getElementById('qa-report');
async function show(run){
 start.disabled=true;
 state.textContent='กำลังอ่านผล…';
 report.replaceChildren();
 try{
  const res=await fetch('${runPath}',run?{method:'POST',headers:{'X-MMD-QA':'run'}}:{});
  if(!res.ok){state.textContent=res.status===404?'ยังไม่มีผลรอบล่าสุด':res.status===403?'เซสชันหรือคำขอไม่ถูกต้อง (403)':'รันไม่สำเร็จ ('+res.status+')';return}
  const data=await res.json();
  document.getElementById('qa-link').href='${runPath}?id='+data.id;
  state.textContent='รอบ '+data.id+' · ผ่านระดับส่วนประกอบ '+data.results.filter(r=>r.ok).length+'/12 · ใบเสร็จจำลอง '+data.dashboard.receipts+' ใบ · รวมยอดทุกกรณีจำลอง '+data.dashboard.total+' บาท';
  for(const x of [...data.results,...data.ledger]){
   const p=document.createElement('p');
   p.textContent=x.receipt?[x.receipt.id,x.receipt.kind,x.amount+' บาท',x.target,x.notification.destination].join(' · '):x.id+' · '+(x.ok?'ผ่านส่วนที่ตรวจ '+x.observed:'พบปัญหา '+x.error);
   report.append(p);
  }
 }catch{state.textContent='ยังอ่านผลไม่ได้ กรุณาโหลดใหม่'}finally{start.disabled=false}
}
start.addEventListener('click',()=>show(true));
show(false);
</script>`;
