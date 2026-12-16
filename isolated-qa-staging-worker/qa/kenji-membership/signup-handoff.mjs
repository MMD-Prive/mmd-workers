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
const business = ["intent","view","world","next","return_to","campaign","t","enroll","pilot","package_code","amount","ref"];
export function signupEntry(url) {
  if (!["/member/liff","/member/liff/"].includes(url.pathname)) return null;
  const direct = url.searchParams;
  const state = [...direct.getAll("liff.state"),...direct.getAll("liff_state")];
  const nested = state.map(s => new URLSearchParams(s.includes("?") ? s.slice(s.indexOf("?")+1) : s));
  const all = key => [...direct.getAll(key), ...nested.flatMap(p=>p.getAll(key))];
  if (!all("intent").includes("signup")) return null;
  if (state.length>1 || state.some(s=>!s.startsWith("?") && !s.startsWith("/?") && !s.startsWith("/member/liff?") && !s.startsWith("/member/liff/?") && !s.startsWith("intent="))) return "invalid";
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
  "  const b=item(plans,\"button\",label);b.type=\"button\";b.className=\"cta\";",
  "  b.onclick=()=>{if(leaving)return;leaving=true;b.disabled=true;try{action();}catch{leaving=false;b.disabled=false;status.textContent=\"ยังเริ่มยืนยัน LINE ใหม่ไม่ได้ครับ กรุณาลองอีกครั้ง\";}};",
  "}",
  "function freshLogin(){",
  "  if(liff.isInClient()){liff.openWindow({url:entry,external:true});leaving=false;return;}",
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
  "      ([\"/qa/kenji-membership/signup/quote\",\"/qa/kenji-membership/signup/start\"].includes(path)&&j?.stage===\"QA_TOKEN_EXPIRED\")))throw Error(\"QA_TOKEN_EXPIRED\");",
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
  const mount=ROOT+"/review/";
  if(url.pathname.startsWith(mount))return enabled(env)&&request.method==="GET"?art(url.pathname.slice(mount.length)):fail(403,"QA_DISABLED");
  const cta={"/qa/kenji-cta/public-new":"public","/qa/kenji-cta/private-new":"private","/qa/kenji-cta/private-before-line":"private"}[url.pathname];
  if(cta&&!enabled(env))return fail(503,"QA_DISABLED");
  if(cta&&request.method==="GET")return Response.redirect(ORIGIN+ENTRY.replace("private",cta),302);
  const entry=signupEntry(url), api=[ROOT+"/quote",ROOT+"/start"].includes(url.pathname), js=url.pathname===ROOT+"/client.js";
  if(!entry&&!api&&!js)return null;
  if(!enabled(env))return fail(503,"QA_DISABLED");
  if(entry==="invalid")return fail(400,"QA_ENTRY");
  if(entry||js){
    if(request.method!=="GET")return fail(405,"QA_METHOD");
    return new Response(js?(url.search==="?v=22"?script(client):client):screen(entry==="public"),{headers:{...headers,"Content-Type":js?"text/javascript; charset=utf-8":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'self' https://static.line-scdn.net; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  }
  if(request.method!=="POST")return fail(405,"QA_METHOD");
  if(url.search||request.headers.get("Origin")!==ORIGIN||!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||""))return fail(403,"QA_ORIGIN");
  let data;
  try {data=JSON.parse(await readSmallBody(request,8192));}catch{return fail(400,"QA_BODY");}
  const start=url.pathname.endsWith("/start");
  if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length!==(start?2:1)+(data.world==="public"?1:0)||typeof data.id_token!=="string"||!data.id_token||(start&&!(data.world==="public"?data.package_code==="mmd_member":TIERS.includes(data.package_code))))return fail(400,"QA_INPUT");
  try{
    const verified=await verifyLineToken(data.id_token,CHANNEL);
    const subject=typeof verified==="string"?verified:verified?.subject;
    // Only the existing server verifier may distinguish expiration; never relax identity checks.
    if(!subject&&verified?.reason==="token_expired")return fail(403,"QA_TOKEN_EXPIRED");
    const account=await verifiedHomeAccount(request,env);
    if(!subject||!account||account.subject!==subject||!account.accountKey)return fail(403,"QA_ACCOUNT");
    return await checkout(request,env,account,start?data.package_code:null,data.world==="public");
  }catch{return fail(503,"QA_CHECKOUT");}
}
// Use the exact deployed QA checkout owner and receipt index, not a new payment ledger.
// Only the existing server-side simulated checkout can create a ref.
export function makeKenjiSignupCheckout({receiptStoreForAccount,readReceipt,currentSignupOffer,temporaryCheckout,privateCheckoutResponse}){
  return async (request,env,verified,code,isPublic=false)=>{
    if(!enabled(env)||new URL(request.url).origin!==ORIGIN||request.method!=="POST"||request.headers.get("Origin")!==ORIGIN)return fail(403,"QA_ORIGIN");
    const account=await receiptStoreForAccount(request,env);
    if(!account||account.accountKey!==verified.accountKey||account.subject!==verified.subject)return fail(403,"QA_ACCOUNT");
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
      if(code&&!record){
        const value={packageCode:tier,ref:"QA-"+crypto.randomUUID(),offer:{amountThb:690,totalYears:1,bonusDays:0}};
        await account.storage.put(key,JSON.stringify(value),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
        record=(await read()).record;
        if(!record)return fail(503,"QA_CREATE");
      }
      const plan={package_code:tier,amount_thb:690,total_years:1,bonus_days:0,ref:record?.ref??null,review_required:false};
      return json({ok:true,simulation:true,production_write:false,...(code?{receipt:plan}:{plans:[plan]})});
    }
    async function getPlan(tier){
      const {record}=await readReceipt(account,tier,false);
      if(temporaryCheckout(record))throw Error("temporary receipt");
      const q=currentSignupOffer(tier);
      if(q.fixture!==true||q.package_code!==tier||!Number.isSafeInteger(q.amount_thb)||q.amount_thb!==(tier==="standard"?1199:2999)||!Number.isSafeInteger(q.total_years)||q.total_years<1||!Number.isSafeInteger(q.bonus_days)||q.bonus_days<0)throw Error("invalid quote");
      const o=record?.offer;
      const review=!!record&&(o?.amountThb!==q.amount_thb||o?.totalYears!==q.total_years||o?.bonusDays!==q.bonus_days);
      const existing = existingSignupReceipt(record,tier);
      return {package_code:tier,amount_thb:q.amount_thb,total_years:q.total_years,bonus_days:q.bonus_days,
        ref:existing?.ref??null,review_required:review,existing_receipt:existing};
    }
    if(code===null)return json({ok:true,simulation:true,production_write:false,plans:await Promise.all(TIERS.map(getPlan))});
    if(!TIERS.includes(code))return fail(400,"QA_PACKAGE");
    const plan=await getPlan(code);
    if(plan.review_required)return fail(409,"QA_STALE_RECEIPT");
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
