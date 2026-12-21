import {oaMembershipChoice,oaMembershipDecision,oaMembershipGrant,oaMembershipMessage} from "../../member-dashboard-chat-worker/src/kenji-oa-membership.mjs";

import {readKenjiPaymentQaEvidence} from "./kenji-payment-qa-evidence.mjs";
import { KENJI_OA_QA_CSS, KENJI_OA_QA_SCRIPT } from "./kenji-oa-3545-qa-ui.mjs";

export const OA_QA_PATH="/v1/admin/kenji/qa/line-oa";
const fixtureEnv=Object.freeze({KENJI_LINE_REPLY_CATEGORY_MODE:"approved_qa_promo",KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:"true"});
const app="https://miniapp.line.me/2010862595-yT4DCEMc/";
const signup=["สมัครสมาชิก","https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22"];
const plans=["เลือกแพ็กเกจสมาชิก","https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22"];
const renew=["ต่ออายุสมาชิก","https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22"];
const expected={
  signup:{title:"สมัครสมาชิก",text:"ยืนยันตัวตนด้วย LINE แล้วเลือกแพ็กเกจได้เลยครับ หากเคยเป็นสมาชิกแล้ว ให้ใช้บัญชีเดิมต่ออายุครับ",links:[signup,renew]},
  buy:{title:"ซื้อแพ็กเกจ",text:"Public มี Member, Elite และ Red Card ครับ ส่วน Private มี Standard และ Premium เลือกฝั่งได้ใน LINE หากเคยเป็นสมาชิก ให้ต่ออายุด้วยบัญชีเดิมครับ\n\nแพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ",links:[plans,renew]},
  plans:{title:"แพ็กเกจสมาชิก",text:"Public มี Member, Elite และ Red Card ครับ ส่วน Private มี Standard และ Premium เลือกฝั่งได้ใน LINE หากเคยเป็นสมาชิก ให้ต่ออายุด้วยบัญชีเดิมครับ",links:[plans,renew]},
  renew:{title:"ต่ออายุสมาชิก",text:"เปิดใน LINE บัญชีเดิมเพื่อตรวจแพ็กเกจและยอดต่ออายุครับ ถ้าข้อมูลไม่ครบหรือยอดไม่ตรง รอผมตรวจสอบก่อนนะครับ เมื่อยืนยันยอดแล้วจึงโอนเงินตามที่ระบบแสดงได้ครับ หากโอนแล้วไม่ต้องโอนซ้ำ สิทธิ์จะมีผลหลังตรวจยอดครับ",links:[renew]},
  service:{text:"แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ",links:[]}
};
const cases=[
 ["A1","สมัครสมาชิก",[["สมัครสมาชิก","signup"]],"ภาพคำสั่ง การ์ด 2 ปุ่ม และ Mini App หลังเปิด"],
 ["A2","เลือกแพ็กเกจ",[["ซื้อแพ็กเกจ","buy"],["ซื้อแพคเกจ","buy"]],"ภาพทั้งสองคำสะกดและปุ่มครบ"],
 ["A3","ระบุแพ็กเกจสมาชิก",[["ดูแพ็กเกจสมาชิก","plans"]],"ภาพหัวข้อ ข้อความและ 2 ปุ่ม"],
 ["A4","ต่ออายุด้วยบัญชีเดิม",[["ต่ออายุสมาชิก","renew"],["ต่ออายุ Public","renew"],["ต่ออายุ Member","renew"],["ต่ออายุ Elite","renew"],["ต่ออายุ Red Card","renew"]],"ภาพการ์ดปุ่มเดียวและหน้าต่ออายุบัญชี B"],
 ["A5","แพ็กเกจบริการ",[["ซื้อแพ็กเกจบริการ","service"]],"ข้อความล้วน ไม่มี URL หรือปุ่ม"],
 ["A6","คำลงท้าย ช่องว่าง และภาษาอังกฤษ",[["สมัครสมาชิกค่ะ","signup"],["ขอซื้อแพ็คเกจนะครับ","buy"],["ต่ออายุ สมาชิก ครับ","renew"],["REGIS","signup"],["RENEW","renew"],["PACKAGE","buy"]],"ภาพผลแยกทุกคำ"],
 ["B1","ปุ่มสมัครและเลือกแพ็กเกจ",[],"บัญชี A เปิดทั้งสองปุ่ม ยืนยัน LINE ไม่วน Login ไม่ 404 ตรวจ Signup22 และเลือก Public / Private ใน LINE"],
 ["B2","ตัวตนและข้อมูลต่ออายุ",[],"บัญชี B เปิดต่ออายุจากทุกการ์ด เทียบแพ็กเกจ ยอด และวันหมดอายุ; Public ตรวจยอดบริการ 365 วัน ก่อนถึงเกณฑ์ / ถึงเกณฑ์ Member 590 / 490 (5,000) · Elite 4,490 / 3,990 (20,000) · Red Card 10,499 / 9,499 (50,000) บาท ถ้าประวัติไม่ครบต้องรอตรวจสอบและไม่แสดงราคา"],
 ["B3","บัญชี A/B และกลับเข้าแอป",[],"ใช้สองเซสชัน เปิดลิงก์เดียวกัน ปิด/เปิดใหม่ ไม่เห็นข้อมูลข้ามบัญชี ไม่เกิดสิทธิ์หรือยอดโดยไม่ยืนยัน"],
 ["C1","ข้อความที่ไม่ใช่คำสั่งตรง",[["สมัครสมาชิกแล้ว",""],["สมัครสมาชิก ส่งสลิป",""],["สนใจสมัครสมาชิก",""],["ต่ออายุสมาชิก?amount=1",""],["ซื้อแพ็กเกจ https://example.org",""]],"ไม่เข้า card #3545; OA เส้นทางเดิมอาจตอบได้ ห้ามใช้ URL/ยอดจากข้อความ"],
 ["C2","เจ้าหน้าที่รับช่วง",[],"รับช่วงแล้วส่งสมัครสมาชิก Kenji ไม่แทรก; คืนบอตแล้วส่งใหม่ ตรวจเวลาทั้งสองช่วง"],
 ["C3","My Status / CARE BACK / Rich Menu",[],"เทียบเส้นทางเดิมและโปรที่อนุมัติปัจจุบัน ไม่ยืนยันเส้นตายเก่าโดยไม่มีหลักฐาน"],
 ["C4","คำตอบซ้ำและจำนวนปุ่ม",[],"ข้อความใหม่ได้หนึ่งคำตอบ ไม่ส่งซ้ำต่อ webhook เดิม; ปุ่มตรง URL ไม่ไป QA/checkout โดยตรง"]
];

export function previewMembershipSource(text, simulation=null) {
  const event={type:"message",source:{type:"user"},message:{type:"text",text}};
  let choice=oaMembershipChoice(event,fixtureEnv);
  if (["deposit","balance"].includes(choice)) {
    choice=simulation?.hold ? "reported" : simulation?.canReviewJobs===true ? "job_history" : "wait_job";
  }
  const decision=choice?oaMembershipDecision(choice):null;
  const grant=decision?oaMembershipGrant(fixtureEnv,decision):"";
  const message=grant?oaMembershipMessage(fixtureEnv,{membershipChoice:grant,text:decision.text},decision.text):null;
  return {text,choice:choice||"",message,scope:"membership_source_only"};
}

function matches(result,want) {
  if (!want) return !result.choice && result.message===null;
  const e=expected[want], m=result.message;
  if(result.choice!==want||!m) return false;
  if(!e.links.length) return m.type==="text" && m.text===e.text;
  const body=m.contents?.body?.contents,buttons=m.contents?.footer?.contents;
  return m.type==="flex" && body?.[0]?.text===e.title && body?.[1]?.text===e.text &&
    m.altText===e.title+" · "+e.text && Array.isArray(buttons) &&
    buttons.every(b=>b.action?.type==="uri") &&
    JSON.stringify(buttons.map(b=>[b.action.label,b.action.uri]))===JSON.stringify(e.links);
}

export function membershipQaSuite(){
 return cases.map(([id,title,inputs,evidence])=>({id,title,evidence,checks:inputs.map(([text,want])=>{
   const actual=previewMembershipSource(text);return {...actual,expected:want||"not_membership",passed:matches(actual,want)};
 })}));
}

const json=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store","referrer-policy":"no-referrer"}});
// Owner-only QA copy. A reported transfer is not evidence of a slip or of funds.
const slipReplies=Object.freeze({
 unassigned:"รบกวนเลือกงานที่ต้องการแจ้งชำระให้ผมหน่อยนะครับ ไม่ต้องโอนซ้ำครับ"
});
// A/C only. The pinned reader validates these exact fixture amounts
// (satang, zero credit) before recording the job reference. Reject version drift.
const fixtureVersion="391d52e9-151d-4263-a6de-e1c8f228a253";
const fixtures={
 A:{total:1230000,deposit:400000,paid:400000,slip:830000},
 C:{total:2000000,deposit:600000,paid:0,slip:600000}
};
const baht=satang=>(satang/100).toLocaleString("th-TH")+" บาท";
function jobView(job,state) {
 if(state==="unassigned")return {state,answer:slipReplies.unassigned,balanceSatang:null,action:null};
 const f=fixtures[job];
 // Each scenario starts from the original ledger. A's deposit is already included.
 const confirmed=state==="settled"?f.total:state==="deposit"?f.deposit:f.paid;
 const balanceSatang=f.total-confirmed;
 const remaining=baht(balanceSatang);
 let answer;
 switch(state){
   case "due":answer="งาน "+job+" คงเหลือ "+remaining+" ครับ เลือกงานใน MY MMD เพื่อดูยอดที่ต้องชำระได้เลยครับ";break;
   case "reported":answer="รับทราบครับ งาน "+job+" มียอดคงเหลือก่อนตรวจ "+remaining+" ผมขอเช็กยอดให้ก่อนนะครับ ไม่ต้องโอนซ้ำครับ";break;
   case "received":answer="ผมได้รับสลิปงาน "+job+" จำนวน "+baht(f.slip)+" แล้วครับ ขอเวลาตรวจยอดสักครู่นะครับ ยอดคงเหลือก่อนตรวจ "+remaining+" ยังไม่ได้หักสลิปนี้ครับ ไม่ต้องโอนซ้ำครับ";break;
   case "deposit":answer="ผมตรวจสอบยอดมัดจำเรียบร้อยแล้วครับ งาน "+job+" รับมัดจำ "+baht(confirmed)+" ยอดคงเหลือ "+remaining+" ดูรายละเอียดใน MY MMD ได้เลยครับ";break;
   case "settled":answer="งาน "+job+" ผมตรวจสอบยอดรวม "+baht(confirmed)+" เรียบร้อยแล้วครับ งานนี้ชำระครบแล้ว คงเหลือ "+remaining+" ครับ";break;
   default:throw Error("unknown QA state");
 }
 const action=balanceSatang>0&&(state==="due"||state==="deposit")?"ดูยอดงานจอง":null;
 return {state,answer,balanceSatang,action};
}
function jobExamples(){
 return Object.fromEntries(["A","C"].map(job=>[job,Object.fromEntries(
   ["reported","received","deposit","settled","unassigned"].map(state=>[state,jobView(job,state)])
 )]));
}
function jobReply(qaJob,reason,reportedAt) {
 // The account, typed job, reference, outcome and freshness are checked before this point.
 if(reason==="qa_job_confirmed")return qaJob==="C"?"deposit":"settled";
 if(reason==="qa_job_review")return "received";
 if(reportedAt!==null)return "reported";
 return "due";
}
const creditBVersion="e998f4c0-2600-4b8e-a0f0-7e49974eac4a";
function previewCreditB(observation){
 const v=observation?.amounts,at=observation?.at;
 const remainingMs=1800000-(Date.now()-Date.parse(at));
 if(observation?.workerVersion!==creditBVersion||observation?.account!=="primary"||
    observation?.job!=="QA-B"||observation?.login!=="session_verified"||
    typeof at!=="string"||!Number.isSafeInteger(remainingMs)||remainingMs<=0||remainingMs>1800000||
    !v||v.total!==2500000||v.deposit!==500000||v.final!==650000||v.paid!==v.deposit+v.final||
    v.creditPaid!==1000000||v.creditBonus!==350000||v.credit!==v.creditPaid+v.creditBonus||
    v.left!==0||v.total!==v.paid+v.credit)
   return json({ok:false,error:"qa_job_not_proven"},409);
 const answer="งาน B ราคา "+baht(v.total)+" ชำระแล้ว "+baht(v.paid)+" ใช้เครดิต "+baht(v.credit)+
   " (เครดิตซื้อ "+baht(v.creditPaid)+" และเครดิตโบนัส "+baht(v.creditBonus)+") ชำระครบแล้ว คงเหลือ "+baht(v.left)+" ครับ";
 return json({ok:true,mode:"job_simulation",send_enabled:false,production_write:false,qaJob:"B",at,remainingMs,
   reason:"qa_credit_observed",state:"settled",reportedAt:null,answer,balanceSatang:v.left,creditSatang:v.credit,action:null});
}
// A read-only replay of an Owner-visible QA observation, never a payment authority.
async function previewJob(req,actor,env,input) {
 const {qaJob,text,reportedAt}=input;
 if(!["A","B","C"].includes(qaJob)||Object.keys(input).length!==3||
    !(reportedAt===null||Number.isSafeInteger(reportedAt)))return json({ok:false},400);
 if(qaJob==="B"){
   if(text!=="ตรวจเครดิตงาน B"||reportedAt!==null)return json({ok:false},400);
   const evidence=await readKenjiPaymentQaEvidence(new Request(new URL("?view=payment-evidence",req.url)),actor,env,true);
   if(!evidence.ok)return evidence;
   return previewCreditB((await evidence.json()).creditJob);
 }
 const command=qaJob==="A"?"ชำระส่วนที่เหลือ":"มัดจำงาน";
 if(![command,"ส่งสลิปแล้ว","โอนแล้ว"].includes(text))return json({ok:false},400);
 const evidence=await readKenjiPaymentQaEvidence(new Request(new URL("?view=payment-evidence",req.url)),actor,env);
 if(!evidence.ok)return evidence;
 const id=qaJob==="A"?"job-final":"job-deposit";
 const row=(await evidence.json()).rows.find(r=>r.id===id)?.result;
 const now=Date.now();
 // maskRef("QA-H-A-final" / "QA-M-C-deposit") from isolated QA evidence v1.
 const observedAt=Date.parse(row?.at);
 const remainingMs=30*60*1000-(now-observedAt);
 const expectedRef=qaJob==="A"?"QA#933528cbffed49dd":"QA#f81da2fd78d3c46b";
 const fullC=qaJob==="C"&&row?.reason==="qa_job_confirmed"&&row.refs?.length===2&&row.refs[1]==="QA#d9fa13ad696915b2";
 if(!row||row.workerVersion!==fixtureVersion||row.account!==(qaJob==="A"?"secondary":"primary")||row.login!=="session_verified"||row.httpStatus!==200||
    row.refs.length!==(fullC?2:1)||row.refs[0]!==expectedRef||!Number.isFinite(observedAt)||observedAt>now||remainingMs<=0||
    !["qa_job_due","qa_job_review","qa_job_confirmed"].includes(row.reason)||
    row.outcome!==(row.reason==="qa_job_confirmed"?"pass":"observed"))
   return json({ok:false,error:"qa_job_not_proven"},409);
 // An untrusted timestamp can only suppress a simulated action, never enable one.
 if(reportedAt!==null&&(reportedAt<0||reportedAt>now))return json({ok:false},400);
 // Keep the pause per job until reset or stronger evidence. Never revive a CTA on a timer.
 const reportTime=text===command?reportedAt:now;
 const state=fullC?"settled":jobReply(qaJob,row.reason,reportTime);
 return json({ok:true,mode:"job_simulation",send_enabled:false,production_write:false,
   qaJob,at:row.at,remainingMs,reason:row.reason,...(fullC?{finalConfirmed:true}:{}),reportedAt:reportTime,...jobView(qaJob,state)});
}
export async function handleMembershipQa(req,actor,env={}){
  if (req.headers.has("X-Kenji-QA-View")) {
    const url = new URL(req.url);
    if (req.method !== "GET") return json({ok:false,error:"method_not_allowed"},405);
    if (url.pathname !== OA_QA_PATH || url.search || req.headers.get("X-Kenji-QA-View") !== "payment-evidence") return json({ok:false,error:"invalid_query"},400);
    url.search = "?view=payment-evidence";
    const origin = req.headers.get("origin");
    return readKenjiPaymentQaEvidence(new Request(url,{headers:origin === null ? {} : {origin}}),actor,env);
  }
 if(new URL(req.url).searchParams.has("view"))return readKenjiPaymentQaEvidence(req,actor,env);
 if(!actor?.id) return json({ok:false,error:"unauthorized"},401);
 if(String(actor.role||"").trim().toLowerCase()!=="owner") return json({ok:false,error:"owner_required"},403);
 if(req.method==="GET") return json({ok:true,mode:"source_preview",send_enabled:false,production_write:false,cases:membershipQaSuite(),slipExamples:jobExamples()});
 if(req.method!=="POST") return json({ok:false,error:"method_not_allowed"},405);
 if(req.headers.get("origin")!==new URL(req.url).origin || !/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||"")) return json({ok:false,error:"same_origin_json_required"},403);
 let payload;
 try{const body=await req.text();if(body.length>1024) return json({ok:false,error:"input_too_long"},400);payload=JSON.parse(body);}catch{return json({ok:false,error:"invalid_json"},400);}
 if(payload && Object.hasOwn(payload,"qaJob"))return previewJob(req,actor,env,payload);
 if(!payload || typeof payload.text!=="string" || !payload.text.trim() || payload.text.length>80 || Object.keys(payload).some(k=>k!=="text")) return json({ok:false,error:"invalid_text"},400);
 const result=previewMembershipSource(payload.text);
 // The free-text box has no selected job. Never associate it with the last job opened.
 if(result.choice==="reported"){
   result.scope="unassigned_job_preview";
   result.message={type:"text",text:slipReplies.unassigned};
 }
 return json({ok:true,mode:"source_preview",send_enabled:false,production_write:false,result});
}

export async function attachMembershipQa(response){
 if(response.status!==200 || !response.headers.get("content-type")?.includes("text/html"))return response;
 const html=await response.text();
 const script="<style id=\"kenji-oa-qa-style\">"+KENJI_OA_QA_CSS+"</style><script>"+KENJI_OA_QA_SCRIPT+"</script>";
 const headers=new Headers(response.headers);headers.delete("content-length");headers.delete("etag");headers.delete("content-encoding");headers.set("cache-control","private, no-store");
 return new Response(html.replace(/<\/body>/i,script+"</body>"),{status:response.status,headers});
}

