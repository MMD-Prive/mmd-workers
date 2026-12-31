import {readPrivateHomeFixture} from './private-home-qa.mjs';

const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
export const homePath='/qa/private-home';
export function homeAuditContext(query,storage){
 const valid=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(value);
 const supplied=query.get('qa_run');let stored=null,storedPhase=null;
 try{stored=storage.getItem('mmd-qa-home-audit-run');storedPhase=storage.getItem('mmd-qa-home-audit-phase');}catch{}
 const run=valid(supplied)?supplied:valid(stored)?stored:null;
 const phase=query.get('phase')==='after'?'after':valid(supplied)?'before':storedPhase==='after'?'after':'before';
 if(run)try{storage.setItem('mmd-qa-home-audit-run',run);storage.setItem('mmd-qa-home-audit-phase',phase);}catch{}
 return {run,phase};
}
export const homeClient=`const readMember=${readPrivateHomeFixture.toString()};
const auditContext=${homeAuditContext.toString()};
const status=document.getElementById('member-status');
const identity=document.getElementById('fixture-member');
const query=new URLSearchParams(location.search);
let localState;try{localState=sessionStorage;}catch{localState={getItem:()=>null,setItem:()=>{}};}
const {run,phase}=auditContext(query,localState);
const trace=document.getElementById('qa-home-round')||document.createElement('p');trace.id='qa-home-round';trace.textContent=run?'QA-HOME-AUDIT-02 · '+run+' · '+phase:'QA-HOME-AUDIT-02 · ไม่ระบุรอบ';if(!trace.isConnected)status.before(trace);
if(run){
 const login=document.querySelector('nav a');const next=new URL(location.pathname,location.origin);next.searchParams.set('qa_run',run);next.searchParams.set('phase',phase);login.href='/member/liff?next='+encodeURIComponent(next.pathname+next.search);
 const back=document.querySelector('a[href="https://mmdprive.webflow.io/sigil/confirm/payment-confirmation"]');if(back){back.href+='?qa_home_run='+encodeURIComponent(run);back.addEventListener('click',()=>{try{localState.setItem('mmd-qa-home-audit-phase','after');}catch{}});}
}
const read=async(path,options)=>{const headers=new Headers(options.headers);if(run){headers.set('X-QA-Home-Run',run);headers.set('X-QA-Home-Phase',phase);}const response=await fetch(path,{...options,headers});if(run)trace.textContent='QA-HOME-AUDIT-02 · '+run+' · '+phase+' · บันทึก '+(response.headers.get('X-QA-Home-Audit')||'ไม่พร้อม');return response;};
async function refresh(){
 status.textContent='กำลังตรวจสถานะสมาชิกทดสอบ';identity.hidden=true;identity.textContent='';
 if(!run){status.textContent='ไม่พบรหัสรอบทดสอบ · ยังไม่ยืนยันผล QA';return;}
 const result=await readMember(read);
 if(result.state==='verified-fixture'){
  status.textContent='ยืนยันสมาชิกทดสอบแล้ว';identity.textContent=result.member;identity.hidden=false;
 }else{
  status.textContent=({'login-required':'กรุณายืนยัน LINE QA','denied':'บัญชีนี้ยังไม่มีสิทธิ์ทดสอบ','unavailable':'ยังอ่านสถานะสมาชิกทดสอบไม่ได้'})[result.state]||'ยังอ่านสถานะสมาชิกทดสอบไม่ได้';
 }
}
document.getElementById('refresh-member').addEventListener('click',refresh);addEventListener('pageshow',event=>{if(event.persisted)refresh();});refresh();`;
const css=`:root{color-scheme:dark;font-family:system-ui,'Noto Sans Thai',sans-serif;background:#0b100e;color:#f4eddf}*{box-sizing:border-box}body{margin:0}main{width:min(100% - 40px,560px);margin:auto;padding:42px 0}header{display:flex;align-items:center;gap:14px;border-bottom:1px solid #61543a;padding-bottom:22px}header img{width:auto;height:48px}small{color:#d6bf8c;letter-spacing:.1em}h1{font-size:32px;line-height:1.25}section{margin:26px 0;padding:22px;border:1px solid #5c5038;border-radius:18px;background:#141b17}#fixture-member{overflow-wrap:anywhere}nav{display:grid;gap:12px}a,button{font:inherit;display:block;text-align:center;text-decoration:none;padding:14px;border:1px solid #a98c52;border-radius:12px;min-height:48px;color:#f4eddf;background:#1a221d}nav a:first-child{color:#18150f;background:#d6bf8c}p{line-height:1.7}a:focus-visible,button:focus-visible{outline:2px solid #e5cb94;outline-offset:4px}[hidden]{display:none!important}`;
const html=`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MY MMD · QA Private Home</title><link rel="stylesheet" href="/qa/private-home.css"><script type="module" src="/qa/private-home.js"></script></head><body><main><header><img src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6aa588f4208043f282642ad8_04-compact-symbol-256px.webp" alt="SĪGIL"><small>PRIVATE HOME · QA</small></header><h1>พื้นที่สมาชิกทดสอบ</h1><p>ข้อมูลทดสอบเท่านั้น · อ่านสถานะจากระบบ QA</p><section aria-live="polite"><p id="member-status" role="status">กำลังตรวจสถานะสมาชิกทดสอบ</p><strong id="fixture-member" hidden></strong><p>Tier, Points และสิทธิ์บริการยังไม่แสดงจนกว่า API จะส่งข้อมูลที่ยืนยันแล้ว</p></section><nav><a href="/member/liff?next=%2Fqa%2Fprivate-home">ยืนยัน LINE QA</a><button id="refresh-member" type="button">ตรวจสถานะอีกครั้ง</button><a href="https://mmdprive.webflow.io/sigil/confirm/payment-confirmation">กลับหน้า v5 บน staging</a></nav></main></body></html>`;
export function homeResponse(request,pageEvent=null,privateHandoff=false){
 const url=new URL(request.url);
 if(url.origin!==origin)return new Response(null,{status:421});
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 const rawRun=url.searchParams.get('qa_run'),run=/^[a-zA-Z0-9_-]{1,64}$/.test(rawRun||'')?rawRun:'ไม่ระบุรอบ';
 const phase=url.searchParams.get('phase')==='after'?'after':'before';
 const next=new URL(url.pathname,origin);if(run!=='ไม่ระบุรอบ')next.searchParams.set('qa_run',run);next.searchParams.set('phase',phase);
 const page=html.replace('<h1>พื้นที่สมาชิกทดสอบ</h1>','<h1>พื้นที่สมาชิกทดสอบ</h1><p id="qa-home-round">QA-HOME-AUDIT-02 · '+run+' · '+phase+'</p><p>บันทึกเปิดหน้า: '+(pageEvent||'ไม่ระบุรอบ')+'</p>').replace('/qa/private-home.js"','/qa/private-home.js?build=QA-HOME-AUDIT-02"').replace('/member/liff?next=%2Fqa%2Fprivate-home','/member/liff?next='+encodeURIComponent(next.pathname+next.search));
 const htmlWithMenu=privateHandoff? page.replace('</nav>','<a href="/booking-test/private-handoff">Private Booking QA</a><a href="/booking-test/private-handoff/jobs">งานของฉัน (Private QA)</a></nav>'):page;
 const assets={[homePath]:[htmlWithMenu,'text/html'],[homePath+'-v2']:[htmlWithMenu,'text/html'],[homePath+'.js']:[homeClient,'text/javascript'],[homePath+'.css']:[css,'text/css']};
 const asset=assets[url.pathname];
 if(!asset)return new Response(null,{status:404});
 return new Response(request.method==='HEAD'?null:asset[0],{headers:{'Content-Type':asset[1]+'; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src https://cdn.prod.website-files.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
}
