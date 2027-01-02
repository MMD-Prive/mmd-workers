import { testPath, testEndpoint } from "./test-job.js";
import { MODEL_JSON_DEADLINE_RUNTIME } from "./model-json-deadline-runtime.js";

export const MMD_APP_DIGITAL_CSS = `
@font-face{font-family:"MY MODEL Thai";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"MY MODEL Thai";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-style:normal;font-display:swap}
:root{color-scheme:dark;--mmd-bg:#080907;--mmd-surface:#151712;--mmd-surface-2:#202019;--mmd-line:#404032;--mmd-gold:#e7cc89;--mmd-cream:#f6f1e3;--mmd-muted:#a7a899;--mmd-green:#b4d8b5;--mmd-danger:#e3a4a4}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--mmd-bg);color:var(--mmd-cream);font-family:system-ui,-apple-system,"LINE Seed Sans TH","Noto Sans Thai",sans-serif}
body{min-height:100svh;background:radial-gradient(ellipse 90% 34% at 50% 6%,rgba(80,64,34,.42),transparent 78%),linear-gradient(155deg,#11120e,#080907 62%)}
button,input,select,textarea{font:inherit}
button,a{touch-action:manipulation}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--mmd-gold);outline-offset:3px}
.mmd-digital-app{position:relative;isolation:isolate;min-height:100svh;width:min(100%,520px);margin:0 auto;overflow:hidden}
.mmd-digital-app:before{content:"";position:absolute;z-index:-1;inset:0;opacity:.22;background:linear-gradient(90deg,transparent 49.8%,rgba(148,132,87,.16) 50%,transparent 50.2%),linear-gradient(rgba(148,132,87,.12) 1px,transparent 1px);background-size:100% 100%,100% 42px;mask-image:linear-gradient(#000,transparent 82%)}
.mmd-digital-shell{padding:calc(16px + env(safe-area-inset-top)) 18px calc(28px + env(safe-area-inset-bottom))}
.mmd-digital-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.mmd-digital-brand{min-width:0;font-size:12px;font-weight:850;letter-spacing:.18em;color:var(--mmd-cream)}
.mmd-digital-brand small{display:block;margin-top:3px;color:var(--mmd-gold);font-size:8.5px;letter-spacing:.2em}
.mmd-digital-pill{flex:none;border:1px solid rgba(231,204,137,.38);border-radius:999px;padding:7px 10px;background:#1a1a14;color:var(--mmd-gold);font-size:9.5px;font-weight:750;letter-spacing:.04em}
.mmd-digital-kicker{margin:22px 0 7px;color:var(--mmd-gold);font-size:10px;font-weight:800;letter-spacing:.16em}
.mmd-digital-title{margin:0;color:var(--mmd-cream);font-size:clamp(25px,7vw,32px);line-height:1.13;letter-spacing:-.04em}
.mmd-digital-sub{margin:7px 0 0;color:var(--mmd-muted);font-size:12px;line-height:1.55}
.mmd-digital-card{margin-top:16px;border:1px solid rgba(231,204,137,.28);border-radius:18px;background:linear-gradient(145deg,rgba(39,37,28,.96),rgba(21,23,17,.98) 82%);box-shadow:0 18px 50px rgba(0,0,0,.24);overflow:hidden}
.mmd-digital-row{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center;padding:14px}
.mmd-digital-orb{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(231,204,137,.5);background:radial-gradient(circle at 34% 30%,#fff5cf,#e5bd6e 34%,#4d3618 70%);box-shadow:0 0 0 7px rgba(231,204,137,.05),0 0 28px rgba(223,185,102,.22)}
.mmd-digital-row strong{display:block;font-size:14px;line-height:1.35}
.mmd-digital-row p{margin:3px 0 0;color:var(--mmd-muted);font-size:11px;line-height:1.55}
.mmd-digital-meter{height:3px;background:#313126;overflow:hidden}
.mmd-digital-meter>span{display:block;height:100%;width:38%;background:linear-gradient(90deg,#9e8246,var(--mmd-gold));animation:mmdPulse 1.45s ease-in-out infinite alternate}
.mmd-digital-action{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:15px;border:1px solid #806b3d;border-radius:14px;background:#d8bb7f;color:#17130c;text-decoration:none;font-size:12px;font-weight:850;letter-spacing:.04em}
.mmd-digital-action[hidden]{display:none}
.mmd-digital-detail{margin-top:11px;color:#74766b;font-size:9.5px;line-height:1.45;word-break:break-word;text-align:center}
@keyframes mmdPulse{from{transform:translateX(-20%);opacity:.65}to{transform:translateX(155%);opacity:1}}
@media(max-width:359px){.mmd-digital-shell{padding-left:15px;padding-right:15px}.mmd-digital-title{font-size:25px}}
@media(prefers-reduced-motion:reduce){.mmd-digital-meter>span{animation:none;width:62%}}
/* Compact mobile welcome: scoped so shared page typography cannot enlarge this shell. */
body .mmd-digital-app{width:min(100%,480px)}
body .mmd-digital-shell{padding:calc(24px + env(safe-area-inset-top)) 24px calc(36px + env(safe-area-inset-bottom))}
body .mmd-digital-top{align-items:flex-start;gap:16px}
body .mmd-digital-brand{font-size:14px;letter-spacing:.08em;font-weight:700}
body .mmd-digital-brand small{font-size:9px;line-height:1.5;letter-spacing:.1em;max-width:150px}
body .mmd-digital-pill{font-size:10px;font-weight:500;padding:7px 10px;max-width:46%;white-space:normal;text-align:center;background:transparent}
body .mmd-digital-kicker{margin:40px 0 12px;font-size:10px;font-weight:600;letter-spacing:.12em}
body .mmd-digital-title{font-size:26px;line-height:1.5;letter-spacing:0;font-weight:600;text-wrap:balance}
body .mmd-digital-sub{margin:16px 0 0;font-size:14px;line-height:1.85;color:#c0c0b5}
body .mmd-digital-card{margin-top:28px;border-radius:14px;background:rgba(255,255,255,.035);border-color:rgba(231,204,137,.18);box-shadow:none}
body .mmd-digital-row{display:block;padding:20px}
body .mmd-digital-orb{display:none}
body .mmd-digital-row strong{font-size:15px;font-weight:600;line-height:1.65}
body .mmd-digital-row p{margin:8px 0 0;font-size:13px;line-height:1.85;color:#c0c0b5}
body .mmd-digital-action{min-height:52px;margin-top:24px;padding:14px 20px;border-radius:12px;font-size:14px;font-weight:600;line-height:1.65;letter-spacing:0;text-align:center;text-wrap:balance}
body .mmd-digital-detail{display:block;margin-top:18px;font-size:12px;line-height:1.85;color:#aaa99c;text-align:left}
body .mmd-digital-detail a{color:var(--mmd-gold);text-underline-offset:3px}
body .mmd-digital-meter{height:2px}
body .mmd-digital-app:before{display:none}
@media(max-width:359px){body .mmd-digital-shell{padding-left:20px;padding-right:20px}body .mmd-digital-title{font-size:24px}}

body .mmd-welcome-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:0;margin:28px 0 0;list-style:none}
body .mmd-welcome-steps li{display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px 6px;border:1px solid rgba(231,204,137,.16);border-radius:12px;background:rgba(255,255,255,.025);color:var(--mmd-muted);font-size:12px;line-height:1.5}
body .mmd-welcome-steps svg{width:26px;height:26px;fill:none;stroke:var(--mmd-gold);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}

/* Applicant landing stays compact; allow scroll for short screens / enlarged text. */
body .mmd-applicant-compact .mmd-digital-shell{padding:calc(16px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))}
body .mmd-applicant-compact .mmd-digital-brand small{display:none}
body .mmd-applicant-compact .mmd-digital-kicker{display:none}
body .mmd-applicant-compact .mmd-digital-title{font-size:24px;line-height:1.5;margin-top:18px}
body .mmd-applicant-compact .mmd-digital-sub{font-size:14px;line-height:1.7;margin-top:6px}
body .mmd-welcome-art{height:112px;position:relative;overflow:hidden;border-radius:16px;margin-top:20px;background:#23251e}
body .mmd-welcome-art img{width:100%;height:100%;object-fit:cover;object-position:center 40%;opacity:.72}
body .mmd-welcome-art:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,9,7,.7),transparent)}
body .mmd-welcome-art span{position:absolute;z-index:1;left:18px;bottom:16px;color:#fff5dc;font-size:12px;letter-spacing:.18em}
body .mmd-applicant-compact .mmd-welcome-steps{margin-top:18px;gap:8px}
body .mmd-applicant-compact .mmd-welcome-steps li{padding:10px 4px;gap:6px;font-size:11px}
body .mmd-applicant-compact .mmd-welcome-steps svg{width:22px;height:22px}
body .mmd-applicant-compact .mmd-digital-card{margin-top:16px}
body .mmd-applicant-compact .mmd-digital-row{padding:14px 16px}
body .mmd-applicant-compact .mmd-digital-row strong{font-size:14px}
body .mmd-applicant-compact .mmd-digital-row p{font-size:12px;line-height:1.6;margin-top:4px}
body .mmd-applicant-compact .mmd-digital-meter{display:none}
body .mmd-applicant-compact .mmd-digital-action{margin-top:16px;min-height:50px;background:linear-gradient(135deg,#edd69a,#c5a36b);box-shadow:0 6px 18px rgba(196,158,92,.16)}
body .mmd-applicant-compact .mmd-digital-detail{margin-top:12px;font-size:12px;line-height:1.6;text-align:center}
@media(max-height:620px){body .mmd-welcome-art{height:76px;margin-top:12px}body .mmd-applicant-compact .mmd-digital-title{margin-top:12px}}

/* Load a consistent Thai face; use real regular/bold weights and natural Thai spacing. */
body .mmd-digital-app{font-family:"MY MODEL Thai","LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif;font-weight:400;letter-spacing:0}
body .mmd-digital-app button,body .mmd-digital-app input,body .mmd-digital-app select,body .mmd-digital-app textarea{font-family:inherit}
body .mmd-digital-brand,body .mmd-welcome-art span{font-family:system-ui,-apple-system,sans-serif}
body .mmd-digital-title,body .mmd-digital-row strong,body .mmd-digital-action{font-weight:700}
body .mmd-digital-pill{font-size:12px;line-height:1.5;letter-spacing:0;font-weight:400}
body .mmd-applicant-compact .mmd-digital-title{font-size:24px;line-height:1.45}
body .mmd-applicant-compact .mmd-digital-sub{font-size:15px;line-height:1.65}
body .mmd-applicant-compact .mmd-welcome-steps li{font-size:13px;line-height:1.5}
body .mmd-applicant-compact .mmd-digital-row strong{font-size:15px;line-height:1.6}
body .mmd-applicant-compact .mmd-digital-row p,body .mmd-applicant-compact .mmd-digital-detail{font-size:13px;line-height:1.65}
body .mmd-applicant-compact .mmd-digital-action{font-size:16px;line-height:1.5}

`;

export function modelLiffDigitalBootstrapHtml({
  liffId,
  fallback,
  sdk,
  returnTo = "",
  selectedSessionId = "",
  jobBoard = null,
  environment = "published",
  mode = "primary",
  photos = false,
  foldAfterVerify = false,
} = {}) {
  const safeId = JSON.stringify(String(liffId || ""));
  const safeFallback = JSON.stringify(String(fallback || ""));
  const safeSdk = JSON.stringify(String(sdk || ""));
  const safeReturnTo = JSON.stringify(String(returnTo || ""));
  const selectedSessionRaw = String(selectedSessionId || "").trim();
  const selectedSession = /^sess_[A-Za-z0-9._-]{8,180}$/.test(selectedSessionRaw) ? selectedSessionRaw : "";
  const preserveJob = !!selectedSession && /^\/sigil\/confirm\/job-model\?t=[A-Za-z0-9._~-]+$/.test(returnTo);
  const safeSelectedSession = JSON.stringify(selectedSession);
  const safeEnvironment = JSON.stringify(String(environment || "published"));
  const safeJobBoard = jobBoard && typeof jobBoard === "object"
    ? {
        job_id: String(jobBoard.job_id || ""),
        next: String(jobBoard.next || ""),
        model_alias: String(jobBoard.model_alias || ""),
        model_record_id: String(jobBoard.model_record_id || ""),
      }
    : null;
  const directAssignedModel = Boolean(safeJobBoard && safeJobBoard.model_record_id);
  const directConfirmedJob = Boolean((returnTo && returnTo !== "/sigil/model/console") || selectedSession);
  const publicJobApplicant = Boolean(safeJobBoard && !directAssignedModel);
  const selectedJobMode = directAssignedModel || directConfirmedJob;
  const jobBoardScript = safeJobBoard ? `
    var idToken=typeof window.liff.getIDToken==="function"?window.liff.getIDToken():"";
    if(!idToken)throw new Error("id_token_missing");
    status.textContent="กำลังเปิดรายละเอียดงาน…";
    if(${JSON.stringify(jobBoard.source==="job_application_line" && publicJobApplicant && environment==="published" && /^JOB-[0-9]{8}-[A-F0-9]{12}$/.test(safeJobBoard.job_id))}){
      var form=document.createElement("form"),field=document.createElement("input");
      form.method="post";
      form.action="https://sigil.mmdbkk.com/public/api/jobs/"+encodeURIComponent(${JSON.stringify(safeJobBoard.job_id)})+"/application-line";
      field.type="hidden";field.name="id_token";field.value=idToken;
      form.appendChild(field);document.body.appendChild(form);form.submit();return;
    }
    var exchange=await fetch("/v1/model/liff/exchange",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({idToken:idToken,environment:${safeEnvironment},intent:"job_board",job_id:${JSON.stringify(safeJobBoard.job_id || "")}})});
    var exchangeBody=await exchange.json().catch(function(){return null});
    if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true){
      if(${JSON.stringify(publicJobApplicant)}&&exchange.status===202&&exchangeBody&&exchangeBody.state==="identity_review_required"){
        // Browsing the board establishes the anonymous Public-job session.
        // Private access still requires the canonical Model gate.
        window.location.replace("https://sigil.mmdbkk.com/public/api/jobs");return;
      }
      throw new Error(exchangeBody&&exchangeBody.error||"model_session_exchange_failed");
    }
    var handoffParams=new URLSearchParams();
    ${safeJobBoard.job_id ? `handoffParams.set("job_id",${JSON.stringify(safeJobBoard.job_id)});` : ""}
    ${safeJobBoard.next ? `handoffParams.set("next",${JSON.stringify(safeJobBoard.next)});` : ""}
    ${safeJobBoard.model_alias ? `handoffParams.set("model_alias",${JSON.stringify(safeJobBoard.model_alias)});` : ""}
    ${safeJobBoard.model_record_id ? `handoffParams.set("model_record_id",${JSON.stringify(safeJobBoard.model_record_id)});` : ""}
    var handoff=await fetch("/v1/model/job-board/handoff?"+handoffParams.toString(),{method:"GET",credentials:"include",cache:"no-store",headers:{accept:"application/json"}});
    var handoffBody=await handoff.json().catch(function(){return null});
    if(!handoff.ok||!handoffBody||handoffBody.ok!==true||!handoffBody.redirect_url)throw new Error(handoffBody&&handoffBody.error||"job_board_handoff_failed");
    var destination=new URL(String(handoffBody.redirect_url));
    if(destination.origin!=="https://sigil.mmdbkk.com"||!destination.pathname.startsWith("/public/api/jobs"))throw new Error("job_board_redirect_invalid");
    window.location.replace(destination.toString());return;` : "";
  const returnScript = returnTo === testPath ? `
    var idToken=window.liff.getIDToken();
    if(!idToken)throw new Error("id_token_missing");
    var form=document.createElement("form");
    form.method="post";form.action=${JSON.stringify(testEndpoint)};
    var field=document.createElement("input");
    field.type="hidden";field.name="idToken";field.value=idToken;
    form.appendChild(field);document.body.appendChild(form);form.submit();return;` : returnTo ? `
    var idToken=typeof window.liff.getIDToken==="function"?window.liff.getIDToken():"";
    if(!idToken)throw new Error("id_token_missing");
    status.textContent="กำลังเปิดรายละเอียดงาน…";
    var exchange=await boundedFetch("/v1/model/liff/exchange",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({idToken:idToken,environment:${safeEnvironment}})},15000);
    var exchangeBody=await exchange.json().catch(function(){return null});
    if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true)throw new Error(exchangeBody&&exchangeBody.error||"model_session_exchange_failed");
    window.location.replace(${safeReturnTo});return;` : "";
  const selectedSessionScript = selectedSession ? `
    var idToken=typeof window.liff.getIDToken==="function"?window.liff.getIDToken():"";
    if(!idToken)throw new Error("id_token_missing");
    status.textContent="กำลังเปิดงานนี้…";
    for(var selectedAttempt=0;selectedAttempt<60;selectedAttempt+=1){
      var selected=await boundedFetch("/v1/model/selected-job/handoff",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({session_id:${safeSelectedSession},${preserveJob ? "preserve_job_link:true," : ""}idToken:idToken,environment:${safeEnvironment}})},15000);
      var selectedBody=await selected.json().catch(function(){return null});
      if(selected.status===202&&selectedBody&&selectedBody.state==="owner_confirmation_required"){
        pill.textContent="รอพี่เปอร์";
        status.textContent=selectedBody.message||"ส่งให้พี่เปอร์แล้ว เดี๋ยวเปิดงานให้ครับ";
        detail.textContent="หน้านี้เปิดค้างไว้ได้ครับ พอยืนยันแล้วระบบจะพาเข้าไปที่งานนี้ให้เอง";
        await new Promise(function(resolve){setTimeout(resolve,5000)});
        continue;
      }
      if(!selected.ok||!selectedBody||selectedBody.ok!==true||!selectedBody.redirect_url)throw new Error(selectedBody&&selectedBody.error||"selected_job_handoff_failed");
      var destination=new URL(String(selectedBody.redirect_url),"https://mmdbkk.com");
      if(destination.origin!=="https://mmdbkk.com"||destination.pathname!=="/sigil/confirm/job-model"||!destination.searchParams.get("t"))throw new Error("selected_job_redirect_invalid");
      ${preserveJob ? `
      if(selectedBody.session_id!==${safeSelectedSession}||destination.pathname+destination.search!==${safeReturnTo})throw new Error("original_job_mismatch");
      var gate=await boundedFetch("https://mmdbkk.com/v1/model/direct-job-gate/status",{method:"POST",credentials:"include",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({t:destination.searchParams.get("t")})},15000);
      if(!gate.ok||(await gate.json()).ok!==true)throw new Error("job_session_not_ready");` : ""}
      window.location.replace(destination.pathname+destination.search);return;
    }
    throw new Error("selected_job_owner_confirmation_timeout");` : "";
  const primary = mode === "primary";
  const jobBoardMode = Boolean(safeJobBoard);
  const ownerAlias = safeJobBoard && safeJobBoard.model_alias ? safeJobBoard.model_alias : "";
  const title = selectedJobMode
    ? "ลูกค้าเลือกคุณสำหรับงานนี้"
    : publicJobApplicant
      ? "ที่นี่เปอร์ดูแลงานให้ครับ"
      : "เปิด MY MODEL";
  const copy = selectedJobMode
    ? (ownerAlias ? "งานนี้ส่งตรงถึง " + ownerAlias + " · เปิดรายละเอียดและตอบรับงานใน MY MODEL" : "งานนี้ส่งตรงถึงคุณ · เปิดรายละเอียดและตอบรับงานใน MY MODEL")
    : publicJobApplicant
      ? "ฝากข้อมูลสั้น ๆ กับรูปปัจจุบันให้เปอร์รู้จักคุณหน่อยครับ จะได้คุยต่อเรื่องงานที่สนใจ"
      : "กำลังเปิดพื้นที่ทำงานของคุณ";
  const success = selectedJobMode
    ? "กำลังเปิดรายละเอียดงานที่เลือกคุณไว้…"
    : publicJobApplicant
      ? "กำลังเปิดงานที่คุณสนใจ…"
      : "กำลังเปิด MY MODEL…";
  const fail = selectedJobMode
    ? "ยังเปิดงานที่เลือกคุณไว้ไม่สำเร็จ"
    : publicJobApplicant
      ? "ยังเปิดหน้าส่งข้อมูลไม่สำเร็จ"
      : "ยังเปิด MY MODEL ไม่สำเร็จ";
  const cta = selectedJobMode
    ? "เปิดรายละเอียดงานนี้"
    : publicJobApplicant
      ? "เริ่มส่งข้อมูล →"
      : "เปิด MY MODEL";
  const initialPill = selectedJobMode ? "MY MODEL · SELECTED JOB" : publicJobApplicant ? "เริ่มต้น" : "MY MODEL";
  const readyPill = selectedJobMode ? "SELECTED JOB · READY" : publicJobApplicant ? "พร้อมเริ่ม" : "MY MODEL · READY";
  const kicker = selectedJobMode ? "SELECTED JOB" : publicJobApplicant ? "ยินดีต้อนรับ" : "MY MODEL";
  const statusLead = selectedJobMode ? "กำลังเปิดงานของคุณ" : publicJobApplicant ? "ข้อมูลที่ส่งให้เปอร์" : "กำลังเปิดพื้นที่ทำงาน";
  const statusHelp = selectedJobMode
    ? "นี่คืองานที่ลูกค้าเลือกคุณแล้ว · ไม่ใช่หน้าสมัครงาน และไม่ต้องสมัครเป็นโมเดลใหม่"
    : publicJobApplicant
      ? "ข้อมูลและรูปใช้ประกอบการพิจารณางาน ไม่ได้เปิดเป็นโปรไฟล์สาธารณะ"
      : "กำลังเตรียมงานและโปรไฟล์ของคุณ";
  const pageTitle = selectedJobMode ? "MY MODEL · งานที่เลือกคุณ" : publicJobApplicant ? "MY MODEL · พี่เปอร์ดูแลงานให้" : "MY MODEL";
  // Only the plain R5 dashboard may hand off. Never replay a callback or job URL.
  const allowLineHandoff = primary && foldAfterVerify && !photos && !returnTo && !jobBoard && !selectedSessionId
    && fallback === "https://miniapp.line.me/" + liffId;
  const initOptions = primary ? `{liffId:${safeId}}` : `{liffId:${safeId},withLoginOnExternalBrowser:true}`;

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#080907">
<title>${pageTitle}</title>
<style>${MMD_APP_DIGITAL_CSS}</style>
</head>
<body>
<div class="mmd-digital-app ${publicJobApplicant ? "mmd-applicant-compact" : ""}" data-mmd-app-digital="v1">
  <main class="mmd-digital-shell">
    <header class="mmd-digital-top">
      <div class="mmd-digital-brand"><img class="mmd-brand-mark" src="https://s3.amazonaws.com/webflow-prod-assets/68f879d546d2f4e2ab186e90/6aa58901dd74f803af616444_05-tiny-mark-256px.webp" alt="MMD" width="24" height="24" decoding="async"><span>MY MODEL<small>DIGITAL MODEL WORKSPACE</small></span></div>
      <span class="mmd-digital-pill" id="session-pill">${initialPill}</span>
    </header>
    ${publicJobApplicant ? '<div class="mmd-welcome-art"><img src="https://s3.amazonaws.com/webflow-prod-assets/68f879d546d2f4e2ab186e90/6abe018f9cd0657b75e96242_Bangkok%2027-p-800.webp" alt="" width="500" height="281" decoding="async"/><span>MY MODEL</span></div>' : ""}
    <p class="mmd-digital-kicker">${kicker}</p>
    <h1 class="mmd-digital-title">${title}</h1>
    <p class="mmd-digital-sub" id="handoff-sub">${copy}</p>
    ${publicJobApplicant ? '<ol class="mmd-welcome-steps" aria-label="ขั้นตอนเริ่มต้น"><li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6M9 12h6M9 16h3"/></svg><span>ส่งข้อมูล</span></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><span>เปอร์ดูให้</span></li><li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V4h8v3M3 12h18M10 12v3h4v-3"/></svg><span>คุยต่อ</span></li></ol>' : ''}
    <section class="mmd-digital-card" aria-live="polite">
      <div class="mmd-digital-row">
        <span class="mmd-digital-orb" aria-hidden="true"></span>
        <div>
          <strong id="status">${statusLead}</strong>\n          <p id="handoff-help">${statusHelp}</p>
        </div>
      </div>
      <div class="mmd-digital-meter" id="loading-meter" aria-hidden="true"><span></span></div>
    </section>
    <a class="mmd-digital-action" id="fallback" href=${safeFallback} ${publicJobApplicant ? "" : "hidden"}>${cta}</a>
    ${publicJobApplicant ? '<small class="mmd-digital-detail">ยังไม่สะดวกส่งข้อมูลหรือรูป?<br><a href="https://t.me/per_mmd" rel="noreferrer">คุยกับเปอร์ทาง Telegram ก่อนได้ครับ</a><br>อยากแก้ไขหรือลบข้อมูลที่ส่งไว้ ก็คุยกับเปอร์ได้ที่นี่</small>' : ""}
    <small class="mmd-digital-detail" id="detail"></small>
  </main>
</div>
<script>
(async function(){
  var status=document.getElementById("status");
  var pill=document.getElementById("session-pill");
  var fallback=document.getElementById("fallback");
  var detail=document.getElementById("detail");
  var meter=document.getElementById("loading-meter");
  function showFailure(code){
    if(meter)meter.hidden=true;
    pill.textContent=${JSON.stringify(selectedJobMode ? "SELECTED JOB · RETRY" : publicJobApplicant ? "ลองอีกครั้ง" : "MY MODEL · RETRY")};
    status.textContent=${JSON.stringify(fail)};
    fallback.hidden=false;
    if(${JSON.stringify(selectedJobMode)})fallback.textContent="ลองเปิดงานอีกครั้ง";
    detail.textContent=${JSON.stringify(publicJobApplicant)}?"ถ้ายังติดอยู่ ทักเปอร์ทาง Telegram ด้านล่างได้เลยครับ":code;
    if(code==="identity_review_required"){
      status.textContent=${JSON.stringify(publicJobApplicant)}?"เปอร์ขอเช็กข้อมูลเดิมให้ก่อนครับ ยังไม่ต้องสมัครซ้ำ":"MMD กำลังตรวจสอบการเชื่อมข้อมูลเดิม ไม่ต้องสมัครซ้ำครับ";
      fallback.href=${JSON.stringify(publicJobApplicant)}?"https://t.me/per_mmd":"https://lin.ee/xRqsALs";
      fallback.textContent=${JSON.stringify(publicJobApplicant)}?"คุยกับเปอร์ทาง Telegram":"ให้ MMD ช่วยตรวจข้อมูลเดิม";
    }
  }
  function loadSdk(){
    if(window.liff&&typeof window.liff.init==="function")return Promise.resolve();
    return new Promise(function(resolve,reject){
      var script=document.createElement("script");
      var timer=setTimeout(function(){finish(new Error("line_sdk_timeout"));},12000);
      function finish(error){
        clearTimeout(timer);
        script.onload=script.onerror=null;
        if(error){script.remove();reject(error);}else{resolve();}
      }
      script.async=true;
      script.src=${safeSdk};
      script.onload=function(){finish(window.liff&&typeof window.liff.init==="function"?null:new Error("line_sdk_unavailable"));};
      script.onerror=function(){finish(new Error("line_sdk_unavailable"));};
      document.head.appendChild(script);
    });
  }
  async function initializeLine(){
    await loadSdk();
    var timer;
    try{
      await Promise.race([
        window.liff.init(${initOptions}),
        new Promise(function(_,reject){timer=setTimeout(function(){reject(new Error("line_init_timeout"));},12000);})
      ]);
    }finally{clearTimeout(timer);}
  }

${MODEL_JSON_DEADLINE_RUNTIME}

  ${allowLineHandoff ? `
  // Capture before init: the SDK can remove callback parameters.
  var plainLineEntry=window.location && window.location.pathname==="/sigil/model/dashboard"
    && !window.location.search && !window.location.hash
    && /\\bLine[/]/i.test(window.navigator && window.navigator.userAgent || "");
  function openRegisteredMiniApp(){
    try{
      if(!plainLineEntry || typeof window.liff.isInClient!=="function" || window.liff.isInClient()!==false)return false;
      var key="my-model:line-handoff:v1";
      var now=Date.now();
      var recent=now-Number(window.sessionStorage.getItem(key)||0)<120000;
      if(!recent){
        window.sessionStorage.setItem(key,String(now));
        window.location.replace(${safeFallback});
      }
      // LINE can keep this webview alive under the Mini App. Elapsed time
      // tells us nothing about the result. Leave a manual link on return.
      if(meter)meter.hidden=true;
      pill.textContent="MY MODEL";
      document.getElementById("handoff-sub").hidden=true;
      status.textContent="ถ้าแอปยังไม่เปิด ให้กดปุ่มด้านล่าง";
      document.getElementById("handoff-help").textContent="ถ้าใช้งานเสร็จแล้ว ปิดหน้านี้ได้เลยครับ";
      detail.textContent="";
      fallback.textContent="เปิด MY MODEL";
      fallback.hidden=false;
      return true;
    }catch(_){return false;}
  }` : ""}
  async function continueIntoApp(){
    try{
      fallback.hidden=true;
      if(meter)meter.hidden=false;
      ${allowLineHandoff ? "var initializing=true;" : ""}
      await initializeLine();
      ${allowLineHandoff ? "initializing=false;" : ""}
      pill.textContent=${JSON.stringify(readyPill)};
      status.textContent=${JSON.stringify(success)};
      ${jobBoardScript}
      ${selectedSessionScript || returnScript}
      ${!jobBoardScript && !selectedSessionScript && !returnScript ? `var idToken=typeof window.liff.getIDToken==="function"?window.liff.getIDToken():"";
      if(!idToken)throw new Error("id_token_missing");
      var exchange=await ${foldAfterVerify === true ? "boundedFetch" : "fetch"}("/v1/model/liff/exchange",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({idToken:idToken,environment:${safeEnvironment}})}${foldAfterVerify === true ? ",15000" : ""});
      var exchangeBody=await exchange.json().catch(function(){return null});
      ${foldAfterVerify === true ? 'if(exchangeBody&&(exchangeBody.state==="identity_review_required"||exchangeBody.error==="identity_review_required"))throw new Error("identity_review_required");\n      if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true)' : photos ? 'if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true)' : 'if(!exchange.ok||!exchangeBody||exchangeBody.ok!==true)'}throw new Error("model_session_exchange_failed");
      var dashboard=new URL(${JSON.stringify(photos ? "/sigil/model/dashboard/photos" : foldAfterVerify === true ? "/sigil/model/console/fold" : "/sigil/model/dashboard")},window.location.origin);
      if(${safeEnvironment}!=="published")dashboard.searchParams.set("liff_env",${safeEnvironment});
      window.location.replace(dashboard.pathname+dashboard.search);return;` : ""}
    }catch(error){
      // Never echo SDK errors: they can include credential-bearing URLs.
      var code=String(error&&error.message||"");
      ${allowLineHandoff ? 'if((code==="id_token_missing" || (initializing && code!=="line_init_timeout" && !code.startsWith("line_sdk_"))) && openRegisteredMiniApp())return;' : ""}
      var safeCode=code==="identity_review_required"?code:/^line_(sdk_timeout|sdk_unavailable|init_timeout)$/.test(code)?code:code==="model_job_request_timeout"?code:code==="selected_job_owner_confirmation_timeout"?code:"line_connection_failed";
      showFailure(safeCode);
      if(${JSON.stringify(preserveJob)}){
        status.textContent="ยังเปิดงานนี้ไม่ได้ครับ";
        detail.textContent="กรุณาเปิดลิงก์เดิมใน LINE ด้วยบัญชีที่รับงาน หากยังเข้าไม่ได้ให้ติดต่อ MMD ครับ";
        fallback.href="https://lin.ee/xRqsALs";
        fallback.textContent="ติดต่อ MMD";
      }
      if(${JSON.stringify(selectedJobMode)}&&safeCode==="model_job_request_timeout"){
        status.textContent="เปิดรายละเอียดงานไม่สำเร็จในเวลาที่กำหนด ลองอีกครั้งได้ครับ";
        detail.textContent="ระบบเชื่อม LINE ช้า หรือเปิดงานไม่สำเร็จ หากยังติดอยู่ กรุณาทัก MMD พร้อมแจ้งชื่อโมเดล ไม่ต้องสมัครใหม่";
      }
    }
  }

  if(${JSON.stringify(publicJobApplicant)}){
    fallback.hidden=false;
    fallback.addEventListener("click",function(event){
      event.preventDefault();
      continueIntoApp();
    },{once:true});
    return;
  }
  await continueIntoApp();
})();
</script>
</body>
</html>`;
}
