import {companionPreview} from './companion-preview.mjs';
const base='/qa/kenji-cta/blackcard';
const center='/qa/kenji-cta/resume/member/payments';
const names=['hito','hiei','hiro','hima'];
const headers={'content-type':'text/html;charset=utf-8','cache-control':'private, no-store','x-robots-tag':'noindex','referrer-policy':'same-origin','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
function render(s,notice=''){
 const form=s.active?`<form action="${base}" method="post"><fieldset><legend>เลือก Companion ของคุณ</legend><div class="cards">${names.map(n=>`<label><img src="${base}/exclusive/${n}" alt="${n.toUpperCase()}"><span><input type="radio" name="companion" value="${n}" required ${s.id===n?'checked':''}> ${n.toUpperCase()}</span></label>`).join('')}</div></fieldset><button>บันทึกตัวเลือก</button></form>`:'';
 return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Black Card · MY MMD QA</title><style>*{box-sizing:border-box}body{margin:0;background:#121211;color:#f5ecdd;font:16px/1.55 system-ui}main{max-width:440px;margin:auto;padding:18px}a{color:#dfbd85}h1{font-size:24px}fieldset{padding:0;border:0}.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.cards label{overflow:hidden;border:1px solid #5c4e3d;border-radius:10px}.cards label:has(:checked){outline:2px solid #dfbd85}.cards img{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:cover;object-position:50% 20%}.cards span{display:block;padding:5px}button{margin:14px 0;padding:12px;width:100%;border:0;border-radius:8px;background:#dfbd85;font:inherit}</style><main><a href="${center}">← กลับ Payment Center</a><h1>Black Card</h1><p>${s.ref?'รหัสรายการ · '+s.ref:'บัญชีทดสอบนี้ยังไม่มีรายการ Black Card'}</p><p>${s.active?'เปิดสิทธิ์แล้ว · ภาพ Exclusive':s.ref?'รอตรวจสิทธิ์ Black Card':''}</p>${notice?'<p role="status">'+notice+'</p>':''}${form}<a href="${center}">กลับ Payment Center</a></main></html>`,{headers});
}
export async function blackCardPage(req,service,owner) {
 if(!owner)return new Response(null,{status:401,headers});
 const u=new URL(req.url);
 if(u.search)return new Response(null,{status:400,headers});
 if(u.pathname.startsWith(base+'/exclusive/')){
   if(req.method!=='GET')return new Response(null,{status:405,headers});
   return service.photo(owner,u.pathname.slice((base+'/exclusive/').length));
 }
 if(u.pathname!==base)return new Response(null,{status:404,headers});
 if(req.method==='GET'){
   const current=await service.read(owner);
   if(current.active)return render(current);
   const intro=companionPreview();
   const notice=current.ref?'รหัสรายการ · '+current.ref+' · รอเปิดสิทธิ์ Black Card':'บัญชีทดสอบนี้ยังไม่มีรายการชำระ Black Card';
   return new Response((await intro.text()).replace('QA ยังตรวจสิทธิ์ Black Card ของบัญชีไม่ได้ จึงแสดงเฉพาะภาพแนะนำตัว',notice),{headers:intro.headers});
 }
 if(req.method!=='POST')return new Response(null,{status:405,headers});
 if(req.headers.get('origin')!==u.origin || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('content-type')||''))return new Response(null,{status:403,headers});
 const body=new URLSearchParams(await req.text());
 if([...body].length!==1 || !names.includes(body.get('companion')))return new Response(null,{status:400,headers});
 const saved=await service.choose(owner,body.get('companion'));
 if(saved.status!==200)return new Response(null,{status:saved.status,headers});
 return render({...saved,active:true},saved.written?'บันทึกตัวเลือกแล้ว':'เลือกคนเดิมไว้แล้ว');
}
