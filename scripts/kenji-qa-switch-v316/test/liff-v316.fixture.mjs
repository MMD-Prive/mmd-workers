// v316 LIFF shell: real browser logic; test-only placeholders instead of artwork and locale assets.
const verifyFonts='',verifyLogo='',verifyHero='',localeCss='',localeScript=()=>'';
const MY_MMD_ENTRY_PATH='/my-mmd/entry', LIFF_HOME_PRESENTATION='home-return-v1';
const publicLiffId=env=>env.LINE_LIFF_ID;
const LIFF_SDK_URL='about:blank';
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
  let expiredToken = false;
  const recoveryKey = "mmd-qa-line-recover:" + config.entryPath + (config.vfinalParity ? ":vfinal" : "");
  const autoRefreshKey = recoveryKey + ":auto-refresh";
  const switchKey = "mmd-qa-home-account-selection" + (config.vfinalParity ? ":vfinal" : "");
  const destination = new URL("/member/liff?intent=status", window.location.origin);
  destination.searchParams.set("return_to", config.entryPath);
  if (config.vfinalParity) destination.searchParams.set("vfinal_parity", "1");

  function beginLineLogin() {
    if (config.entryPath === "/my-mmd/entry") {
      window.sessionStorage.setItem(switchKey, String(Date.now()));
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
          ...(path === "/member/api/liff/start" ? { "X-QA-Login-Request": traceId } : {}),
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
      });
      if (path === "/member/api/liff/start") trace("start_response", response.status);
      const payload = await response.json();
      if (path === "/member/api/liff/start" && response.status === 403 && payload?.reason === "token_expired") {
        expiredToken = true;
      }
      if (path === "/member/api/liff/profile" && confirmSwitch) {
        const d = payload?.data;
        return response.status === 200 && payload?.ok === true && d?.qaOnly === true &&
          d.source === "isolated_qa_receipt" && d.membership_status === "active" &&
          ["Standard", "Premium"].includes(d.tier) ? d.tier : null;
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
    window.location.replace(config.entryPath);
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
    if (config.entryPath === "/my-mmd/entry" && !config.switching) {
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
      if (!confirmed) throw new Error("LINE verification failed");
      window.sessionStorage.removeItem(autoRefreshKey);
      if (confirmSwitch) {
        const tier = await readMember("/member/api/liff/profile", config.profileDeadline).catch(() => null);
        if (!tier) {
          offerRetry("ยังตรวจสอบแพ็กเกจ QA ไม่ได้ กรุณายืนยันบัญชีอีกครั้ง");
          return;
        }
        heading.textContent = "ตรวจบัญชี LINE QA";
        lineState.textContent = "ยืนยันแล้ว";
        memberState.textContent = tier;
        status.textContent = "บัญชีนี้เป็น " + tier + " หากไม่ตรงกับที่ต้องการทดสอบ กรุณาเปลี่ยนบัญชี LINE";
        retry.textContent = "เปลี่ยนบัญชี LINE";
        retry.hidden = false;
        proceed.textContent = "เข้า Home · " + tier;
        proceed.onclick = openVerifiedHome;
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
    switching,
    vfinalParity,
    entryPath: new URL(request.url).searchParams.get("return_to") === "/my-mmd/home?vfinal=1" ? "/my-mmd/home?vfinal=1" : commerceReturn || MY_MMD_ENTRY_PATH,
    freshIdentity: vfinalParity || Boolean(commerceReturn) || needsFreshHomeIdentity(request),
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
      <a id="mmd-home-mini-app" href="https://liff.line.me/${liffId}/?intent=status${vfinalParity ? "&amp;vfinal_parity=1" : ""}${(commerceReturn || switching) ? "&amp;return_to=" + encodeURIComponent(commerceReturn || MY_MMD_ENTRY_PATH) : ""}" rel="noreferrer" hidden>เปิด MY MMD ใน LINE</a>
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

export {client};
