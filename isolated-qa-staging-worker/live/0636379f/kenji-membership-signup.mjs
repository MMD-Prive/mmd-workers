import {handleRc22Qa} from "./liff2027-rc22-qa.mjs";
import {homeGrants,confirmedStatusText as statusText3943} from './home-grants.mjs';
import {qaGrant} from './signup-confirm.mjs';
import {runSignup22PostPaymentCheck,runEliteCardPreview,runStatusCards} from './pr3943/isolated-qa-staging-worker/qa/kenji-membership/post-payment-projection-3943.mjs';
import {screen,script,art} from "./signup-screens22.mjs";
// QA-only handoff. Keep the existing LIFF ID, payment assets and checkout owner.
const ORIGIN = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const LIFF = "2012247942-w3oDpgpB", CHANNEL = "2012247942";
const ENTRY = "/member/liff?intent=signup&view=signup&world=private";
const ROOT = "/qa/kenji-membership/signup";
const TIERS = ["standard", "premium"];
const RECEIPT_REF = /^QA-[a-f0-9-]{36}$/;
const savedText = value => typeof value === "string" && value.length > 0 && value.length <= 240
  && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
// A display projection of the owner-indexed receipt, never a replacement offer.
function existingSignupReceipt(record, tier) {
  if (!record) return null;
  const offer = record.offer;
  if (record.packageCode !== tier || !RECEIPT_REF.test(record.ref || "")
      || !Number.isSafeInteger(offer?.amountThb) || offer.amountThb <= 0) throw Error("invalid saved receipt");
  const total = savedText(offer.total) ?? (Number.isSafeInteger(offer.totalYears) && offer.totalYears > 0 ? offer.totalYears + " ปี" : null);
  const bonus = savedText(offer.bonus) ?? (Number.isSafeInteger(offer.bonusDays) && offer.bonusDays > 0 ? "เพิ่ม " + offer.bonusDays + " วัน" : null);
  return {ref:record.ref,amount_thb:offer.amountThb,total,bonus,
    view_url:"/qa/kenji-cta/private-new/checkout/" + tier + "?ref=" + encodeURIComponent(record.ref) + "&view=receipt"};
}
const headers = {"Cache-Control":"no-store", "Referrer-Policy":"no-referrer", "X-Content-Type-Options":"nosniff"};
const json = (body, status=200) => Response.json(body,{status,headers});
const fail = (status,stage) => json({ok:false,stage,simulation:true,production_write:false},status);
const enabled = env => env.QA_ENABLED==="true" && env.MY_MMD_QA_MEMBER_SESSION==="true" && env.QA_LIFF_ID===LIFF && env.QA_LINE_CHANNEL_ID===CHANNEL;
const MAX_IMAGE = 1024*1024, MAX_ENCODED = 4*Math.ceil(MAX_IMAGE/3);
// Verify the container, including chunk/segment boundaries. Never trust a file
// extension, accept remote URLs, or render the uploaded bytes as a document.
function pngImage(b,v){
  if(v.getUint32(0)!==0x89504e47||v.getUint32(4)!==0x0d0a1a0a)return false;
  let pixels=false;
  for(let i=8;i+12<=b.length;){
    const n=v.getUint32(i),type=v.getUint32(i+4),end=i+8+n;
    if(end+4>b.length)return false;
    if(i===8){
      if(type!==0x49484452||n!==13||!v.getUint32(16)||!v.getUint32(20)||
        ![1,2,4,8,16].includes(b[24])||![0,2,3,4,6].includes(b[25])||b[26]||b[27]||b[28]>1)return false;
    }else if(type===0x49484452)return false;
    let crc=-1;
    for(let k=i+4;k<end;k++){
      crc^=b[k];
      for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    if((~crc>>>0)!==v.getUint32(end))return false;
    if(type===0x49444154&&n>0)pixels=true;
    if(type===0x49454e44)return pixels&&n===0&&end+4===b.length;
    i=end+4;
  }
  return false;
}
function jpegImage(b,v){
  if(v.getUint16(0)!==0xffd8)return false;
  let frame=false,scan=false,i=2;
  while(i<b.length-1){
    if(b[i++]!==255)return false;
    while(b[i]===255)i++;
    const tag=b[i++];
    if(tag===0xd9)return scan&&i===b.length;
    if(tag===0xd8||!tag||i+2>b.length)return false;
    const size=v.getUint16(i);
    if(size<2||i+size>b.length)return false;
    if([0xc0,0xc1,0xc2].includes(tag)){
      if(size<11||!v.getUint16(i+3)||!v.getUint16(i+5)||size!==8+3*b[i+7])return false;
      frame=true;
    }
    i+=size;
    if(tag===0xda){
      if(!frame||size<8||size!==6+2*b[i-size+2])return false;
      const start=i;
      while(i<b.length-1){
        if(b[i]!==255)i++;
        else if(b[i+1]===0||(b[i+1]>=0xd0&&b[i+1]<=0xd7))i+=2;
        else break;
      }
      if(i===start)return false;
      scan=true;
    }
  }
  return false;
}
function decodeProof(value){
  if(typeof value!=="string"||value.length>MAX_ENCODED||value.length%4)return null;
  let raw;
  try{raw=atob(value)}catch{return null}
  if(raw.length<16||raw.length>MAX_IMAGE||btoa(raw)!==value)return null;
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const view=new DataView(bytes.buffer);
  const mime=pngImage(bytes,view)?"image/png":jpegImage(bytes,view)?"image/jpeg":null;
  return mime?{bytes,mime}:null;
}
// One R2 object is both the immutable evidence and its pending-review lock.
// Checkout records, memberships and customer notifications are never updated.
function proofKey(account,plan){
  return "kenji-membership/proof/v1/"+account.accountKey+"/"+plan.package_code+"/"+plan.ref;
}
async function withProof(account,plan){
  if(!plan.ref)return plan;
  const entry=await account.storage.head(proofKey(account,plan));
  if(!entry)return plan;
  const meta=entry.customMetadata;
  if(meta?.state!=="pending_review"||meta.ref!==plan.ref||meta.tier!==plan.package_code||
     meta.amount!==String(plan.existing_receipt?.amount_thb??plan.amount_thb)||
     !Number.isSafeInteger(entry.size)||entry.size<16||entry.size>MAX_IMAGE)throw Error("invalid QA proof");
  const pending={...plan,proof_pending:true};
  const grant=await qaGrant(account,pending,proofKey(account,pending));
  return grant?{...pending,grant}:pending;
}
async function saveProof(account,plan,input){
  if(!plan.ref||input.ref!==plan.ref||plan.review_required)return fail(409,"QA_RECEIPT");
  const image=decodeProof(input.image_base64);
  if(!image)return fail(400,"QA_IMAGE");
  if(!plan.proof_pending){
    const digest=await crypto.subtle.digest("SHA-256",image.bytes);
    const options={onlyIf:{etagDoesNotMatch:"*"},sha256:digest,
      httpMetadata:{contentType:image.mime},
      customMetadata:{state:"pending_review",ref:plan.ref,tier:plan.package_code,amount:String(plan.amount_thb)}};
    try{await account.storage.put(proofKey(account,plan),image.bytes,options)}
    catch{/* A lost response is resolved only by readback. Do not retry the write. */}
    if(!(await withProof(account,plan)).proof_pending)return fail(503,"QA_PROOF");
  }
  return json({ok:true,simulation:true,production_write:false,proof_pending:true,ref:plan.ref});
}
const business = ["intent","view","world","next","return_to","campaign","t","enroll","pilot","package_code","amount","ref"];
export function signupEntry(url, statusView=false) {
  if (!["/member/liff","/member/liff/"].includes(url.pathname)) return null;
  const direct = url.searchParams;
  const state = [...direct.getAll("liff.state"),...direct.getAll("liff_state")];
  const nested = state.map(s => new URLSearchParams(s.includes("?") ? s.slice(s.indexOf("?")+1) : s));
  const all = key => [...direct.getAll(key), ...nested.flatMap(p=>p.getAll(key))];
  if (statusView) {
    // Leave Home, account switching, commerce returns and campaigns on their original handlers.
    if (!all("intent").includes("status") || business.slice(3).some(k=>all(k).length)
        || (!all("world").length && !all("view").includes("overview"))
        || !all("view").every(v=>v==="overview"||v==="status")) return null;
    if (nested.some(p=>p.has("liff.state")||p.has("liff_state"))) return "invalid";
  } else if (!all("intent").includes("signup")) return null;
  if (state.length>1 || state.some(s=>!s.startsWith("?") && !s.startsWith("/?") && !s.startsWith("/member/liff?") && !s.startsWith("/member/liff/?") && !s.startsWith("intent="))) return "invalid";
  if (statusView) {
    const world=all("world")[0]??"private";
    return all("intent").every(v=>v==="status") && ["public","private"].includes(world)
      && all("world").every(v=>v===world) ? world : "invalid";
  }
  if (!all("intent").every(v=>v==="signup") || !all("view").every(v=>v==="signup")
      || business.slice(3).some(k=>all(k).length)) return "invalid";
  if (all("world").length && all("world").every(v=>v==="public")) return "public";
  if (!all("world").every(v=>v==="private")) return "invalid";
  return "signup";
}
const client = [
  "const status=document.querySelector(\"#signup-status\"), plans=document.querySelector(\"#signup-plans\"), result=document.querySelector(\"#signup-result\");",
  "const entry=location.origin+\"/member/liff?intent=signup&view=signup&world=private\", recoveryKey=\"mmd-qa-signup-line-recovery\";",
  "let token,busy=false,recovering=false,leaving=false;",
  "const money=n=>new Intl.NumberFormat(\"th-TH\").format(n)+\" บาท\";",
  "function item(parent,tag,content){const n=document.createElement(tag);n.textContent=content;parent.append(n);return n;}",
  "function receiptLink(p){",
  "  const r=p.existing_receipt;if(!r||r.ref!==p.ref||!/^QA-[a-f0-9-]{36}$/.test(r.ref)||![\"standard\",\"premium\"].includes(p.package_code))return null;",
  "  const expected=\"/qa/kenji-cta/private-new/checkout/\"+p.package_code+\"?ref=\"+encodeURIComponent(r.ref)+\"&view=receipt\";",
  "  return r.view_url===expected?expected:null;",
  "}",
  "function renderPlans(rows){",
  "  plans.replaceChildren();",
  "  for(const p of rows){",
  "    if(![\"standard\",\"premium\"].includes(p.package_code)||!Number.isSafeInteger(p.amount_thb)||p.amount_thb<=0||!Number.isSafeInteger(p.total_years)||p.total_years<1||!Number.isSafeInteger(p.bonus_days)||p.bonus_days<0)throw Error(\"QA_QUOTE\");",
  "    const card=item(plans,\"section\",\"\");card.className=\"panel\";item(card,\"h2\",p.package_code===\"standard\"?\"Standard\":\"Premium\");",
  "    item(card,\"p\",\"ข้อเสนอปัจจุบัน · \"+money(p.amount_thb)+\" / \"+p.total_years+\" ปี\"+(p.bonus_days?\" + \"+p.bonus_days+\" วัน\":\"\"));",
  "    if(p.ref){",
  "      item(card,\"p\",\"รายการ QA เดิม · \"+p.ref);",
  "      const r=p.existing_receipt,href=receiptLink(p);",
  "      if(href&&Number.isSafeInteger(r.amount_thb)&&r.amount_thb>0){",
  "        const terms=[r.total,r.bonus].filter(v=>typeof v===\"string\"&&v.length>0&&v.length<=240&&!/[\\u0000-\\u001f\\u007f]/.test(v));",
  "        item(card,\"p\",\"ตามรายการเดิม · \"+money(r.amount_thb)+(terms.length?\" · \"+terms.join(\" · \"):\"\"));",
  "        const link=item(card,\"a\",\"ดูรายการเดิม\");link.href=href;link.className=\"cta\";",
  "      }else item(card,\"p\",\"ยังเปิดรายการเดิมไม่ได้\");",
  "      if(p.review_required)item(card,\"p\",\"เงื่อนไขเดิมรอตรวจสอบ · เปิดดูได้โดยไม่เปลี่ยนรายการ\");",
  "      continue;",
  "    }",
  "    const b=item(card,\"button\",\"สร้างรายการชำระทดสอบ\");b.type=\"button\";b.className=\"cta\";b.disabled=p.review_required===true;b.onclick=()=>start(p.package_code);",
  "  }",
  "}",
  "function recoveryState(){try{return sessionStorage.getItem(recoveryKey);}catch{return null;}}",
  "function setRecovery(value){try{if(value===null)sessionStorage.removeItem(recoveryKey);else sessionStorage.setItem(recoveryKey,value);return true;}catch{return false;}}",
  "function isExpired(e){return e?.message===\"QA_TOKEN_EXPIRED\";}",
  "function offerRetry(message,action,label=\"ยืนยัน LINE ใหม่\"){",
  "  recovering=true;token=null;plans.replaceChildren();result.replaceChildren();result.hidden=true;",
  "  status.textContent=message;",
  "  // Use a real LIFF link on tap. Only copy the generated route, never the callback URL.",
  "  if(globalThis.liff?.isInClient?.()){",
  "    setRecovery(null);",
  "    const route=new URL(entry), link=new URL(\"https://liff.line.me/2012247942-w3oDpgpB/\");",
  "    for(const key of [\"intent\",\"view\",\"world\"])link.searchParams.set(key,route.searchParams.get(key));",
  "    const a=item(plans,\"a\",\"ยืนยันอีกครั้งใน LINE\");a.className=\"cta\";a.href=link.href;return;",
  "  }",
  "  const b=item(plans,\"button\",label);b.type=\"button\";b.className=\"cta\";",
  "  b.onclick=()=>{if(leaving)return;leaving=true;b.disabled=true;try{action();}catch{leaving=false;b.disabled=false;status.textContent=\"ยังเริ่มยืนยัน LINE ใหม่ไม่ได้ครับ กรุณาลองอีกครั้ง\";}};",
  "}",
  "function freshLogin(){",
  "  if(!setRecovery(\"pending\"))throw Error(\"QA_RECOVERY_STORAGE\");",
  "  try{if(liff.isLoggedIn())liff.logout();location.replace(entry);}catch(e){setRecovery(null);throw e;}",
  "}",
  "function expired(){offerRetry(\"เซสชัน LINE หมดอายุ กรุณายืนยันใหม่เพื่อกลับมายังรายการเดิมครับ\",freshLogin);}",
  "function cancelled(){offerRetry(\"การยืนยัน LINE ยังไม่สำเร็จ กรุณาลองใหม่ครับ\",freshLogin);}",
  "async function post(path,data){",
  "  const r=await fetch(path,{method:\"POST\",credentials:\"same-origin\",cache:\"no-store\",redirect:\"error\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify(data)});",
  "  let j;try{j=await r.json();}catch{throw Error(r.ok?\"QA_RESPONSE\":\"QA_HTTP_\"+r.status);}",
  "  if(!r.ok){",
  "    if(r.status===403&&((path===\"/member/api/liff/start\"&&j?.reason===\"token_expired\")||",
  "      ([\"/qa/kenji-membership/signup/quote\",\"/qa/kenji-membership/signup/start\",\"/qa/kenji-membership/signup/proof\"].includes(path)&&j?.stage===\"QA_TOKEN_EXPIRED\")))throw Error(\"QA_TOKEN_EXPIRED\");",
  "    if(r.status===403&&path===\"/member/api/liff/start\"&&j?.reason===\"identity_mismatch\")throw Error(\"QA_IDENTITY_MISMATCH\");",
  "    throw Error(\"QA_HTTP_\"+r.status);",
  "  }",
  "  if(j?.ok!==true)throw Error(\"QA_RESPONSE\");return j;",
  "}",
  "async function load(){",
  "  await liff.init({liffId:\"2012247942-w3oDpgpB\"});",
  "  if(recoveryState()===\"pending\"){",
  "    if(liff.isInClient()){expired();return;}",
  "    // Same clean-URL recovery as the existing MY MMD Verify shell. One user-initiated attempt.",
  "    if(!setRecovery(\"attempted\")){expired();return;}",
  "    if(liff.isLoggedIn())liff.logout();",
  "    liff.login({redirectUri:entry});return;",
  "  }",
  "  const params=new URL(location.href).searchParams;",
  "  if(params.has(\"error\")&&params.has(\"state\")){cancelled();return;}",
  "  if(!liff.isLoggedIn()){",
  "    if(recoveryState()===\"attempted\"||liff.isInClient()){cancelled();return;}",
  "    liff.login({redirectUri:entry});return;",
  "  }",
  "  token=liff.getIDToken();if(!token)throw Error(\"QA_LINE_TOKEN\");",
  "  await post(\"/member/api/liff/start\",{id_token:token,liff_intent:\"status\"});",
  "  const q=await post(\"/qa/kenji-membership/signup/quote\",{id_token:token});",
  "  if(!q.simulation||q.production_write!==false||!Array.isArray(q.plans))throw Error(\"QA_QUOTE\");",
  "  setRecovery(null);recovering=false;plans.replaceChildren();status.textContent=\"ยืนยันบัญชีทดสอบแล้วครับ\";",
  "  renderPlans(q.plans);",
  "}",
  "async function start(code){",
  "  if(busy||recovering||!token)return;busy=true;",
  "  for(const b of plans.querySelectorAll(\"button\"))b.disabled=true;",
  "  try{",
  "    const r=await post(\"/qa/kenji-membership/signup/start\",{id_token:token,package_code:code});",
  "    if(!r.simulation||r.production_write!==false||!r.receipt?.ref)throw Error(\"QA_RECEIPT\");",
  "    result.replaceChildren();item(result,\"h2\",\"รายการชำระทดสอบ\");item(result,\"p\",r.receipt.package_code.toUpperCase()+\" · \"+money(r.receipt.amount_thb));item(result,\"p\",\"เลขอ้างอิง \"+r.receipt.ref);item(result,\"p\",\"ยังไม่ชำระเงินจริง · ไม่เพิ่มสิทธิ์สมาชิก\");result.hidden=false;status.textContent=\"สร้างหรือเปิดรายการ QA เดิมสำเร็จครับ\";",
  "  }catch(e){if(isExpired(e))expired();else status.textContent=\"ยังเปิดรายการไม่ได้ · \"+e.message;}",
  "  finally{busy=false;if(!recovering)await refresh();}",
  "}",
  "async function refresh(){",
  "  if(recovering||!token)return;",
  "  try{const q=await post(\"/qa/kenji-membership/signup/quote\",{id_token:token});if(!q.simulation||q.production_write!==false||!Array.isArray(q.plans))throw Error(\"QA_QUOTE\");renderPlans(q.plans);}",
  "  catch(e){if(isExpired(e))expired();else status.textContent=\"กรุณาเปิดหน้านี้ผ่าน LINE อีกครั้งครับ\";}",
  "}",
  "load().catch(e=>{",
  "  if(isExpired(e))expired();",
  "  else if(e.message===\"QA_IDENTITY_MISMATCH\")status.textContent=\"บัญชี LINE นี้ยังไม่ได้รับอนุญาตสำหรับ QA ครับ\";",
  "  else status.textContent=\"ยืนยัน LINE หรืออ่านรายการ QA ไม่สำเร็จ · \"+e.message;",
  "});"
].join("\n");
export async function handleKenjiSignupQa(request,env,{verifyLineToken,verifiedHomeAccount,readSmallBody,checkout}) {
  const url=new URL(request.url);
  if(url.origin!==ORIGIN)return null;
  if(url.pathname===ROOT+'/post-payment-check'){
    if(!enabled(env))return fail(503,'QA_DISABLED');
    if(request.method!=='GET')return fail(405,'QA_METHOD');
    if((function isStatusQuery(url){
  const q=url.searchParams;
  return q.getAll('candidate').length===1&&q.get('candidate')==='3943'&&
    q.getAll('view').length===1&&q.get('view')==='status-cards'&&
    (!q.has('utm_source')||(q.getAll('utm_source').length===1&&q.get('utm_source')==='chatgpt.com'))&&
    [...q.keys()].every(k=>['candidate','view','utm_source'].includes(k));
})(url))return runStatusCards(homeGrants,statusText3943);
    if((function isElitePreviewQuery(url){
  const q=url.searchParams;
  return q.getAll('candidate').length===1 && q.get('candidate')==='3943' &&
    q.getAll('view').length===1 && q.get('view')==='elite-card' &&
    (q.getAll('utm_source').length===0 ||
      (q.getAll('utm_source').length===1 && q.get('utm_source')==='chatgpt.com')) &&
    [...q.keys()].every(k=>['candidate','view','utm_source'].includes(k));
})(url))return runEliteCardPreview();
    if(url.search!=='?candidate=3943')return fail(400,'QA_INPUT');
    const result=await runSignup22PostPaymentCheck();
    return json({...result,worker_version_id:env.QA_PAYMENT_EVIDENCE_VERSION?.id??null},result.ok?200:500);
  }
  const rc22=handleRc22Qa(request,env);if(rc22)return rc22;
  if([ROOT+'/home/public',ROOT+'/home/private'].includes(url.pathname)){
    if(!enabled(env))return fail(503,'QA_DISABLED');
    return homeGrants(request,env,{verifiedHomeAccount,checkout},url.pathname.split('/').pop());
  }
  const mount=ROOT+"/review/";
  if(url.pathname.startsWith(mount))return enabled(env)&&request.method==="GET"?art(url.pathname.slice(mount.length)):fail(403,"QA_DISABLED");
  const cta={"/qa/kenji-cta/public-new":"public","/qa/kenji-cta/private-new":"private","/qa/kenji-cta/private-before-line":"private"}[url.pathname];
  if(cta&&!enabled(env))return fail(503,"QA_DISABLED");
  if(cta&&request.method==="GET")return Response.redirect(ORIGIN+ENTRY.replace("private",cta),302);
  const statusView=signupEntry(url,true);
  const entry=statusView||signupEntry(url), proof=url.pathname===ROOT+"/proof"||url.pathname===ROOT+"/trial/proof";
  const trial=url.pathname===ROOT+"/trial/start"||url.pathname===ROOT+"/trial/proof";
  const confirm=url.pathname===ROOT+"/confirm";
  const api=confirm||trial||proof||[ROOT+"/quote",ROOT+"/start"].includes(url.pathname), js=url.pathname===ROOT+"/client.js";
  if(!entry&&!api&&!js)return null;
  if(!enabled(env))return fail(503,"QA_DISABLED");
  if(entry==="invalid")return fail(400,"QA_ENTRY");
  if(entry||js){
    if(request.method!=="GET")return fail(405,"QA_METHOD");
    return new Response(js?(url.search==="?v=22"?script(client):client):screen(entry==="public",!!statusView),{headers:{...headers,"Content-Type":js?"text/javascript; charset=utf-8":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'self' https://static.line-scdn.net; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  }
  if(request.method!=="POST")return fail(405,"QA_METHOD");
  if(url.search||request.headers.get("Origin")!==ORIGIN||!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return fail(403,"QA_ORIGIN");
  let data;
  try {data=JSON.parse(await readSmallBody(request,proof?MAX_ENCODED+8192:8192));}catch{return fail(400,"QA_BODY");}
  const start=url.pathname.endsWith("/start");
  if((trial&&data?.world!==undefined)||!data||typeof data!=="object"||Array.isArray(data)||
     Object.keys(data).length!==(proof?4:confirm?3:start?2:1)+(data.world==="public"?1:0)||
     typeof data.id_token!=="string"||!data.id_token||data.id_token.length>8192||
     (confirm&&(typeof data.ref!=="string"||!RECEIPT_REF.test(data.ref)))||
     ((start||proof||confirm)&&!(data.world==="public"?data.package_code==="mmd_member":TIERS.includes(data.package_code)))||
     (proof&&(typeof data.ref!=="string"||!RECEIPT_REF.test(data.ref)||typeof data.image_base64!=="string"||
       !data.image_base64||data.image_base64.length>MAX_ENCODED)))return fail(400,"QA_INPUT");
  try{
    const verified=await verifyLineToken(data.id_token,CHANNEL);
    const subject=typeof verified==="string"?verified:verified?.subject;
    // Only the existing server verifier may distinguish expiration; never relax identity checks.
    if(!subject&&verified?.reason==="token_expired")return fail(403,"QA_TOKEN_EXPIRED");
    const account=await verifiedHomeAccount(request,env);
    if(!subject||!account||account.subject!==subject||!account.accountKey)return fail(403,"QA_ACCOUNT");
    if(confirm){
      const quoted=await checkout(request,env,account,null,data.world==="public");
      if(!quoted.ok)return quoted;
      const original=(await quoted.json()).plans.find(p=>p.package_code===data.package_code);
      const plan=original?.sample??original;
      if(!plan?.grant||plan.ref!==data.ref)return fail(409,"QA_CONFIRM");
      const grant=await qaGrant(account,plan,proofKey(account,plan),true);
      if(grant?.count!==1)return fail(409,"QA_CONFIRM");
      return json({ok:true,simulation:true,production_write:false,grant,ref:plan.ref});
    }
    return await checkout(request,env,account,(start||proof)?data.package_code:null,data.world==="public",
      proof?{ref:data.ref,image_base64:data.image_base64}:null,trial);
  }catch{return fail(503,"QA_CHECKOUT");}
}
// Use the exact deployed QA checkout owner and receipt index, not a new payment ledger.
// Only the existing server-side simulated checkout can create a ref.
export function makeKenjiSignupCheckout({receiptStoreForAccount,readReceipt,currentSignupOffer,temporaryCheckout,privateCheckoutResponse}){
  return async (request,env,verified,code,isPublic=false,proof=null,trial=false)=>{
    if(!enabled(env)||new URL(request.url).origin!==ORIGIN||request.method!=="POST"||request.headers.get("Origin")!==ORIGIN)return fail(403,"QA_ORIGIN");
    const account=await receiptStoreForAccount(request,env);
    if(!account||account.accountKey!==verified.accountKey||account.subject!==verified.subject)return fail(403,"QA_ACCOUNT");
    if(trial&&isPublic)return fail(400,"QA_PACKAGE");
    if(isPublic){
      const tier="mmd_member";
      if(code!==null&&code!==tier)return fail(400,"QA_PACKAGE");
      const read=async()=>{
        const {key,record}=await readReceipt(account,tier,false);
        if(key!=="kenji-cta/checkout/v2/"+account.accountKey+"/mmd_member.json")throw Error("owner");
        if(record&&(!RECEIPT_REF.test(record.ref)||record.packageCode!==tier||record.offer?.amountThb!==690||
           record.offer?.totalYears!==1||record.offer?.bonusDays!==0||temporaryCheckout(record)))throw Error("stale");
        return {key,record};
      };
      let {key,record}=await read();
      if(code&&!record&&!proof){
        const value={packageCode:tier,ref:"QA-"+crypto.randomUUID(),offer:{amountThb:690,totalYears:1,bonusDays:0}};
        await account.storage.put(key,JSON.stringify(value),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
        record=(await read()).record;
        if(!record)return fail(503,"QA_CREATE");
      }
      const plan=await withProof(account,{package_code:tier,amount_thb:690,total_years:1,bonus_days:0,ref:record?.ref??null,review_required:false});
      if(proof)return saveProof(account,plan,proof);
      if(code)return json({ok:true,simulation:true,production_write:false,receipt:plan});
      const plans=[plan];
      // Read the account's existing Elite receipt only. No new checkout, proof or grant.
      const elite=await readReceipt(account,"elite",false);
      if(elite.key!=="kenji-cta/checkout/v2/"+account.accountKey+"/elite.json")throw Error("owner");
      const saved=elite.record;
      if(saved){
        if(saved.packageCode!=="elite"||!RECEIPT_REF.test(saved.ref)||saved.ref===plan.ref||
           saved.offer?.amountThb!==4990||saved.offer.totalYears!==2||saved.offer.bonusDays!==0||
           temporaryCheckout(saved))throw Error("stale");
        const existing=await withProof(account,{package_code:"elite",amount_thb:4990,total_years:2,
          bonus_days:0,ref:saved.ref,review_required:false});
        if(existing.grant?.count===1)plans.push(existing);
      }
      return json({ok:true,simulation:true,production_write:false,plans});
    }
    async function getPlan(tier){
      const {record}=await readReceipt(account,tier,false);
      if(temporaryCheckout(record))throw Error("temporary receipt");
      const q=currentSignupOffer(tier);
      if(q.fixture!==true||q.package_code!==tier||!Number.isSafeInteger(q.amount_thb)||q.amount_thb!==(tier==="standard"?1199:2999)||!Number.isSafeInteger(q.total_years)||q.total_years<1||!Number.isSafeInteger(q.bonus_days)||q.bonus_days<0)throw Error("invalid quote");
      const o=record?.offer;
      const review=!!record&&(o?.amountThb!==q.amount_thb||o?.totalYears!==q.total_years||o?.bonusDays!==q.bonus_days);
      const existing = existingSignupReceipt(record,tier);
      return withProof(account,{package_code:tier,amount_thb:q.amount_thb,total_years:q.total_years,bonus_days:q.bonus_days,
        ref:existing?.ref??null,review_required:review,existing_receipt:existing});
    }
    // Only these two owner-approved, read-only historical receipts qualify.
    // The separate trial never calls privateCheckoutResponse or updates the index.
    async function trialFor(original,create=false){
      if(!original.review_required||original.proof_pending||!original.ref||
         original.existing_receipt?.amount_thb!==original.amount_thb)return null;
      const tier=original.package_code;
      const allowed=tier==="standard"?"efb886b2cc76cac342ea2e7bc71f61dad7bf5acd578bb4e01f63a787fff324d9":"a51f52b8404c3e3c66ff58186146fa7ad1f627f5f20be802510400604cd3ba6e";
      const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(original.ref));
      if(Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("")!==allowed)return null;
      const key="kenji-membership/private-trial/v1/"+account.accountKey+"/"+tier+"/"+allowed+".json";
      const {amount_thb,total_years,bonus_days}=original;
      const terms={package_code:tier,amount_thb,total_years,bonus_days};
      let row=await account.storage.get(key);
      if(!row&&create){
        const value={...terms,ref:"QA-"+crypto.randomUUID()};
        await account.storage.put(key,JSON.stringify(value),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
        row=await account.storage.get(key);
        if(!row)throw Error("trial unavailable");
      }
      if(!row)return {...terms,trial:true,ref:null};
      const saved=await row.json();
      if(!RECEIPT_REF.test(saved.ref)||saved.ref===original.ref||Object.keys(terms).some(k=>saved[k]!==terms[k]))throw Error("trial mismatch");
      return withProof(account,{...terms,trial:true,ref:saved.ref,review_required:false});
    }
    if(code===null){
      const plans=await Promise.all(TIERS.map(async tier=>{
        const original=await getPlan(tier),sample=await trialFor(original);
        return sample?{...original,sample}:original;
      }));
      return json({ok:true,simulation:true,production_write:false,plans});
    }
    if(!TIERS.includes(code))return fail(400,"QA_PACKAGE");
    const plan=await getPlan(code);
    if(trial){
      const sample=await trialFor(plan,!proof);
      if(!sample?.ref)return fail(409,"QA_TRIAL");
      if(proof)return saveProof(account,sample,proof);
      return json({ok:true,simulation:true,production_write:false,receipt:sample});
    }
    if(plan.review_required)return fail(409,"QA_STALE_RECEIPT");
    if(proof)return saveProof(account,plan,proof);
    if(plan.proof_pending)return json({ok:true,simulation:true,production_write:false,receipt:plan});
    const path="/qa/kenji-cta/private-new/checkout/"+code;
    const url=new URL(ORIGIN+path);
    if(!plan.ref){
      // Never forward browser body, amount, ref, verify_ref or a redirect destination.
      const req=new Request(url,{method:"POST",headers:{Origin:ORIGIN,Cookie:request.headers.get("Cookie")||""}});
      const response=await privateCheckoutResponse(req,url,env,code,"/qa/kenji-cta/private-new");
      if(response.status!==303||response.headers.get("Location")!==path)return fail(503,"QA_CREATE");
    }
    const saved=await getPlan(code);
    if(!saved.ref||saved.review_required||(plan.ref&&plan.ref!==saved.ref))return fail(409,"QA_RECEIPT");
    return json({ok:true,simulation:true,production_write:false,receipt:saved});
  };
}
