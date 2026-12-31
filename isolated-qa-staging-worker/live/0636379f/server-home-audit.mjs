import {homeResponse} from './callback-home.mjs';
import {auditHomeRead,auditHomeOpen,homeSessionRef} from './home-session-audit.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const cookieName='__Host-mmd-qa-home-audit';
const route=/^\/qa\/home-audit\/([a-zA-Z0-9_-]{1,64})\/(before|after|visit-v5)$/;
export async function serverHomeAudit(request,env,readMember){
 const u=new URL(request.url),match=u.pathname.match(route);
 const saved=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-mmd-qa-home-audit=([a-zA-Z0-9_-]{1,64})\.(before|after)(?:;|$)/);
 const genericHome=u.pathname==='/qa/private-home'&&!u.search;
 if(!match&&!(u.pathname==='/qa/private-home'&&(genericHome||saved)))return null;
 if(u.origin!==origin)return new Response(null,{status:421});
 if(env.QA_ENABLED!=='true')return match||saved?new Response('QA unavailable',{status:503}):null;
 if(request.method!=='GET')return match||saved?new Response(null,{status:405,headers:{Allow:'GET'}}):null;
 const store=env.QA_STORAGE;
 const sessionRef=await homeSessionRef(request);
 const pendingKey=sessionRef?'home-v5-pending/v1/'+sessionRef:null;
 let recoveryRun=null;
 if(genericHome&&!saved&&pendingKey){
  try{
   const pending=await (await store.get(pendingKey))?.json();
   if(pending?.expiresAt>Date.now()&&/^[a-zA-Z0-9_-]{1,64}$/.test(pending.run))recoveryRun=pending.run;
  }catch{}
 }
 if(!match&&!saved&&!recoveryRun){
  if(genericHome)await recordV5(store,'unscoped','home_return_unscoped',Boolean(sessionRef));
  return null;
 }
 const run=match?.[1]||saved?.[1]||recoveryRun;
 const phase=match?.[2]||saved?.[2]||'after';
 const headers=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
 headers.set('Set-Cookie',cookieName+'='+run+'.'+(phase==='visit-v5'?'after':phase)+'; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Lax');
 if(phase==='visit-v5'){
  await recordV5(store,run,'visit_v5',Boolean(sessionRef));
  if(pendingKey){
   try{await store.put(pendingKey,JSON.stringify({run,expiresAt:Date.now()+900_000}));}
   catch{await recordV5(store,run,'context_write_failed',true);}
  }
  headers.set('Location','https://mmdprive.webflow.io/sigil/confirm/payment-confirmation');
  return new Response(null,{status:303,headers});
 }
 if(genericHome&&phase==='after')await recordV5(store,run,recoveryRun?'home_return_session_match':'home_return_cookie',Boolean(sessionRef));
 const internal=new URL('/qa/private-home',origin);internal.searchParams.set('qa_run',run);internal.searchParams.set('phase',phase);
 const pageRequest=new Request(internal,{headers:request.headers});
 const pageEvent=await auditHomeOpen(pageRequest,env.QA_STORAGE);
 const memberHeaders=new Headers({Cookie:request.headers.get('Cookie')||'','X-QA-Home-Run':run,'X-QA-Home-Phase':phase});
 const memberRequest=new Request(origin+'/qa/member',{headers:memberHeaders});
 let memberResponse;try{memberResponse=await readMember(memberRequest,env);}catch{memberResponse=Response.json({error:'qa_unavailable'},{status:503});}
 const audited=await auditHomeRead(memberRequest,memberResponse,env.QA_STORAGE);
 const eventId=audited.headers.get('X-QA-Home-Audit');let persisted=false,data;
 try{const obj=await env.QA_STORAGE.get('home-session-audit/v1/'+run+'/'+eventId);const event=obj?await obj.json():null;persisted=event?.eventId===eventId&&event?.run===run&&event?.phase===phase;}catch{}
 try{data=await audited.json();}catch{}
 const verified=audited.ok&&data?.fixture===true&&data?.member==='MMD-STAGING-CURRENT-01';
 const base=homeResponse(pageRequest,pageEvent);let html=await base.text();
 html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replaceAll('QA-HOME-AUDIT-02','QA-HOME-AUDIT-03');
 html=html.replace('กำลังตรวจสถานะสมาชิกทดสอบ</p>',(verified?'ยืนยันสมาชิกทดสอบแล้ว':audited.status===401?'กรุณายืนยัน LINE QA':'ยังอ่านสถานะสมาชิกทดสอบไม่ได้')+'</p>');
 html=html.replace('<strong id="fixture-member" hidden></strong>',verified?'<strong id="fixture-member">MMD-STAGING-CURRENT-01</strong>':'<strong id="fixture-member" hidden></strong>');
 html=html.replace('</section>','<p>HTTP '+audited.status+' · '+phase+' · บันทึกอ่านสมาชิก: '+(persisted?eventId:'unavailable')+'</p><p>ตรวจอ่านบันทึกกลับ: '+(persisted?'สำเร็จ':'ไม่สำเร็จ')+'</p></section>');
 const self='/qa/home-audit/'+run+'/'+phase;
 html=html.replace(/href="\/member\/liff\?next=[^"]*"/,'href="/member/liff?next='+encodeURIComponent(self)+'"');
 html=html.replace('<button id="refresh-member" type="button">ตรวจสถานะอีกครั้ง</button>','<a href="'+self+'">ตรวจสถานะอีกครั้ง</a>');
 html=html.replace('href="https://mmdprive.webflow.io/sigil/confirm/payment-confirmation"','href="/qa/home-audit/'+run+'/visit-v5"');
 for(const [k,v]of base.headers)headers.set(k,v);
 headers.set('X-QA-Home-Build','QA-HOME-AUDIT-03');
 return new Response(html,{headers});
}

async function recordV5(store,run,stage,sessionCookiePresent){
 const eventId=crypto.randomUUID();
 const event={eventId,at:new Date().toISOString(),run,stage,sessionCookiePresent};
 try{await store.put('home-v5-audit/v1/'+run+'/'+eventId,JSON.stringify(event));}catch{}
}
