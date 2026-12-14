// Offline successor delta for the existing Production LINE handlers. No upload or activation.
import { createHash } from "node:crypto";

export const pins = Object.freeze({
  "pages": {
    "version": "4d199266-9b74-4f82-b2eb-f87b3450b1df",
    "module": "model-console-live-entrypoint.js",
    "before": "dff5f64c9d9df5c33cc47db42c891e0b4248cabafbe85cc77ac90480dc3484ab",
    "after": "cf3bb87dfbf2ce0958e08e190cfb93e9caec3e499b1773bcc7b2fb53ecf814a0"
  },
  "dashboard": {
    "version": "7a929856-c1ad-47f7-af0a-c53fa44068a9",
    "module": "liff-home-return-shell.mjs",
    "before": "268550a7f9d4d897be21e89f3d24fa959a500368b1fc72027bbf9faf3d72c541",
    "after": "8cde5187628bb3d4184ce295c7b541de8b4287b29c5d281fa7a330dc7a4119cd"
  }
});

export function rewritePages(source) {
  const once = (text, before, after) => {
    if (text.split(before).length !== 2) throw Error("Unexpected LINE recovery source anchor: " + before.slice(0, 70));
    return text.replace(before, () => after);
  };
  const region = (text, start, end, rewrite) => {
    const from = text.indexOf(start), to = text.indexOf(end, from + start.length);
    if (from < 0 || to < 0 || text.indexOf(start, from + start.length) >= 0) throw Error("Unexpected active LINE recovery region");
    return text.slice(0, from) + rewrite(text.slice(from, to)) + text.slice(to);
  };
  source = region(source, "  async function verifyLineIdToken3(idToken, env) {", '  __name(verifyLineIdToken3, "verifyLineIdToken");', text => {
    text = once(text, "      const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL3;", "      const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL3;\n      let expired = false;");
    text = once(text, '        if (!response6.ok || !payload || typeof payload !== "object") continue;', `        if (!response6.ok || !payload || typeof payload !== "object") {
          // Only LINE's verifier can classify expiration. No browser claims are trusted.
          if (response6.status === 400 && payload?.error === "invalid_request" && payload?.error_description === "IdToken expired.") expired = true;
          continue;
        }`);
    text = once(text, '        if (sub && aud === channelId && Number.isFinite(exp) && exp * 1e3 > Date.now()) return { ok: true, sub };', `        if (sub && aud === channelId && Number.isFinite(exp) && exp * 1e3 > Date.now()) return { ok: true, sub };
        if (sub && aud === channelId && Number.isFinite(exp) && exp > 0 && exp * 1e3 <= Date.now()) expired = true;`);
    return once(text, '      return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };', `      if (expired) return { ok: false, status: 401, code: "LINE_ID_TOKEN_EXPIRED", message: "LINE identity verification expired." };
      return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };`);
  });
  source = region(source, "function renderShell(config, nonce) {", '__name(renderShell, "renderShell");', text => {
    const recovery = String.raw`
  // One user-requested fresh LINE login; the marker contains no identity or payment data.
  const lineRecoveryKey = "mmd-production-signup-line-recovery";
  let lineRecoveryBlocked = Boolean(lineRecoveryState() || window.location.hash === "#mmd-line-recovery");
  let lineRecoveryLeaving = false;
  function lineRecoveryState() {
    try {
      const value = JSON.parse(sessionStorage.getItem(lineRecoveryKey) || "null");
      if (value && ["pending", "attempted"].includes(value.stage) && Number.isFinite(value.at) &&
          Date.now() >= value.at && Date.now() - value.at < 120000) return value.stage;
      sessionStorage.removeItem(lineRecoveryKey);
    } catch {}
    return null;
  }
  function setLineRecovery(stage) {
    try {
      if (stage === null) sessionStorage.removeItem(lineRecoveryKey);
      else sessionStorage.setItem(lineRecoveryKey, JSON.stringify({stage, at:Date.now()}));
      return true;
    } catch { return false; }
  }
  function lineRecoveryEntry() {
    const destination = new URL(window.location.href);
    if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(destination.origin)) throw Error("LINE_RECOVERY_ORIGIN");
    const direct = destination.searchParams;
    const raw = direct.get("liff.state") || direct.get("liff_state") || "";
    // URL.searchParams has already decoded the outer transport, as in the active shell.
    const nested = new URLSearchParams(raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : raw);
    for (const key of ["intent","liff_intent","view","world","lang","locale","campaign","promo_code","return_to","ref","album","model","grant"]) {
      if (!direct.has(key) && nested.has(key)) direct.set(key, nested.get(key));
    }
    for (const key of ["code","state","error","error_description","liffClientId","liffRedirectUri","liff.state","liff_state","liff.referrer","redirectedFromLIFF"]) direct.delete(key);
    direct.set("intent", CONFIG.intent);
    if (CONFIG.promoCode) direct.set("promo_code", CONFIG.promoCode);
    destination.pathname = "/member/liff";
    destination.hash = "";
    return destination.href;
  }
  async function beginLineRecovery() {
    const entry = lineRecoveryEntry();
    if (window.liff.isInClient()) {
      window.liff.openWindow({url:entry + "#mmd-line-recovery", external:true});
      lineRecoveryLeaving = false;
      return;
    }
    if (!setLineRecovery("pending")) throw Error("LINE_RECOVERY_STORAGE");
    try {
      if (window.liff.isLoggedIn()) window.liff.logout();
      window.location.replace(entry);
    } catch (error) { setLineRecovery(null); throw error; }
  }
  function offerLineRecovery(message = "เซสชัน LINE หมดอายุ กรุณายืนยันใหม่เพื่อกลับมายังหน้าเดิมครับ") {
    lineRecoveryBlocked = true;
    signupPackages.replaceChildren();
    const privatePlans = document.getElementById("private-signup-packages");
    if (privatePlans) { privatePlans.replaceChildren(); delete privatePlans.dataset.ready; }
    show(message);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "ยืนยัน LINE ใหม่";
    button.addEventListener("click", async () => {
      if (lineRecoveryLeaving) return;
      lineRecoveryLeaving = true;
      button.disabled = true;
      try { await beginLineRecovery(); }
      catch { lineRecoveryLeaving = false; show("ยังเริ่มยืนยัน LINE ใหม่ไม่ได้ครับ กรุณาลองอีกครั้ง"); }
      finally { if (!lineRecoveryLeaving) button.disabled = false; }
    });
    actions.replaceChildren(button);
  }
  async function continueLineRecovery() {
    if (window.location.hash === "#mmd-line-recovery") {
      if (window.liff.isInClient() || !setLineRecovery("pending")) { offerLineRecovery(); return true; }
      window.history.replaceState(null, "", lineRecoveryEntry());
    }
    const state = lineRecoveryState();
    const params = new URL(window.location.href).searchParams;
    if (params.has("error") && params.has("state")) {
      offerLineRecovery("การยืนยัน LINE ถูกยกเลิก กรุณาลองอีกครั้งครับ");
      return true;
    }
    if (state === "pending") {
      if (window.liff.isInClient() || !setLineRecovery("attempted")) { offerLineRecovery(); return true; }
      if (window.liff.isLoggedIn()) window.liff.logout();
      await window.liff.login({redirectUri:lineRecoveryEntry()});
      return true;
    }
    if (state === "attempted" && !window.liff.isLoggedIn()) {
      offerLineRecovery("การยืนยัน LINE ยังไม่สำเร็จ กรุณาลองอีกครั้งครับ");
      return true;
    }
    return false;
  }
`;
    text = once(text, "  let busy = false;", "  let busy = false;\n" + recovery);
    text = once(text, "  async function purchasePrivateMembership(packageCode) {\n    if (busy) return;", "  async function purchasePrivateMembership(packageCode) {\n    if (busy || lineRecoveryBlocked) return;");
    text = once(text, "  async function purchasePublicMembership(packageCode) {\n    if (busy) return;", "  async function purchasePublicMembership(packageCode) {\n    if (busy || lineRecoveryBlocked) return;");
    text = once(text, '  async function enterSignupDirect() {\n    if (appEntered) return;\n    appEntered = true;', '  async function enterSignupDirect() {\n    if (appEntered) return;\n    appEntered = true;\n    if (lineRecoveryBlocked) { void boot({ existingProfileChecked:true }); return; }');
    text = once(text, '    welcomeContextPromise = resolveInitialWelcomeContext();\n    existingProfilePromise = readProfile({ hydrate: false, silent: true }).catch(() => null);', '    welcomeContextPromise = CONFIG.intent === "signup" && lineRecoveryBlocked ? Promise.resolve(false) : resolveInitialWelcomeContext();\n    existingProfilePromise = CONFIG.intent === "signup" && lineRecoveryBlocked ? Promise.resolve(null) : readProfile({ hydrate: false, silent: true }).catch(() => null);');
    text = once(text, '    if (!existingProfileChecked) {', '    if (!existingProfileChecked && !(CONFIG.intent === "signup" && lineRecoveryBlocked)) {');
    text = once(text, '      await customerLoading.waitFor(() => window.liff.init({ liffId: CONFIG.liffId }), CONFIG.intent === "signup" ? "signup" : "home");\n      if (window.liff.isInClient()) signupLineEntry?.classList.add("hidden");', `      await customerLoading.waitFor(() => window.liff.init({ liffId: CONFIG.liffId }), CONFIG.intent === "signup" ? "signup" : "home");
      if (CONFIG.intent === "signup" && await continueLineRecovery()) return;
      if (window.liff.isInClient()) signupLineEntry?.classList.add("hidden");`);
    text = once(text, '    if (!response.ok || payload.ok !== true) {\n      if (payload.data) render(payload.data);', `    if (!response.ok || payload.ok !== true) {
      if (CONFIG.intent === "signup" && endpoint === CONFIG.startEndpoint && response.status === 401 &&
          payload?.error?.code === "LINE_ID_TOKEN_EXPIRED") { offerLineRecovery(); return null; }
      if (payload.data) render(payload.data);`);
    text = once(text, '    render(payload.data || {});\n    return payload.data || {};', `    if (CONFIG.intent === "signup" && endpoint === CONFIG.startEndpoint) {
      setLineRecovery(null);
      lineRecoveryBlocked = false;
    }
    render(payload.data || {});
    return payload.data || {};`);
    return text;
  });
  return source;
}

export function rewriteHome(source) {
  const once = (text, before, after) => {
    if (text.split(before).length !== 2) throw Error("Unexpected Home recovery source anchor: " + before.slice(0, 70));
    return text.replace(before, () => after);
  };
  source = once(source, '  let navigating = false;', String.raw`  let navigating = false;
  let lineRecoveryRequired = false;
  const lineRecoveryKey = "mmd-production-home-line-recovery";
  function lineRecoveryState() {
    try {
      const value = JSON.parse(sessionStorage.getItem(lineRecoveryKey) || "null");
      if (value && ["pending", "attempted"].includes(value.stage) && Number.isFinite(value.at) &&
          Date.now() >= value.at && Date.now() - value.at < 120000) return value.stage;
      sessionStorage.removeItem(lineRecoveryKey);
    } catch {}
    return null;
  }
  function setLineRecovery(stage) {
    try {
      if (stage === null) sessionStorage.removeItem(lineRecoveryKey);
      else sessionStorage.setItem(lineRecoveryKey, JSON.stringify({stage, at:Date.now()}));
      return true;
    } catch { return false; }
  }
  function lineRecoveryEntry() {
    const destination = new URL("/member/liff?intent=status", window.location.origin);
    if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(destination.origin)) throw Error("LINE_RECOVERY_ORIGIN");
    destination.searchParams.set("return_to", config.entryPath);
    return destination.href;
  }
  async function beginLineRecovery() {
    const entry = lineRecoveryEntry();
    if (window.liff.isInClient()) {
      window.liff.openWindow({url:entry + "#mmd-line-recovery",external:true});
      offerRetry("ยืนยันต่อในเบราว์เซอร์ที่เปิดไว้ครับ");
      return;
    }
    if (!setLineRecovery("pending")) throw Error("LINE_RECOVERY_STORAGE");
    try {
      if (window.liff.isLoggedIn()) window.liff.logout();
      window.location.replace(entry);
    } catch (error) { setLineRecovery(null); throw error; }
  }`);
  source = once(source, '      const payload = await response.json();\n      return response.ok && payload?.ok === true;', `      const payload = await response.json();
      if (path === "/member/api/liff/start" && response.status === 401 && payload?.error?.code === "LINE_ID_TOKEN_EXPIRED") {
        throw new Error("LINE_ID_TOKEN_EXPIRED");
      }
      return response.ok && payload?.ok === true;`);
  source = once(source, '    navigating = true;\n    lineState.textContent = "ยืนยันแล้ว";', '    navigating = true;\n    setLineRecovery(null);\n    lineRecoveryRequired = false;\n    lineState.textContent = "ยืนยันแล้ว";');
  source = once(source, '      if (cancelledLogin && !retryRequested) {\n        offerRetry(', '      if (cancelledLogin && !retryRequested) {\n        if (lineRecoveryState()) lineRecoveryRequired = true;\n        offerRetry(');
  source = once(source, '      if (config.switchAccount && retryRequested) {', `      if (retryRequested && lineRecoveryRequired) {
        await beginLineRecovery();
        return;
      }
      if (window.location.hash === "#mmd-line-recovery") {
        if (window.liff.isInClient() || !setLineRecovery("pending")) {
          lineRecoveryRequired = true;
          offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยันใหม่เพื่อกลับมายังหน้าเดิมครับ");
          return;
        }
        window.history.replaceState(null, "", lineRecoveryEntry());
      }
      const recovery = lineRecoveryState();
      if (recovery === "pending") {
        if (window.liff.isInClient() || !setLineRecovery("attempted")) {
          lineRecoveryRequired = true;
          offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยันใหม่เพื่อกลับมายังหน้าเดิมครับ");
          return;
        }
        if (window.liff.isLoggedIn()) window.liff.logout();
        await window.liff.login({redirectUri:lineRecoveryEntry()});
        return;
      }
      if (recovery === "attempted" && !window.liff.isLoggedIn()) {
        lineRecoveryRequired = true;
        offerRetry("การยืนยัน LINE ยังไม่สำเร็จ กรุณาลองอีกครั้งครับ");
        return;
      }
      if (config.switchAccount && retryRequested) {`);
  source = once(source, '    } catch {\n      offerRetry("รับข้อมูลไม่สำเร็จครับ เปิดหน้าใหม่เพื่อตรวจสอบอีกครั้ง โดยไม่ส่งรายการเดิมซ้ำอัตโนมัติ");', `    } catch (error) {
      if (error?.message === "LINE_ID_TOKEN_EXPIRED") {
        lineRecoveryRequired = true;
        offerRetry("เซสชัน LINE หมดอายุ กรุณายืนยันใหม่เพื่อกลับมายังหน้าเดิมครับ");
        retry.textContent = "ยืนยัน LINE ใหม่";
      } else {
        offerRetry("รับข้อมูลไม่สำเร็จครับ เปิดหน้าใหม่เพื่อตรวจสอบอีกครั้ง โดยไม่ส่งรายการเดิมซ้ำอัตโนมัติ");
      }`);
  return source;
}

export function rewriteVerifierSource(source) {
  const once = (text, before, after) => {
    if (text.split(before).length !== 2) throw Error("Unexpected maintained verifier anchor");
    return text.replace(before, () => after);
  };
  source = once(source, "    const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL;", "    const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL;\n    let expired = false;");
  source = once(source, '      if (!response.ok || !payload || typeof payload !== "object") continue;', `      if (!response.ok || !payload || typeof payload !== "object") {
        // LINE alone distinguishes expiration; never decode browser claims for identity.
        if (response.status === 400 && payload?.error === "invalid_request" && payload?.error_description === "IdToken expired.") expired = true;
        continue;
      }`);
  source = once(source, '      if (sub && aud === channelId && Number.isFinite(exp) && exp * 1000 > Date.now()) return { ok: true, sub };', `      if (sub && aud === channelId && Number.isFinite(exp) && exp * 1000 > Date.now()) return { ok: true, sub };
      if (sub && aud === channelId && Number.isFinite(exp) && exp > 0 && exp * 1000 <= Date.now()) expired = true;`);
  return once(source, '    return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };', `    if (expired) return { ok: false, status: 401, code: "LINE_ID_TOKEN_EXPIRED", message: "LINE identity verification expired." };
    return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };`);
}

export function compose(kind, active, source) {
  const pin = pins[kind];
  if (!pin || active !== pin.version || createHash("sha256").update(source).digest("hex") !== pin.before) throw Error("Production LINE recovery baseline changed");
  const result = (kind === "pages" ? rewritePages : rewriteHome)(source);
  if (createHash("sha256").update(result).digest("hex") !== pin.after) throw Error("Unexpected Production LINE recovery output");
  return result;
}

