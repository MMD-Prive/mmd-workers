import {submit,jobsFor} from './store.mjs';
const path='/booking-test/boss-y';
function html(content,status=200){return new Response('<!doctype html><html lang="th"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>Public Booking QA</title><main>'+content+'</main>',{status,headers:{'content-type':'text/html;charset=utf-8','cache-control':'private,no-store','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'"}})}
const escape=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
export async function bookingScreen(req,env,authorize){
  const u=new URL(req.url);
  if(u.pathname!==path && u.pathname!==path+'/jobs')return null;
  const actor=await authorize(req,env);
  if(!actor?.id)return html('<a href="/member/liff">ยืนยันบัญชี LINE QA</a>',401);
  try{
    if(u.pathname===path+'/jobs'&&req.method==='GET'){
      const rows=await jobsFor(env,'customer',actor.id);
      return html('<h1>งานของฉัน</h1><p>'+rows.length+' รายการ</p>'+rows.map(x=>'<p>'+[x.session_id,x.public_format,x.city,x.duration_minutes/60+' ชม.',x.customer_rate_thb+' บาท',x.status].map(escape).join(' · ')+'</p>').join(''));
    }
    if(u.pathname===path&&req.method==='GET')return html('<h1>Public Booking QA</h1><p>Boss Y · dining · กรุงเทพฯ · 4 ชม. · ราคาลูกค้า 6,000 บาท</p><form method=post><input type=hidden name=request_id value="'+crypto.randomUUID()+'"><button>ส่งคำขอ</button></form><a href="'+path+'/jobs">งานของฉัน</a>');
    if(u.pathname===path&&req.method==='POST'&&req.headers.get('Origin')===u.origin){
      const id=(await req.formData()).get('request_id');
      const {booking_ref}=await submit(env,actor.id,{request_id:id,model_id:'recNvTOpeNI3W4m5d',city:'กรุงเทพฯ',public_format:'dining',duration_minutes:240,budget_thb:6000});
      return html('<h1>รับคำขอแล้ว</h1><p>'+escape(booking_ref)+'</p><form method=post><input type=hidden name=request_id value="'+escape(id)+'"><button>ส่งคำขอเดิมซ้ำ</button></form><a href="'+path+'/jobs">งานของฉัน</a>');
    }
    return html('คำขอไม่ถูกต้อง',405);
  }catch{return html('ยังไม่พร้อม กรุณาตรวจคำขอเดิมอีกครั้ง',503)}
}
