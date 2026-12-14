// Both exports are self-contained so the pinned production module can embed
// their source without rebuilding its existing presentation wrapper.
export function modelAccountResetResponse(request, { enabled, origin, path } = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const json = (status, error) => new Response(JSON.stringify({ ok: false, error }), { status, headers });
  if (enabled !== true || !["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(origin) ||
      typeof path !== "string" || !/^\/sigil\/model\/dashboard(?:\/[A-Za-z0-9_-]+)*\/?$/.test(path)) {
    return json(404, "not_found");
  }
  const url = new URL(request.url);
  if (url.origin !== origin || url.pathname !== path) return json(404, "not_found");
  if (request.method !== "POST") {
    headers.set("Allow", "POST");
    return json(405, "method_not_allowed");
  }
  if (request.headers.get("Origin") !== origin || request.headers.get("x-mmd-account-action") !== "restart") {
    return json(403, "model_account_restart_forbidden");
  }
  // Explicit browser sign-out only. No identity, cookie value or request body
  // is read, and no job, profile, entitlement or backend record is changed.
  headers.append("Set-Cookie", "mmd_model_session_v1=; Path=/v1/model; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  headers.append("Set-Cookie", "mmd_liff_boot=; Path=/; Max-Age=0; Secure; SameSite=Lax");
  headers.append("Set-Cookie", "mmd_model_selected_job=; Path=/sigil/model/dashboard; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  headers.append("Set-Cookie", "mmd_model_selected_job_session=; Path=/sigil/model/dashboard; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  return new Response(JSON.stringify({ ok: true, action: "model_browser_session_cleared" }), { status: 200, headers });
}

export function attachModelAccountRecovery(html, { enabled, verifyUrl, resetUrl, chooseAccount = false } = {}) {
  if (enabled !== true) return html;
  function approvedUrl(value, allowVerifyQuery) {
    let url;
    try { url = new URL(value); } catch { throw new Error("model_account_recovery_url_invalid"); }
    if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin) || url.username || url.password || url.hash ||
        !/^\/sigil\/model\/dashboard(?:\/[A-Za-z0-9_-]+)*\/?$/.test(url.pathname)) {
      throw new Error("model_account_recovery_url_invalid");
    }
    const values = { flow: ["verify"], source: ["model_verify"], liff_env: ["published", "review", "developing"] };
    for (const [key, value] of url.searchParams) {
      if (!allowVerifyQuery || !Object.hasOwn(values, key) || !values[key].includes(value) || url.searchParams.getAll(key).length !== 1) {
        throw new Error("model_account_recovery_url_invalid");
      }
    }
    return url;
  }
  const verify = approvedUrl(verifyUrl, true);
  const reset = approvedUrl(resetUrl, false);
  if (verify.origin !== reset.origin || verify.pathname !== reset.pathname) throw new Error("model_account_recovery_url_invalid");
  const anchors = [
    "</style>",
    '    <small class="mmd-digital-detail" id="detail"></small>',
    '  var meter=document.getElementById("loading-meter");',
    "  function showFailure(code){",
    "  async function continueIntoApp(){\n    try{",
    "      await initializeLine();",
    'var exchange=await boundedFetch("/v1/model/liff/exchange",',
    "      var exchangeBody=await exchange.json().catch(function(){return null});",
    "if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true)",
    "      window.location.replace(dashboard.pathname+dashboard.search);return;",
    "  await continueIntoApp();",
  ];
  if (typeof html !== "string" || html.includes('id="model-account-recovery"') ||
      anchors.some(anchor => html.split(anchor).length !== 2) ||
      !/var dashboard=new URL\("\/sigil\/model\/(?:console\/fold|dashboard\/r5-qa\/fold)",window\.location\.origin\);/.test(html)) {
    throw new Error("model_account_recovery_template_mismatch");
  }
  const config = JSON.stringify({ verifyUrl: verify.href, resetUrl: reset.href, chooseAccount: chooseAccount === true }).replaceAll("<", "\\u003c");
  // Keep the inline runtime as text: bundling must not introduce closure helpers
  // into code that is embedded in the existing Verify script.
  const runtime = `
  var modelAccountRecovery=(function(config){
    var pending=new Set();
    var busy=false;
    var panel=document.getElementById("model-account-recovery");
    var button=document.getElementById("model-account-switch");
    var message=document.getElementById("model-account-message");
    var state={switching:false,ready:false};
    function say(text){if(message)message.textContent=text;}
    state.show=function(){if(panel)panel.hidden=false;};
    state.fetch=function(input,init){
      var exchange=false;
      try{
        var url=new URL(typeof input==="string"?input:input.url||String(input),window.location.origin);
        exchange=url.origin===window.location.origin&&url.pathname==="/v1/model/liff/exchange";
      }catch(_){}
      if(!exchange)return globalThis.fetch(input,init);
      if(state.switching)return Promise.reject(new Error("model_account_switch_in_progress"));
      var operation;
      try{operation=Promise.resolve(globalThis.fetch(input,init));}catch(error){operation=Promise.reject(error);}
      pending.add(operation);
      operation.then(function(){pending.delete(operation);},function(){pending.delete(operation);});
      return operation;
    };
    async function restart(event){
      if(event&&event.preventDefault)event.preventDefault();
      if(busy)return;
      busy=true;
      state.switching=true;
      state.show();
      if(button)button.disabled=true;
      say("กำลังเตรียมเปลี่ยนบัญชี LINE…");
      try{
        if(!state.ready){await initializeLine.call(null);state.ready=true;}
        var sdk=window.liff;
        if(!sdk||typeof sdk.isInClient!=="function")throw new Error("line_sdk_unavailable");
        var inClient=sdk.isInClient();
        if(inClient!==true&&inClient!==false)throw new Error("line_sdk_unavailable");
        if(inClient){
          if(typeof sdk.openWindow!=="function")throw new Error("line_sdk_unavailable");
        }else if(typeof sdk.logout!=="function"||typeof sdk.login!=="function"){
          throw new Error("line_sdk_unavailable");
        }
        // The deadline wrapper can settle while the actual fetch is pending.
        // Wait for its headers/rejection before clearing any browser cookies.
        // Once switching is true this IIFE cannot start another old exchange.
        await Promise.all(Array.from(pending,function(operation){return operation.then(function(){},function(){});}));
        if(inClient){
          var external=new URL(config.verifyUrl);
          external.searchParams.set("account","change");
          await sdk.openWindow({url:external.href,external:true});
          say("หน้านี้ใช้บัญชี LINE ที่เปิดอยู่ เลือกบัญชีอื่นในเบราว์เซอร์ที่เปิดขึ้น แล้วเลือก Log in to another account เพื่อใช้อีเมลหรือ QR");
          return;
        }
        var response=await boundedFetch(config.resetUrl,{
          method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
          headers:{accept:"application/json","x-mmd-account-action":"restart"}
        },15000);
        var body=await response.json().catch(function(){return null;});
        if(response.status!==200||!response.ok||!body||body.ok!==true||body.action!=="model_browser_session_cleared")throw new Error("model_account_reset_failed");
        await sdk.logout();
        say("ที่หน้า LINE เลือก Log in to another account แล้วใช้อีเมลหรือ QR ตามตัวเลือกที่ LINE แสดง");
        await sdk.login({redirectUri:config.verifyUrl});
      }catch(_){
        say("ยังเปลี่ยนบัญชีไม่ได้ ลองกดอีกครั้งครับ");
      }finally{
        busy=false;
        if(button)button.disabled=false;
      }
    }
    if(button)button.addEventListener("click",restart);
    return state;
  })(${config});
  var fetch=modelAccountRecovery.fetch;
`;
  const styles = '\n#model-account-recovery[hidden]{display:none}#model-account-recovery{margin-top:20px;padding-top:16px;border-top:1px solid rgba(231,204,137,.2)}#model-account-switch{display:block;width:100%;min-height:48px;padding:12px 14px;border:1px solid #806b3d;border-radius:12px;background:transparent;color:#f6f1e3;font:inherit;font-size:14px;line-height:1.6;cursor:pointer}#model-account-switch:disabled{opacity:.6;cursor:wait}#model-account-message{margin:10px 0 0;color:#c0c0b5;font-size:13px;line-height:1.7}\n';
  const control = '\n    <section id="model-account-recovery" hidden aria-label="เปลี่ยนบัญชี LINE"><button id="model-account-switch" type="button" aria-describedby="model-account-message">ใช้ LINE บัญชีอื่น · อีเมล / QR</button><p id="model-account-message" role="status">ที่หน้า LINE เลือก Log in to another account แล้วใช้อีเมลหรือ QR ตามตัวเลือกที่ LINE แสดง</p></section>';
  return html.replace(anchors[0], styles + anchors[0])
    .replace(anchors[1], anchors[1] + control)
    .replace(anchors[2], anchors[2] + runtime)
    .replace(anchors[3], anchors[3] + "\n    if(modelAccountRecovery.switching)return;\n    modelAccountRecovery.show();")
    .replace(anchors[4], "  async function continueIntoApp(){\n    if(modelAccountRecovery.switching)return;\n    try{")
    .replace(anchors[5], anchors[5] + "\n      modelAccountRecovery.ready=true;\n      if(modelAccountRecovery.switching)return;")
    .replace(anchors[7], anchors[7] + "\n      if(modelAccountRecovery.switching)return;")
    .replace(anchors[9], "      if(!modelAccountRecovery.switching)window.location.replace(dashboard.pathname+dashboard.search);return;")
    .replace(anchors[10], chooseAccount === true
      ? '  if(meter)meter.hidden=true;\n  status.textContent="เลือกบัญชี LINE ที่ต้องการใช้";\n  pill.textContent="MY MODEL · LINE";\n  modelAccountRecovery.show();'
      : anchors[10]);
}
