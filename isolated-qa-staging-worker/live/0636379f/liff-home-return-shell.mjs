import {fonts} from './locale-fonts.mjs';
import {localeCss, localeScript} from './member-locale.mjs';
import {
  wantsUpdates, LIFF_HOME_PRESENTATION,
  MY_MMD_ENTRY_PATH,
  isHomeAccountSwitch,
  needsFreshHomeIdentity,
} from "./my-mmd-home-return.mjs";
import { publicLiffId } from "./liff-public-config.mjs";
import { verifyHero, verifyLogo } from "./liff-verify-art.mjs";

const LIFF_SDK_URL = "https://static.line-scdn.net/liff/edge/2/sdk.js";
const verifyFonts = fonts.match(/@font-face\{font-family:(?:"Noto Sans Thai"|"Inter"|Canela);[^}]+\}/g).join("\n");
const START_DEADLINE_MS = 30_000;
const PROFILE_DEADLINE_MS = 10_000;


const client = String.raw`
  const status = document.getElementById("app-status");
  const heading = document.getElementById("verify-heading");
  const lineState = document.getElementById("line-state");
  const memberState = document.getElementById("member-state");
  const retry = document.getElementById("mmd-home-line-retry");
  const miniApp = document.getElementById("mmd-home-mini-app");
  const confirmSwitch = config.switching && !config.vfinalParity &&
    config.entryPath === "/my-mmd/entry" &&
    window.location.origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
  const proceed = document.getElementById("qa-confirm-tier");
  let checking = false;
  let navigating = false;
  const qaStatusView = !config.vfinalParity && config.entryPath==='/my-mmd/entry' && window.location.origin==='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  let expiredToken = false;
  const recoveryKey = "mmd-qa-line-recover:" + config.entryPath + (config.vfinalParity ? ":vfinal" : "");
  const autoRefreshKey = recoveryKey + ":auto-refresh";
  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");
  const destination = new URL("/member/liff?intent=status", window.location.origin);
  destination.searchParams.set("return_to", config.entryPath);
  if (config.focusUpdates) {
    destination.searchParams.set("view","home");
    destination.searchParams.set("section","updates");
  }
  if(config.hiei){destination.pathname=config.story?'/trustme':'/member/liff';destination.search='?tmib=hiei-035'}
  else if(config.story){destination.pathname="/trustme";destination.search=""}else if(config.vfinalParity)destination.searchParams.set("vfinal_parity","1");

  function beginLineLogin() {
    if (config.entryPath === "/my-mmd/entry") {
      const startedAt = String(Date.now());
      window.sessionStorage.setItem(switchKey, startedAt);
      if (config.focusUpdates) window.sessionStorage.setItem(switchKey + ":news", startedAt);
      else window.sessionStorage.removeItem(switchKey + ":news");
    }
    window.liff.login({ redirectUri: destination.href });
  }

  function tokenIsExpired(token) {
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const expiresAt = JSON.parse(atob(payload)).exp;
      return Number.isFinite(expiresAt) && expiresAt * 1000 <= Date.now();
    } catch {
      return false;
    }
  }

  function autoRecoverExpired(inLiff) {
    if (inLiff) return false;
    try {
      const last = Number(window.sessionStorage.getItem(autoRefreshKey));
      const elapsed = Date.now() - last;
      if (last > 0 && elapsed >= 0 && elapsed < 120000) return false;
      window.sessionStorage.setItem(autoRefreshKey, String(Date.now()));
      window.sessionStorage.setItem(recoveryKey, "1");
      window.liff.logout();
      trace("sdk_token_auto_relogin");
      window.location.replace(destination.href);
      return true;
    } catch { return false; }
  }
  function pendingFreshLogin() {
    try { return window.sessionStorage.getItem(recoveryKey) === "1"; }
    catch { return false; }
  }
  let traceId;
  let traceStage = "verify_begin";
  function trace(stage, status) {
    traceStage = stage;
    console.info("MY MMD LINE QA", { traceId, stage, status });
  }
  const callbackUrl = new URL(window.location.href);
  function resumeNews(url, started, marker, now) {
  const q=url.searchParams;
  const age=now-Number(started);
  if(!started || marker!==started || !(age>=0 && age<600000)) return false;
  if(url.pathname!=='/member/liff' || url.hash || !q.get('code') || !q.get('state')) return false;
  const expected={intent:'status',return_to:'/my-mmd/entry',view:'home',section:'updates'};
  const transport=['code','state','liffClientId','liffRedirectUri','friendship_status_changed','lineAppVersion'];
  return Object.entries(expected).every(([key,val])=>q.get(key)===val) &&
    [...q.keys()].every(k=>q.getAll(k).length===1 && (Object.hasOwn(expected,k) || transport.includes(k)));
}
  let returnToNews = false;
  if (confirmSwitch) try {
    const marker = window.sessionStorage.getItem(switchKey + ":news");
    window.sessionStorage.removeItem(switchKey + ":news");
    returnToNews = resumeNews(callbackUrl, window.sessionStorage.getItem(switchKey), marker, Date.now());
  } catch { returnToNews = false; }
  const callbackState = callbackUrl.searchParams.has("state");
  const returnedFromLogin = callbackState && callbackUrl.searchParams.has("code");
  let cancelledLogin = callbackState && callbackUrl.searchParams.has("error");

  async function readMember(path, deadline, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadline);
    try {
      const response = await fetch(path, {
        ...init,
        signal: controller.signal,
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        headers: {
          accept: "application/json",
          ...(path === "/member/api/liff/start" ? { "X-QA-Login-Request": traceId, ...(qaStatusView ? {"X-MMD-QA-View":"member-status"} : {}) } : {}),
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
      });
      if (path === "/member/api/liff/start") trace("start_response", response.status);
      const payload = await response.json();
      if (qaStatusView && path==='/member/api/liff/start' && response.status===403 && payload?.qaOnly===true &&
          payload.reason==='identity_mismatch' && payload.tokenVerified===true && payload.subjectMatched===false &&
          payload.actual_access==='restricted') return 'unlinked';
      if (path === "/member/api/liff/start" && response.status === 403 && payload?.reason === "token_expired") {
        expiredToken = true;
      }
      if (path === "/member/api/liff/profile" && confirmSwitch) {
        const d = payload?.data;
        const tier=response.status===200 && payload?.ok===true ? (function displayTier(d) {
  if (d?.source!=='isolated_qa_receipt' || d.qaOnly!==true || d.displayOnly!==true ||
      d.membership_status!=='active' || d.actual_access!=='checking' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(d.expiresAt) ||
      !Number.isFinite(Date.parse(d.expiresAt)) ||
      new Date(d.expiresAt).toISOString().slice(0,10)!==d.expiresAt ||
      d.expiresAt<new Date(Date.now()+25200000).toISOString().slice(0,10)) return null;
  if (d.tier==='Premium' && d.brand_audience==='sigil') return 'Premium';
  if (d.tier==='Standard' && d.brand_audience==='public') return 'Curated';
  return null;
})(d) : null;
        return tier ? {tier,expiresAt:d.expiresAt} : null;
      }
      return response.ok && payload?.ok === true;
    } finally {
      clearTimeout(timer);
    }
  }

  function openVerifiedHome() {
    if (navigating) return;
    navigating = true;
    lineState.textContent = "ยืนยันแล้ว";
    memberState.textContent = "กำลังตรวจสอบ";
    window.location.replace(config.focusUpdates ? "/my-mmd/entry?section=updates" : config.entryPath);
  }


  function offerExpired(inLiff) {
    if (!inLiff || window.location.origin !== "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" ||
        config.liffId !== "2012247942-w3oDpgpB") {
      offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่เพื่อกลับมายังรายการเดิม");
      return;
    }
    // Re-enter through the QA LIFF URL on a real user tap. Never forward callback parameters.
    const link = new URL("https://liff.line.me/2012247942-w3oDpgpB/");
    link.searchParams.set("intent", "status");
    if (config.vfinalParity) link.searchParams.set("vfinal_parity", "1");
    // Home return_to requests account selection. next requests fresh verification instead.
    if (config.focusUpdates) {
      link.searchParams.set("view", "home");
      link.searchParams.set("section", "updates");
    } else if (config.entryPath === "/my-mmd/entry" && !config.switching) {
      link.searchParams.set("next", "/my-mmd/");
    } else {
      link.searchParams.set("return_to", config.entryPath);
    }
    offerRetry("เซสชันหมดอายุครับ แตะเพื่อยืนยันอีกครั้งใน LINE หากยังเข้าไม่ได้ ให้ปิดหน้านี้แล้วเปิดจากแชตเดิม");
    retry.hidden = true;
    miniApp.href = link.href;
    miniApp.textContent = "ยืนยันอีกครั้งใน LINE";
    miniApp.classList.add("qa-reopen");
  }

  function offerRetry(message, { login = false } = {}) {
    heading.textContent = login ? "ยืนยันบัญชี MY MMD" : "ยังยืนยันบัญชีไม่ได้";
    status.textContent = message;
    lineState.textContent = "รอยืนยัน";
    memberState.textContent = "รอตรวจสอบ";
    retry.textContent = login ? "ยืนยันผ่าน LINE" : "ลองยืนยันอีกครั้ง";
    retry.hidden = false;
    miniApp.hidden = false;
  }

  async function verify({ retryRequested = false } = {}) {
    if (checking || navigating) return;
    checking = true;
    if (confirmSwitch) {
      proceed.hidden = true;
      proceed.onclick = null;
    }
    traceId = crypto.randomUUID();
    trace("verify_begin");
    retry.hidden = true;
    miniApp.hidden = true;
    heading.textContent = "ยืนยันบัญชี MY MMD";
    status.textContent = "กำลังยืนยันผ่าน LINE…";
    lineState.textContent = "กำลังยืนยัน";
    memberState.textContent = "รอตรวจสอบ";
    try {
      // An OAuth response belongs to the LINE attempt in this tab.
      // Let the SDK finish it before considering any prior browser session.
      if (!confirmSwitch && !retryRequested && !pendingFreshLogin() && !config.freshIdentity && !returnedFromLogin && !cancelledLogin &&
          await readMember("/member/api/liff/profile", config.profileDeadline).catch(() => false)) {
        openVerifiedHome();
        return;
      }
      if (cancelledLogin && !retryRequested) {
        if (config.switching) window.sessionStorage.removeItem(switchKey);
        offerRetry("การยืนยันผ่าน LINE ถูกยกเลิก กรุณาลองอีกครั้ง");
        return;
      }
      if (cancelledLogin) {
        for (const key of ["error", "error_description", "state"]) callbackUrl.searchParams.delete(key);
        window.history.replaceState(null, "", callbackUrl);
        cancelledLogin = false;
      }
      if (!config.liffId || !window.liff) {
        offerRetry("ช่องทางนี้ยังไม่พร้อมใช้งานครับ กรุณากลับมาเปิดผ่าน LINE ของ MMD อีกครั้ง");
        return;
      }
      trace("sdk_init_begin");
      let initDeadline;
      try {
        await Promise.race([
          window.liff.init({ liffId: config.liffId }),
          new Promise((_, reject) => {
            initDeadline = setTimeout(() => reject(new Error("liff_init_timeout")), 12000);
          }),
        ]);
      } catch {
        offerRetry("LINE ยังเปิดการยืนยันไม่สำเร็จ กรุณาลองเปิด MY MMD ใหม่จาก LINE");
        retry.onclick = () => window.location.reload();
        return;
      } finally {
        clearTimeout(initDeadline);
      }
      trace("sdk_init_complete");
      const inLiff = window.liff.isInClient();
      if (config.switching && !pendingFreshLogin()) {
        const started = Number(window.sessionStorage.getItem(switchKey));
        const elapsed = Date.now() - started;
        // A stripped callback may resume only a login started from this tab after logout.
        const resuming = started > 0 && elapsed >= 0 && elapsed < 10 * 60_000 && !retryRequested;
        if ((!returnedFromLogin && !resuming) || retryRequested || !window.liff.isLoggedIn()) {
          window.sessionStorage.removeItem(switchKey);
          if (!retryRequested) {
            offerRetry("เลือกบัญชี LINE ที่ต้องการใช้เข้า MY MMD", { login: true });
            return;
          }
          if (inLiff) {
            window.liff.openWindow({ url: destination.href, external: true });
            offerRetry("เลือกบัญชี LINE ในเบราว์เซอร์ที่เปิดขึ้น", { login: true });
            return;
          }
          if (window.liff.isLoggedIn()) window.liff.logout();
          beginLineLogin();
          return;
        }
        window.sessionStorage.removeItem(switchKey);
        expiredToken = false;
      }
      if (retryRequested && expiredToken) {
        trace("fresh_login_requested");
        if (inLiff) {
          offerExpired(true);
          return;
        }
        window.sessionStorage.setItem(recoveryKey, "1");
        window.liff.logout();
        // Initialize a fresh SDK instance on a URL without the previous OAuth response.
        window.location.replace(destination.href);
        return;
      }
      if (pendingFreshLogin()) {
        window.sessionStorage.removeItem(recoveryKey);
        if (!inLiff) {
          if (window.liff.isLoggedIn()) window.liff.logout();
          trace("fresh_login_redirect");
          beginLineLogin();
          return;
        }
      }
      if (!window.liff.isLoggedIn()) {
        if (retryRequested && !inLiff) {
          beginLineLogin();
        } else {
          offerRetry("ยืนยันผ่าน LINE เพื่อเปิด MY MMD", { login: true });
        }
        return;
      }
      trace("sdk_read_token");
      const idToken = window.liff.getIDToken();
      if (!idToken) {
        trace("sdk_token_missing");
        offerRetry("ไม่สามารถยืนยัน LINE ได้ในตอนนี้ครับ กรุณาเปิดใหม่ผ่าน LINE ของ MMD");
        return;
      }
      // This is an early rejection only. The Worker still verifies accepted tokens.
      if (tokenIsExpired(idToken)) {
        expiredToken = true;
        trace("sdk_token_expired");
        if (autoRecoverExpired(inLiff)) return;
        offerExpired(inLiff);
        return;
      }
      if (!config.vfinalParity) memberState.textContent = "กำลังตรวจสอบ";
      if (config.vfinalParity) {
        const form = document.createElement("form");
        form.method = "POST";
        form.action = "https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev/member/api/liff/start";
        const tokenField = document.createElement("input");
        tokenField.type = "hidden";
        tokenField.name = "id_token";
        tokenField.value = idToken;
        form.append(tokenField);
        if(!config.story){
          const active=await fetch('/member/api/liff/start',{method:'POST',headers:{'content-type':'application/json','X-MMD-QA-TMIB':'verify',...(config.hiei?{'X-MMD-Film':'hiei-035'}:{})},cache:'no-store',redirect:'error',body:JSON.stringify({id_token:idToken,liff_intent:'status'})});
          if(!active.ok){
            const reason=(await active.json().catch(()=>null))?.error;
            const stages={qa_line_unmatched:'QA-ID',qa_registry_unconfirmed:'QA-MEMBER',qa_switch_required:'QA-SWITCH'};
            if(Object.prototype.hasOwnProperty.call(stages,reason)){
              offerRetry('ยังยืนยันบัญชีไม่ได้ ('+stages[reason]+')');return;
            }
            throw Error('account_changed');
          }
          if(config.hiei){window.location.replace('/trustme?tmib=hiei-035');return;}
        }
        if(config.story){
          if(config.hiei){const film=document.createElement('input');film.type='hidden';film.name='film';film.value='hiei-035';form.append(film);}
          const r=await fetch('/qa/tmib/handoff/verify',{method:'POST',headers:{'content-type':'application/json','x-qa-tmib-check':'1'},cache:'no-store',redirect:'error',body:JSON.stringify({id_token:idToken})});
          const data=r.ok?await r.json():null;
          if(!/^[a-f0-9]{64}$/.test(data?.proof))throw Error('account_changed');
          const proof=document.createElement('input');proof.type='hidden';proof.name='proof';proof.value=data.proof;form.append(proof);
        }
        document.body.append(form);
        form.submit();
        return;
      }
      trace("start_send");
      const confirmed = await readMember("/member/api/liff/start", config.startDeadline, {
        method: "POST",
        body: JSON.stringify({ id_token: idToken, liff_intent: "status" }),
      });
      if (expiredToken) {
        if (autoRecoverExpired(inLiff)) return;
        offerExpired(inLiff);
        return;
      }
      if(confirmed==='unlinked'){
        window.sessionStorage.removeItem(autoRefreshKey);
        window.location.replace(config.focusUpdates ? "/my-mmd/entry?section=updates" : config.entryPath);
        return;
      }
      if (!confirmed) throw new Error("LINE verification failed");
      window.sessionStorage.removeItem(autoRefreshKey);
      if (confirmSwitch) {
        const epoch=()=>document.cookie.split(/;\s*/).find(s=>s.startsWith('__Host-mmdHomeEpoch='));
        const initial=epoch();
        const profile = await readMember("/member/api/liff/profile", config.profileDeadline).catch(() => null);
        const tier=profile?.tier;
        if(!initial || initial!==epoch()){offerRetry("กรุณาตรวจสอบบัญชีอีกครั้ง");return;}
        if (!tier) {
          offerRetry("ยังตรวจสอบแพ็กเกจ QA ไม่ได้ กรุณายืนยันบัญชีอีกครั้ง");
          return;
        }
        heading.textContent = "ตรวจบัญชี LINE QA";
        lineState.textContent = "ยืนยันแล้ว";
        memberState.textContent = (tier==='Curated'?'Standard QA · ถึง ':tier+' · ')+new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(profile.expiresAt));
        status.textContent = tier === "Curated" ? "บัญชีนี้เป็น Curated · วันที่มาจากหลักฐาน Standard QA หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE" : "บัญชีนี้เป็น " + tier + " หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE";
        retry.textContent = "เปลี่ยนบัญชี LINE";
        retry.hidden = false;
        proceed.textContent = "เข้า Home · " + tier;
        const live=()=>{
          if(initial===epoch())return true;
          proceed.hidden=true;proceed.onclick=null;proceed.textContent="";
          offerRetry("กรุณาตรวจสอบบัญชีอีกครั้ง");return false;
        };
        const frame=()=>{if(!navigating&&live())requestAnimationFrame(frame)};
        frame();
        proceed.onclick=()=>{
          if (!live()) return;
          if (returnToNews) config.focusUpdates = true;
          openVerifiedHome();
        };
        proceed.hidden = false;
        return;
      }
      openVerifiedHome();
    } catch {
      console.info("MY MMD LINE QA failure", { traceId, stage: traceStage });
      offerRetry("รับข้อมูลไม่สำเร็จครับ เปิดหน้าใหม่เพื่อตรวจสอบอีกครั้ง โดยไม่ส่งรายการเดิมซ้ำอัตโนมัติ");
    } finally {
      checking = false;
    }
  }

  retry.addEventListener("click", () => { if (!retry.onclick) void verify({ retryRequested: true }); });
  window.addEventListener("DOMContentLoaded", () => void verify(), { once: true });
`;

export function renderLiffHomeReturnShell(request, env = {}, commerceReturn = null, switching = false, vfinalParity = false) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const liffId = publicLiffId(env);
  if (vfinalParity) switching = isHomeAccountSwitch(request);
  const config = JSON.stringify({
    liffId,
    focusUpdates: !commerceReturn && !vfinalParity && wantsUpdates(request),
    switching,
    vfinalParity,
    hiei:vfinalParity && ['/member/liff','/trustme'].includes(new URL(request.url).pathname) && new URL(request.url).searchParams.get('tmib')==='hiei-035',
    story:vfinalParity && new URL(request.url).pathname==="/trustme",
    entryPath: new URL(request.url).searchParams.get("return_to") === "/my-mmd/home?vfinal=1" ? "/my-mmd/home?vfinal=1" : commerceReturn || MY_MMD_ENTRY_PATH,
    freshIdentity: vfinalParity || (!commerceReturn && wantsUpdates(request)) || Boolean(commerceReturn) || needsFreshHomeIdentity(request),
    startDeadline: START_DEADLINE_MS,
    profileDeadline: PROFILE_DEADLINE_MS,
  });
  const html = `<!doctype html>
<html lang="th" data-mmd-app="2027" data-mmd-world="public">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>MY MMD</title>
  <style>
    ${verifyFonts}
    :root{--mmd-font-th:"Noto Sans Thai","Inter",system-ui,sans-serif;--mmd-font-th-heading:var(--mmd-font-th);--mmd-font-en:"Inter",system-ui,sans-serif;--mmd-public-display:Canela,"Times New Roman",serif;color-scheme:light;font:15px/1.5 var(--mmd-font-th);background:#f6f0e8;color:#271d1d}
    html:lang(en) body{font-family:var(--mmd-font-en)}
    html:lang(en) h1{font-weight:400;font-synthesis:none}
    *{box-sizing:border-box}body{margin:0}.brand{display:flex;justify-content:center;align-items:center;height:72px;overflow:hidden}
    .brand img{width:96px;height:96px;object-fit:contain;flex:none}
    main{width:min(100%,480px);margin:0 auto;padding:0 16px 32px}
    .identity-hero{position:relative;isolation:isolate;overflow:hidden;min-height:216px;border-radius:19px;background:#542432;color:#fff5ea}
    .identity-hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 36%;z-index:-2}
    .identity-hero::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#311321dd,#401a2677 55%,transparent)}
    .identity-hero p{max-width:12ch;margin:0;padding:124px 18px 16px;font:400 30px/1.06 var(--mmd-public-display);font-synthesis:none}
    .verification{margin-top:16px;padding:18px;border:1px solid #e5d8cb;border-radius:18px;background:#fffaf4}
    h1{margin:0;color:#44212a;font-size:23px;line-height:1.25}
    #app-status{margin:9px 0 14px;color:#66524d}
    dl{margin:0;padding:0}.status-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid #ebdfd3}
    dt{font-weight:650}dd{margin:0;color:#6b4d46}
    button,a{font:inherit;color:inherit}button,a.qa-reopen{display:block;width:100%;min-height:44px;margin-top:12px;padding:11px 14px;color:#fffaf4;background:#6b283b;border:0;border-radius:12px;cursor:pointer}
    a{display:block;margin-top:8px;padding:8px 0;text-align:center;color:#6b283b;text-underline-offset:.2em}
    a.qa-reopen{box-sizing:border-box;text-decoration:none}
    [hidden]{display:none!important}
  </style>
  <script defer src="${LIFF_SDK_URL}"></script>
</head>
<body>
  <header class="brand"><img src="${verifyLogo}" alt="MMD Privé"></header>
  <main>
    <div class="identity-hero">
      <img src="${verifyHero}" alt="">
      <p lang="en">Verify your account</p>
    </div>
    <section class="verification" aria-labelledby="verify-heading">
      <h1 id="verify-heading">ยืนยันบัญชี MY MMD</h1>
      <p id="app-status" role="status">กำลังยืนยันผ่าน LINE…</p>
      <dl>
        <div class="status-row"><dt>LINE</dt><dd id="line-state">กำลังยืนยัน</dd></div>
        <div class="status-row"><dt>MY MMD</dt><dd id="member-state">รอตรวจสอบ</dd></div>
      </dl>
      <button id="qa-confirm-tier" type="button" hidden></button>
      <button id="mmd-home-line-retry" type="button" hidden>ลองยืนยันอีกครั้ง</button>
      <a id="mmd-home-mini-app" href="https://liff.line.me/${liffId}/?intent=status${!commerceReturn && !vfinalParity && !switching && wantsUpdates(request) ? "&amp;view=home&amp;section=updates" : ""}${vfinalParity ? "&amp;vfinal_parity=1" : ""}${(commerceReturn || switching) ? "&amp;return_to=" + encodeURIComponent(commerceReturn || MY_MMD_ENTRY_PATH) : ""}" rel="noreferrer" hidden>เปิด MY MMD ใน LINE</a>
    </section>
  </main>
  <style>${localeCss}</style>
  <script nonce="${nonce}">${localeScript('verify','public')}</script>
  <script nonce="${nonce}">const config = ${config};${client}</script>
</body>
</html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; script-src https://static.line-scdn.net 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; style-src 'unsafe-inline'; font-src data:; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action ${vfinalParity ? 'https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev/member/api/liff/start' : "'none'"}`,
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      "referrer-policy": vfinalParity ? "strict-origin" : "no-referrer",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow, noarchive",
      "x-mmd-liff-ui-mode": LIFF_HOME_PRESENTATION,
      "x-mmd-liff-return-target": commerceReturn || MY_MMD_ENTRY_PATH,
    },
  });
}
