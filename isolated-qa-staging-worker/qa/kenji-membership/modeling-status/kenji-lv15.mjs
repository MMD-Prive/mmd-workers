import {skin} from './hardlock-home.mjs';
import {scope3534} from './qa-pr3534.mjs';
import {subjectDigest} from './private-handoff/customer-identity.mjs';

// The existing Standard receipt is presentation-only. No access, checkout or owner changes.
async function standardView(r,e,a){
 if(e.QA_LIFF_ID!=='2012247942-w3oDpgpB'||a.privateMember!==true||!a.accountKey||
    a.subject!==e.QA_LINE_SUBJECT||await subjectDigest(a.subject)!==e.QA_MODELING_SUBJECT_SHA256)
   return {error:403};
 const response=await skin(new Request(origin+'/qa/next-lv/membership',{
   headers:{cookie:r.headers.get('cookie')||''},redirect:'manual',signal:r.signal
 }),e,undefined,undefined,true);
 if(!response.ok)return {error:[401,403].includes(response.status)?response.status:503};
 const {source,qaOnly,member,activity}=await response.json();
 const day=member?.expiresAt;
 if(qaOnly!==true||source!=='isolated_qa_receipt'||member?.tier!=='Standard'||member.state!=='active'||
    typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||
    new Date(day).toISOString().slice(0,10)!==day||day<new Date(Date.now()+25200000).toISOString().slice(0,10))return {error:503};
 const {points:p,walletThb:w}=scope3534(member,activity);
 const values=['confirmedBalance','pendingBalance','expiredBalance'];
 const points=p&&values.every(k=>Number.isSafeInteger(activity?.points?.[k])&&p[k]===activity.points[k]&&p[k]>=0)?p:null;
 const walletThb=Number.isFinite(w)&&w>=0&&w===activity?.walletThb?w:null;
 const carry=activity?.points?.carryThb;
 const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(day));
 const score=points?'ใช้ได้ '+p.confirmedBalance+' แต้ม · รอยืนยัน '+p.pendingBalance+' · หมดอายุ '+p.expiredBalance+
    (Number.isFinite(carry)&&carry>=0&&carry<100?' · เศษสะสม '+carry+' บาท':''):'รอตรวจสอบ';
 const wallet=walletThb==null?'รอตรวจสอบ':walletThb+' บาท';
 return {lane:'curated',source,qaOnly:true,tier:member.tier,state:member.state,expiry:day,date,points,walletThb,
   summary:'QA · Standard · สมาชิกปัจจุบัน · ใช้ได้ถึง '+date+' · Points '+score+' · Wallet '+wallet};
}
import {stageAccess} from './staging-access.mjs';
import html from './kenji-page.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const path='/member/kenji';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const reply=(status,data={})=>Response.json(data,{status,headers});
async function profile(r,e){
 if((r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return {error:401};
 const home=await stageAccess(r,e,false);
 if(home.status!==200)return {error:home.status===401?401:home.status===403?403:503};
 const a=await stageAccess(r,e,true);
 if(a.status!==200||!a.subject||!a.premiumSubject)return {error:403};
 const curated=home.privateMember===false&&a.standard===true&&a.subject!==a.premiumSubject;
 if(!curated&&(!home.privateMember||a.standard||!a.privateMember||a.subject!==a.premiumSubject))return {error:403};
 if(curated)return standardView(r,e,a);
 if(r.method==='GET'&&r.headers.get('X-QA-View')==='home')return {otherHome:true};
 const m=await e.QA_STANDARD_READER.readMembership(a.subject,a.premiumSubject,true);
 if(!m||m.simulated||m.reviewRequired||m.tier!=='Premium'||m.state!=='active'||m.actual_access!=='granted')return {error:403};
 const d=m.expiresAt;
 if(typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||new Date(d).toISOString().slice(0,10)!==d||d<new Date(Date.now()+25200000).toISOString().slice(0,10))return {error:503};
 return {lane:'private',tier:m.tier,source:'verified_qa_membership',expiry:d};
}
const topics={match:'Ask which companion style they prefer',booking:'Ask for a preferred date for a draft only',history:'Direct to MY MMD request history',status:'Direct to the membership panel on this page and MY MMD for details',private:'Refer to MY MMD for Private eligibility',proof:'Refer to MY MMD for payment proof, never request a slip in chat',mms:'Ask which massage service they mean',human:'Suggest contacting Per through MY MMD',clarify:'Ask which service they need'};
export async function kenji(r,e){
 const u=new URL(r.url);
 if(u.origin!==origin||e.QA_ENABLED!=='true'||u.search)return reply(404);
 if(u.pathname===path&&r.method==='GET')return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src https://cdn.prod.website-files.com https://cdn.jsdelivr.net data:; style-src 'unsafe-inline'; font-src https://cdn.prod.website-files.com https://cdn.jsdelivr.net; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
 const chat=u.pathname===path+'/chat';
 if(chat?r.method!=='POST':u.pathname!==path+'/profile'||r.method!=='GET')return reply(405);
 if(r.headers.get('X-Kenji')!=='15'||(chat&&(r.headers.get('Origin')!==origin||r.headers.get('content-type')!=='application/json')))return reply(403);
 try{
  const p=await profile(r,e);
  if(p.error)return reply(p.error);
  if(p.otherHome)return new Response(null,{status:204,headers});
  if(!chat)return reply(200,p);
  if(Number(r.headers.get('content-length'))>512)return reply(413);
  const body=await r.text();
  if(body.length>512)return reply(413);
  const o=JSON.parse(body);
  if(Object.keys(o).sort().join()!=='lang,occasion,topic'||!['th','en','zh'].includes(o.lang)||typeof o.topic!=='string'||!Object.hasOwn(topics,o.topic)||!['dinner','travel','sport','unspecified'].includes(o.occasion))return reply(400);
  if(o.topic==='status'&&p.source==='isolated_qa_receipt')return reply(200,{...p,answer:p.summary});
  if(o.topic==='history')return reply(200,{...p,answer:historyAnswer(p.lane,o.lang)});
  const out=await e.KENJI_LV15_AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast',{messages:[
    {role:'system',content:'You are Kenji, a discreet concierge. Respond in one short natural sentence only. Thai ends with ครับ. Never claim access, prices, availability or actions. No links, numbers or markdown.'},
    {role:'user',content:'Language: '+o.lang+'. '+topics[o.topic]+'. Occasion: '+o.occasion}
  ],max_tokens:150,temperature:0.25});
  const answer=out?.response?.trim();
  if(!answer||answer.length>500||/https?:|www\.|@|[<>]/i.test(answer))return reply(502);
  return reply(200,{...p,answer});
 }catch(err){return reply(err instanceof SyntaxError?400:503)}
}
function historyAnswer(lane,lang){
 const sigil=lane==='private';
 return (sigil?{th:'กด «งานของฉัน» ด้านล่างเพื่อดูงาน Private หรือเปิด MY MMD → เมนู → คำขอและประวัติ เพื่อดูรายการทั้งหมดครับ',en:'Open My bookings below to check your Private bookings and their status.',zh:'请点击下方「我的预约」查看私人预约和进度。'}:{th:'เปิด MY MMD ด้านล่าง แล้วเลือก เมนู → คำขอและประวัติ → งานของฉัน เพื่อดูวัน เวลา และสถานะครับ',en:'Open MY MMD, then Menu → Requests and history → My bookings.',zh:'打开 MY MMD，选择菜单 → 申请与历史记录 → 我的预约。'})[lang];
}
