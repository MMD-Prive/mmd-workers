import {classifyPaymentOpsRoute} from "../../../shared/payment-intelligence.mjs";
import {runConciergeCheck} from "./check-post-payment-4035.mjs";
const api="https://api.line.me/v2/bot/";
const validId=x=>typeof x==="string"&&/^U[0-9a-f]{32}$/i.test(x);

export async function verifyQA(env,links,raw,sig){
  const secret=env.QA_KENJI_LINE_CHANNEL_SECRET?.trim();
  if(env.QA_ENABLED!=="true"||env.QA_LIFF_ID!=="2012247942-w3oDpgpB"||!secret||!env.QA_KENJI_LINE_ACCESS_TOKEN||
    links.length!==2||links[0][0]!==env.QA_LINE_SUBJECT||links[0][1]!=="qa-private-line-fixture"||
    links[1][1]!=="qa-private-line-second-fixture"||!validId(links[1][0])||links[0][0].toLowerCase()===links[1][0].toLowerCase())return {status:503};
  if(!(raw instanceof ArrayBuffer)||raw.byteLength===0||raw.byteLength>65536)return {status:400};
  if(typeof sig!=="string"||!/^[A-Za-z0-9+/]{43}=$/.test(sig))return {status:400};
  if(secret===env.QA_KENJI_LINE_ACCESS_TOKEN.trim()||/\s/.test(secret))return {status:500};
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("HMAC",key,Uint8Array.from(atob(sig),x=>x.charCodeAt(0)),raw))return {status:401};
  const data=JSON.parse(new TextDecoder().decode(raw)),id=links[1][0];
  if(!Array.isArray(data.events)||!validId(data.destination))return {status:400};
  // Signed LINE verification has no events. Do not wait for secondary API calls.
  if(data.events.length===0)return {status:200,ids:[]};
  const headers={Authorization:"Bearer "+env.QA_KENJI_LINE_ACCESS_TOKEN.trim().replace(/^Bearer +/i,"")};
  const get=async url=>fetch(url,{headers,redirect:"manual"});
  const botResponse=await get(api+"info");
  if(!botResponse.ok)return {status:502};
  const info=await botResponse.json();
  if(info.userId!==data.destination||info.basicId!=="@009aubub"||info.displayName!=="KenjiQA")return {status:403};
  const events=data.events.filter(e=>e?.mode==="active"&&e.type==="message"&&e.source?.type==="user"&&e.source.userId===id&&
    e.message?.type==="image"&&e.message.contentProvider?.type==="line"&&/^\d{1,30}$/.test(e.message.id)&&
    e.deliveryContext?.isRedelivery===false&&typeof e.replyToken==="string"&&e.replyToken&&Math.abs(Date.now()-e.timestamp)<180000);
  if(!events.length)return {status:200,ids:[]};
  const p=await (await get(api+"profile/"+id)).json();
  if(p.userId!==id||p.displayName?.trim().toLowerCase()!=="hiright")return {status:403};
  return {status:200,ids:events.map(e=>e.message.id),events,headers,get};
}

export async function qaMedia(auth,id){
  if(!auth.ids?.includes(id))return null;
  const r=await auth.get("https://api-data.line.me/v2/bot/message/"+id+"/content");
  if(!r.ok||Number(r.headers.get("content-length"))>4194304)return null;
  const type=r.headers.get("content-type")?.split(";")[0];
  if(!["image/jpeg","image/png","image/webp"].includes(type))return null;
  const bytes=await r.arrayBuffer();
  return bytes.byteLength&&bytes.byteLength<=4194304?{type,bytes}:null;
}

export async function qaReceiptPreview(auth,id,amount,paidAt){
  const event=auth.events?.find(e=>e.message.id===id);
  if(!event)return false;
  const route=classifyPaymentOpsRoute({amount_thb:amount});
  const {inferred_package_code:pkg,inferred_intent:intent}=route.inference??{};
  const hasAmount=Number.isFinite(amount)&&amount>0;
  const hasTime=typeof paidAt==="string"&&/T.*(Z|[+-]\d\d:\d\d)$/.test(paidAt)&&Number.isFinite(Date.parse(paidAt));
  const time=hasTime?new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"medium",timeZone:"Asia/Bangkok"}).format(new Date(paidAt)):"";
  let message=!hasAmount?(hasTime?"อ่านเวลาไทยได้ "+time+" แต่ไม่พบยอดเงิน":"ไม่พบยอดเงินและเวลาโอน"):
    !hasTime?"อ่านยอดได้ "+amount+" บาท แต่ไม่พบเวลาโอน":"อ่านได้ "+amount+" บาท เวลาไทย "+time+" ราคายังระบุแพ็กเกจไม่ได้";
  message+=" กรุณาตรวจสลิปอีกครั้ง";
  if(hasAmount&&Number.isInteger(amount)&&hasTime&&
     ["premium","standard"].includes(pkg)&&["signup","renewal"].includes(intent)){
    const result=await runConciergeCheck();
    const flow=result.cases.find(c=>c.pkg===pkg&&c.intent===intent);
    const steps=flow?.steps.map(s=>s.key??s);
    if(!result.ok||!result.simulation||!["receipt",...(intent==="signup"?["rules","grant-drive","approveChatJoinRequest"]:["new-faces","retain-drive","retain-telegram"])].every(x=>steps?.includes(x)))return false;
    message="อ่านได้ "+amount+" บาท เวลาไทย "+time+" ราคาตรงกับ "+pkg+" "+(intent==="signup"?"สมัครใหม่":"ต่ออายุ")+" เบื้องต้น\nทดสอบขั้นตอนจำลองใบรับเงินและสิทธิ์ Drive / Telegram ผ่าน";
  }
  const res=await fetch(api+"message/reply",{method:"POST",redirect:"manual",headers:{...auth.headers,"Content-Type":"application/json"},
    body:JSON.stringify({replyToken:event.replyToken,messages:[{type:"text",text:"[KenjiQA] "+message+"\nยังไม่ยืนยันเงินเข้า ไม่มีการเปิดสิทธิ์จริง"}]})});
  return res.ok;
}
