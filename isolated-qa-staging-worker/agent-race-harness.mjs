import {page,client} from './ui.mjs';
import {bookingReturn,returnAuditRun,handoffClient} from './booking-flow.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const path='/qa/agent/login-race';
export const raceAction=`
run('agent-race',async()=>{
 await sdkReady;
 if(!liff.isLoggedIn())return show({error:'qa_line_login_required'});
 return Promise.all([login('callback'),login('button')]);
});`;
export function agentRaceResponse(request,env){
 const u=new URL(request.url);
 if(![path,path+'.js'].includes(u.pathname))return null;
 const reply=(status,text,type='text/plain')=>new Response(text,{status,headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
 if(u.origin!==origin)return reply(421,'qa_host_required');
 if(env.QA_ENABLED!=='true')return reply(503,'qa_disabled');
 if(request.method!=='GET')return reply(405,'method_not_allowed');
 const next=bookingReturn(u.searchParams.get('next')),runId=next?returnAuditRun(next):null;
 if(!runId?.startsWith('agent-')||!next.startsWith('/qa/home-audit/agent-'))return reply(400,'agent_round_required');
 if(u.pathname===path+'.js')return reply(200,client+raceAction+handoffClient,'text/javascript');
 const script=path+'.js?next='+encodeURIComponent(next);
 const html=page(env.QA_LIFF_ID).replace('/qa.js',script).replace('<button id="login">','<p data-qa-race="controlled-handler-overlap">AGENT ONLY · ทดสอบเรียกตัวจัดการ callback กับปุ่มพร้อมกัน ไม่ใช่ OAuth redirect ใหม่</p><button id="agent-race">ทดสอบ callback ชนปุ่ม</button><button id="login">');
 return reply(200,html,'text/html');
}
