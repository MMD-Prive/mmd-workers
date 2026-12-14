import {oaMembershipChoice,oaMembershipDecision,oaMembershipGrant,oaMembershipMessage} from "../../member-dashboard-chat-worker/src/kenji-oa-membership.mjs";

export const OA_QA_PATH="/v1/admin/kenji/qa/line-oa";
const fixtureEnv=Object.freeze({KENJI_LINE_REPLY_CATEGORY_MODE:"approved_qa_promo",KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:"true"});
const app="https://miniapp.line.me/2010862595-yT4DCEMc/";
const signup=["สมัครสมาชิก",app+"?intent=signup&view=signup"];
const plans=["เลือกแพ็กเกจสมาชิก",app+"?intent=signup&view=signup&world=private"];
const renew=["ต่ออายุสมาชิก",app+"?intent=renew&view=package"];
const expected={
  signup:{title:"สมัครสมาชิก",text:"ยืนยันตัวตนด้วย LINE แล้วเลือกแพ็กเกจได้เลยครับ หากเคยเป็นสมาชิกแล้ว ให้ใช้บัญชีเดิมต่ออายุครับ",links:[signup,renew]},
  buy:{title:"ซื้อแพ็กเกจ",text:"สมาชิกใหม่เลือก Standard หรือ Premium ได้เลยครับ ถ้าเคยเป็นสมาชิก ให้ต่ออายุด้วย LINE บัญชีเดิม\n\nแพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ",links:[plans,renew]},
  plans:{title:"แพ็กเกจสมาชิก",text:"สมาชิกใหม่เลือก Standard หรือ Premium ได้เลยครับ ถ้าเคยเป็นสมาชิก ให้ต่ออายุด้วย LINE บัญชีเดิม",links:[plans,renew]},
  renew:{title:"ต่ออายุสมาชิก",text:"ใช้ LINE บัญชีเดิมเพื่อตรวจแพ็กเกจ ยอดชำระ และวันหมดอายุก่อนตัดสินใจครับ",links:[renew]},
  service:{text:"แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ",links:[]}
};
const cases=[
 ["A1","สมัครสมาชิก",[["สมัครสมาชิก","signup"]],"ภาพคำสั่ง การ์ด 2 ปุ่ม และ Mini App หลังเปิด"],
 ["A2","เลือกแพ็กเกจ",[["ซื้อแพ็กเกจ","buy"],["ซื้อแพคเกจ","buy"]],"ภาพทั้งสองคำสะกดและปุ่มครบ"],
 ["A3","ระบุแพ็กเกจสมาชิก",[["ดูแพ็กเกจสมาชิก","plans"]],"ภาพหัวข้อ ข้อความและ 2 ปุ่ม"],
 ["A4","ต่ออายุด้วยบัญชีเดิม",[["ต่ออายุสมาชิก","renew"]],"ภาพการ์ดปุ่มเดียวและหน้าต่ออายุบัญชี B"],
 ["A5","แพ็กเกจบริการ",[["ซื้อแพ็กเกจบริการ","service"]],"ข้อความล้วน ไม่มี URL หรือปุ่ม"],
 ["A6","คำลงท้าย ช่องว่าง และภาษาอังกฤษ",[["สมัครสมาชิกค่ะ","signup"],["ขอซื้อแพ็คเกจนะครับ","buy"],["ต่ออายุ สมาชิก ครับ","renew"],["REGIS","signup"],["RENEW","renew"],["PACKAGE","buy"]],"ภาพผลแยกทุกคำ"],
 ["B1","ปุ่มสมัครและเลือกแพ็กเกจ",[],"บัญชี A เปิดทั้งสองปุ่ม ยืนยัน LINE ไม่วน Login ไม่ 404 ตรวจ URL และ world=private ก่อน redirect"],
 ["B2","ตัวตนและข้อมูลต่ออายุ",[],"บัญชี B เปิดต่ออายุจากทุกการ์ด เทียบแพ็กเกจ ยอด และวันหมดอายุ; ไม่พบข้อมูลให้ติดเงื่อนไข"],
 ["B3","บัญชี A/B และกลับเข้าแอป",[],"ใช้สองเซสชัน เปิดลิงก์เดียวกัน ปิด/เปิดใหม่ ไม่เห็นข้อมูลข้ามบัญชี ไม่เกิดสิทธิ์หรือยอดโดยไม่ยืนยัน"],
 ["C1","ข้อความที่ไม่ใช่คำสั่งตรง",[["สมัครสมาชิกแล้ว",""],["สมัครสมาชิก ส่งสลิป",""],["สนใจสมัครสมาชิก",""],["ต่ออายุสมาชิก?amount=1",""],["ซื้อแพ็กเกจ https://example.org",""]],"ไม่เข้า card #3545; OA เส้นทางเดิมอาจตอบได้ ห้ามใช้ URL/ยอดจากข้อความ"],
 ["C2","เจ้าหน้าที่รับช่วง",[],"รับช่วงแล้วส่งสมัครสมาชิก Kenji ไม่แทรก; คืนบอตแล้วส่งใหม่ ตรวจเวลาทั้งสองช่วง"],
 ["C3","My Status / CARE BACK / Rich Menu",[],"เทียบเส้นทางเดิมและโปรที่อนุมัติปัจจุบัน ไม่ยืนยันเส้นตายเก่าโดยไม่มีหลักฐาน"],
 ["C4","คำตอบซ้ำและจำนวนปุ่ม",[],"ข้อความใหม่ได้หนึ่งคำตอบ ไม่ส่งซ้ำต่อ webhook เดิม; ปุ่มตรง URL ไม่ไป QA/checkout โดยตรง"]
];

export function previewMembershipSource(text) {
  const event={type:"message",source:{type:"user"},message:{type:"text",text}};
  const choice=oaMembershipChoice(event,fixtureEnv);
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
export async function handleMembershipQa(req,actor){
 if(!actor?.id) return json({ok:false,error:"unauthorized"},401);
 if(String(actor.role||"").trim().toLowerCase()!=="owner") return json({ok:false,error:"owner_required"},403);
 if(req.method==="GET") return json({ok:true,mode:"source_preview",send_enabled:false,production_write:false,cases:membershipQaSuite()});
 if(req.method!=="POST") return json({ok:false,error:"method_not_allowed"},405);
 if(req.headers.get("origin")!==new URL(req.url).origin || !/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||"")) return json({ok:false,error:"same_origin_json_required"},403);
 let payload;
 try{const body=await req.text();if(body.length>1024) return json({ok:false,error:"input_too_long"},400);payload=JSON.parse(body);}catch{return json({ok:false,error:"invalid_json"},400);}
 if(!payload || typeof payload.text!=="string" || !payload.text.trim() || payload.text.length>80 || Object.keys(payload).some(k=>k!=="text")) return json({ok:false,error:"invalid_text"},400);
 return json({ok:true,mode:"source_preview",send_enabled:false,production_write:false,result:previewMembershipSource(payload.text)});
}

function qaUi(){
  const url="/internal/admin/kenji?view=qa",api="/v1/admin/kenji/qa/line-oa";
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const add=(parent,tag,text)=>{const n=el(tag,text);parent.append(n);return n;};
  const link=el("a","LINE OA QA · #3545");link.href=url;
  link.style.cssText="display:inline-block;background:#d7bb83;color:#20170e;padding:10px 14px;border-radius:9px;font:600 14px system-ui;text-decoration:none";
  if(new URL(location.href).searchParams.get("view")!=="qa"){
    const nav=document.querySelector(".ka__nav");
    if(nav)nav.append(link);else {link.style.position="fixed";link.style.bottom="max(16px,env(safe-area-inset-bottom))";link.style.right="16px";link.style.zIndex="999";document.body.append(link);}
    return;
  }
  const tab=document.querySelector('.ka__nav [data-tab="qa"]');if(tab)tab.click();
  const panel=document.querySelector('[data-panel="qa"]')||document.body;
  const box=el("section");box.id="kenjiOa3545Qa";box.className="ka__card";
  box.style.cssText="margin:16px auto;padding:18px;max-width:1000px;color:#f8efe1;background:#181410;border:1px solid #594a36;border-radius:14px;font:15px/1.6 system-ui;overflow-wrap:anywhere";
  panel.prepend(box);
  add(box,"h2","LINE OA · Membership QA #3545");
  add(box,"p","ตรวจจากโมดูลคำสั่งเดียวกับ Chat Worker ใน build นี้ ไม่ใช่การอ่าน Production version หรือผล LINE จริง · SEND LOCKED · ไม่มีการสร้างยอด ให้สิทธิ์ หรือส่งข้อความ");
  const bar=add(box,"div");bar.style.cssText="display:flex;gap:8px;flex-wrap:wrap";
  function button(parent,text,fn){const b=add(parent,"button",text);b.type="button";b.style.cssText="padding:10px 12px;border-radius:8px;border:1px solid #927b56;background:#282117;color:#f8efe1;cursor:pointer;font:inherit";b.onclick=fn;return b;}
  const status=add(box,"p","ยังไม่ทดสอบ");status.setAttribute("role","status");
  const field=add(box,"input");field.placeholder="พิมพ์คำสั่งทดลอง (ไม่ใส่ข้อมูลลูกค้า)";field.maxLength=80;field.style.cssText="width:100%;box-sizing:border-box;padding:10px;margin:8px 0;background:#241d17;color:inherit;border:1px solid #927b56;border-radius:8px";
  const custom=add(box,"div"),results=add(box,"div");let suite=[],busy=false;
  function msg(parent,r){
    const card=add(parent,"div");card.style.cssText="padding:10px;margin:8px 0;border:1px solid #6f5b40;border-radius:9px";
    add(card,"strong",r.text);
    if("passed" in r)add(card,"p",r.passed?"Source check: ผ่าน":"Source check: ไม่ผ่าน");
    const m=r.message;
    if(!m){add(card,"p","ไม่มีการ์ดจากโมดูลสมาชิก (ไม่สรุปว่า OA จะเงียบ)");return;}
    if(m.type==="text"){add(card,"p",m.text);return;}
    for(const line of m.contents?.body?.contents||[])add(card,line.weight==="bold"?"strong":"p",line.text);
    for(const b of m.contents?.footer?.contents||[]){
      const a=b.action;if(a?.type!=="uri")continue;
      const label=add(card,"p",a.label+" · "+a.uri);label.style.fontSize="13px";
      const allowed=new Set(["https://miniapp.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup","https://miniapp.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup&world=private","https://miniapp.line.me/2010862595-yT4DCEMc/?intent=renew&view=package"]);
      if(allowed.has(a.uri)){const go=add(card,"a","เปิด Mini App จริง (ไม่ใช่ QA)");go.href=a.uri;go.target="_blank";go.rel="noopener noreferrer";go.style.color="#e4c68f";}
    }
  }
  async function call(options){const r=await fetch(api,{credentials:"same-origin",cache:"no-store",...options});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"source_unavailable");return d;}
  async function run(){if(busy)return;if(results.querySelector("select")&&!confirm("โหลดผลใหม่และล้างบันทึกบนหน้านี้?"))return;busy=true;status.textContent="กำลังตรวจ source";try{const d=await call();suite=d.cases;results.replaceChildren();let passed=0,total=0;
    for(const c of suite){const item=add(results,"details");item.dataset.case=c.id;item.style.cssText="margin:10px 0;padding:12px;border:1px solid #594a36;border-radius:9px";add(item,"summary",c.id+" · "+c.title+" · "+(c.checks.length?(c.checks.every(x=>x.passed)?"Source ผ่าน":"Source ไม่ผ่าน"):"LINE จริงเท่านั้น"));
      for(const check of c.checks){total++;if(check.passed)passed++;msg(item,check);}
      add(item,"p","หลักฐาน LINE จริง: "+c.evidence);const label=add(item,"label","ผล LINE จริง ");const select=add(label,"select");
      for(const v of ["ยังไม่ทดสอบ","ผ่าน","ไม่ผ่าน","ติดเงื่อนไข"]){const o=add(select,"option",v);o.value=v;}
      const note=add(item,"textarea");note.placeholder="ผลจริง / รหัสภาพ (ไม่ใส่ token หรือข้อมูลลูกค้า)";note.maxLength=1000;note.style.cssText="display:block;width:100%;box-sizing:border-box;margin-top:8px;padding:8px;background:#241d17;color:inherit;border:1px solid #927b56";
      select.onchange=()=>{if(select.value==="ผ่าน"&&!note.value.trim()){select.value="ติดเงื่อนไข";alert("ระบุหลักฐาน LINE จริงก่อนเลือกผ่าน");}};
    }status.textContent="Source "+passed+"/"+total+" คำ · 13 เคส LINE จริงยังต้องตรวจแยก";
  }catch(e){status.textContent="ตรวจไม่ได้ · "+e.message;}finally{busy=false;}}
  button(bar,"Run 13 cases",run);
  button(bar,"ลองคำสั่ง",async()=>{custom.replaceChildren();try{const d=await call({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:field.value.trim()})});msg(custom,d.result);}catch(e){add(custom,"p","ตรวจไม่ได้ · "+e.message);}});
  button(bar,"ดาวน์โหลดผล QA",()=>{if(!suite.length){status.textContent="Run cases ก่อน";return;}const evidence=[...results.querySelectorAll("[data-case]")].map(n=>({id:n.dataset.case,status:n.querySelector("select").value==="ผ่าน"&&!n.querySelector("textarea").value.trim()?"ติดเงื่อนไข":n.querySelector("select").value,note:n.querySelector("textarea").value}));const blob=new Blob([JSON.stringify({recorded_at:new Date().toISOString(),scope:"source_preview_not_live",send_enabled:false,suite,evidence},null,2)],{type:"application/json"});const href=URL.createObjectURL(blob);const a=el("a");a.href=href;a.download="Kenji-3545-QA.json";a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);});
  add(box,"p","ตรวจผล LINE จริงและเก็บหลักฐานก่อนกลับไป Use Live ตาม workflow เดิม; หน้านี้ไม่อนุมัติ release หรือแก้ Knowledge และไม่บังคับ gate การ publish ของระบบเดิม");
  const back=add(box,"a","กลับ Knowledge / Use Live เดิม");back.href="/internal/admin/kenji?view=knowledge";back.style.color="#e4c68f";
}

export async function attachMembershipQa(response){
 if(response.status!==200 || !response.headers.get("content-type")?.includes("text/html"))return response;
 const html=await response.text();
 const script="<script>document.addEventListener('DOMContentLoaded',function(){("+qaUi.toString()+")();});</script>";
 const headers=new Headers(response.headers);headers.delete("content-length");headers.delete("etag");headers.set("cache-control","private, no-store");
 return new Response(html.replace(/<\/body>/i,script+"</body>"),{status:response.status,headers});
}
