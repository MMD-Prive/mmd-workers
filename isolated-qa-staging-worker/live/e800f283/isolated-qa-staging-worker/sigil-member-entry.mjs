import { captureVerifiedQaSubject } from "./real-member-link-capture.mjs";
import { serializeMemberWorlds } from "../shared/member-worlds.mjs";

export const QA_MEMBER_ORIGIN = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const LIFF_ID = "2012247942-w3oDpgpB";
const CHANNEL = "2012247942";
const entry = "/member/liff?intent=status&world=private";
const skin = "/liff-payment/index.html";
const exchange = "/qa/sigil-member/session";
const script = "/qa/sigil-member/liff.js";
const assets = new Set([skin, "/liff-payment/member.css", "/liff-payment/member.js",
  "/liff-payment/sigil.svg", "/liff-payment/sigil-hero.webp"]);
const membership = "/qa/sigil-member/membership";
const renewal = "/qa/sigil-member/renewal-offer";
const qaSessionName = "__Host-sigil_qa_liff";
const upstreamSessionName = "__Host-mmd_liff_session";

function entryRequested(url) {
  if (!["/member/liff", "/member/liff/"].includes(url.pathname)) return false;
  const state = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  const nested = new URLSearchParams(state.includes("?") ? state.slice(state.indexOf("?") + 1) : state);
  const intent = url.searchParams.get("intent") ?? nested.get("intent");
  if (intent === "renew") {
    const world = url.searchParams.get("world") ?? nested.get("world");
    return world === "private" ? "renew" : false;
  }
  if (intent === "continue_payment") return "resume";
  return intent === "status" &&
    (url.searchParams.get("world") ?? nested.get("world")) === "private";
}

function fail(status, headers = { "Cache-Control": "no-store" }) {
  return Response.json({ok: false, error: {code: "SIGIL_MEMBER_ENTRY_UNAVAILABLE"}}, {
    status, headers,
  });
}

const makeClient = (target = entry, destination = skin) => `
const message = document.querySelector("[role=status]");
let phase = "LINE_INIT";
async function signIn() {
  await liff.init({liffId: ${JSON.stringify(LIFF_ID)}});
  if (!liff.isLoggedIn()) {
    liff.login({redirectUri: location.origin + ${JSON.stringify(target)}});
    return;
  }
  phase = "LINE_TOKEN";
  const token = liff.getIDToken();
  if (!token) throw new Error();
  phase = "QA_REQUEST";
  const response = await fetch(${JSON.stringify(exchange)}, {
    method: "POST", credentials: "same-origin",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({id_token: token}),
  });
  if (!response.ok || response.redirected) {
    let diagnostic;
    try { diagnostic = (await response.json())?.error?.stage; } catch {}
    phase = /^QA_(MEMBER_(CONFIG|VERIFY)|READER_(BINDING|CALL(?:_TIMEOUT|_FETCH|_JSON)?|PROFILE|HTTP_[1-5][0-9]{2})|SESSION_WRITE)$/.test(diagnostic || "") || ["QA_LINE_CHANNEL","QA_LINE_TOKEN","QA_LINE_ACCOUNT","QA_MATCH_DENIED","QA_MATCH_UNAVAILABLE","QA_CAPTURE_INACTIVE","QA_CAPTURE_STORED","QA_CAPTURE_EXISTS","QA_CAPTURE_WRITE","QA_LINE_EXPIRED","QA_LINE_INVALID","QA_LINE_ISSUER","QA_LINE_CLAIMS","QA_MEMBER_START","QA_MEMBER_COOKIE"].includes(diagnostic) ? diagnostic : "QA_HTTP_" + response.status;
    if (phase === "QA_LINE_EXPIRED") {
      message.textContent = "เซสชัน LINE หมดอายุ กรุณายืนยัน LINE ใหม่";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "ยืนยัน LINE ใหม่";
      retry.addEventListener("click", () => {
        const redirectUri = location.origin + ${JSON.stringify(target)};
        try {
          if (liff.isInClient()) {
            liff.openWindow({url: redirectUri, external: true});
          } else {
            liff.logout();
            liff.login({redirectUri});
          }
        } catch {
          message.textContent = "เริ่มยืนยัน LINE ใหม่ไม่ได้ กรุณาลองอีกครั้ง";
        }
      });
      message.after(retry);
      return;
    }
    throw new Error();
  }
  location.replace(${JSON.stringify(destination)});
}
signIn().catch(() => { message.textContent = "เปิดเซสชันสมาชิกไม่ได้ครับ รหัส QA " + phase; });
`;

function memberCookie(request) {
  const entries = (request.headers.get("Cookie") || "").split(";").map(value => value.trim())
    .filter(value => value.startsWith(qaSessionName + "="));
  if (entries.length !== 1) return null;
  const value = entries[0].slice(qaSessionName.length + 1);
  return /^[A-Za-z0-9._~-]+$/.test(value) ? upstreamSessionName + "=" + value : null;
}

async function backendRead(env, path, cookie) {
  return env.QA_MEMBER_PAGES.fetch(new Request(QA_MEMBER_ORIGIN + path, {
    headers: { Accept: "application/json", Cookie: cookie }, redirect: "manual",
  }));
}

// Member Pages may rotate the session on a read. Keep the next bound request and
// the browser in sync, relaying only the session cookie under the QA-only name.
function readSessionUpdate(response, headers) {
  const cookies = response.headers.getSetCookie?.() ?? response.headers.getAll("Set-Cookie");
  const matches = cookies.filter(value => value.startsWith(upstreamSessionName + "="));
  if (!matches.length) return null;
  const [cookie] = matches;
  if (matches.length !== 1 || !/;\s*HttpOnly(?:;|$)/i.test(cookie) || !/;\s*Secure(?:;|$)/i.test(cookie)
      || !/;\s*Path=\/(?:;|$)/i.test(cookie) || /;\s*Domain=/i.test(cookie)) throw new Error("Invalid bound session");
  headers.set("Set-Cookie", qaSessionName + cookie.slice(upstreamSessionName.length));
  return cookie.split(";", 1)[0];
}

function upstreamFailure(response, headers) {
  return fail([401, 403].includes(response.status) ? response.status : 503, headers);
}

async function readPrivate(request, env, path) {
  let cookie = memberCookie(request);
  if (!cookie) return fail(401);
  const headers = new Headers({ "Cache-Control": "no-store" });
  const result = await backendRead(env, "/api/member/app/membership", cookie);
  cookie = readSessionUpdate(result, headers) ?? cookie;
  if (!result.ok) return upstreamFailure(result, headers);
  const member = await result.json();
  const world = serializeMemberWorlds(member.worlds).sigil;
  const premium90 = member.careBack?.premium90;
  const careBack = ["review", "applied"].includes(premium90) ? { careBack: { premium90 } } : {};
  if (member.displayOnly !== true && member.access !== "restricted" && world.state === "none") {
    return Response.json(path === membership ? { ...world, ...careBack } : { available: false }, { headers });
  }
  if (member.displayOnly === true || !world.tier || !["active", "grace", "expired"].includes(world.state)
      || (member.access === "restricted" && member.status !== "expired")) return fail(403, headers);
  if (path === membership) return Response.json({ ...world, ...careBack, ...(member.simulated === true ? { simulated: true } : {}) }, { headers });
  const quote = await backendRead(env, "/member/api/liff/renewal/offer", cookie);
  readSessionUpdate(quote, headers);
  if (!quote.ok) return upstreamFailure(quote, headers);
  const data = await quote.json();
  if (data.ok !== true || data.schema !== "mmd_liff_renewal_offer_v1") return fail(503, headers);
  if (data.status !== "ready" || data.payment_available !== true) {
    return Response.json({ available: false }, { headers });
  }
  if (!["standard", "premium"].includes(data.package_code) || data.package_code !== world.tier.toLowerCase()
      || !Number.isSafeInteger(data.amount_thb) || data.amount_thb <= 0
      || !Number.isFinite(Date.parse(data.new_expires_at))) return fail(503, headers);
  return Response.json({ available: true, package: world.tier, amount: data.amount_thb,
    expiresAt: data.new_expires_at }, { headers });
}

function qaStage(status, stage) {
  return Response.json({ok:false,error:{code:"SIGIL_MEMBER_ENTRY_UNAVAILABLE",stage}}, {status,headers:{"Cache-Control":"no-store"}});
}

async function startSession(request, env, verify, readSmallBody) {
  let token;
  try { token = JSON.parse(await readSmallBody(request, 8192))?.id_token; }
  catch { return fail(400); }
  if (typeof token !== "string" || !token) return fail(400);
  const verified = await verify(token, CHANNEL);
  const subject = typeof verified === "string" ? verified : verified?.subject;
  if (!subject) return qaStage(403, ({ token_audience_mismatch: "QA_LINE_CHANNEL", token_expired: "QA_LINE_EXPIRED", token_invalid: "QA_LINE_INVALID", token_issuer_invalid: "QA_LINE_ISSUER", token_claims_invalid: "QA_LINE_CLAIMS" }[verified?.reason] ?? "QA_LINE_TOKEN"));
  if (subject !== env.QA_SIGIL_APPROVED_MEMBER_SUBJECT) {
    if (!env.QA_REAL_MEMBER_LINK_CAPTURE || !env.QA_HOME_MEMBERSHIP_SECRET) return qaStage(403, "QA_LINE_ACCOUNT");
    try {
      const match = await env.QA_MEMBER_PAGES.fetch(new Request(
        "https://member-pages-line-qa.internal/home/real-member-match", {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(6000),
          headers: {
            "Content-Type": "application/json",
            "x-mmd-qa-home-membership-secret": env.QA_HOME_MEMBERSHIP_SECRET,
          },
          body: JSON.stringify({ lineSubject: subject }),
        }));
      if (match.status === 403 || match.status === 409) return qaStage(403, "QA_MATCH_DENIED");
      if (match.status !== 200 || (await match.json()).confirmed !== true) return qaStage(503, "QA_MATCH_UNAVAILABLE");
    } catch {
      return qaStage(503, "QA_MATCH_UNAVAILABLE");
    }
    try {
      const capture = await captureVerifiedQaSubject({
        QA_STORAGE: env.QA_STORAGE,
        QA_REAL_MEMBER_LINK_CAPTURE: env.QA_REAL_MEMBER_LINK_CAPTURE,
        QA_LINE_SUBJECT: subject,
      }, subject);
      return qaStage(403, {inactive:"QA_CAPTURE_INACTIVE", stored:"QA_CAPTURE_STORED", exists:"QA_CAPTURE_EXISTS"}[capture]);
    } catch {
      return qaStage(503, "QA_CAPTURE_WRITE");
    }
  }
  try { await captureVerifiedQaSubject({ QA_STORAGE: env.QA_STORAGE, QA_REAL_MEMBER_LINK_CAPTURE: env.QA_REAL_MEMBER_LINK_CAPTURE, QA_LINE_SUBJECT: env.QA_SIGIL_APPROVED_MEMBER_SUBJECT }, subject); } catch { /* optional QA provisioning */ }

  const response = await env.QA_MEMBER_PAGES.fetch(new Request(QA_MEMBER_ORIGIN + "/member/api/liff/start", {
    method: "POST", redirect: "manual",
    headers: {Origin: QA_MEMBER_ORIGIN, "Content-Type": "application/json", Accept: "application/json"},
    body: JSON.stringify({id_token: token, liff_intent: "status"}),
  }));
  if (!response.ok) {
    let stage;
    try { stage = (await response.json())?.stage; } catch {}
    const allowed = /^QA_(MEMBER_(CONFIG|VERIFY)|READER_(BINDING|CALL(?:_TIMEOUT|_FETCH|_JSON)?|PROFILE|HTTP_[1-5][0-9]{2})|SESSION_WRITE)$/.test(stage || "");
    return qaStage(response.status === 401 || response.status === 403 ? 403 : 503, allowed ? stage : "QA_MEMBER_START");
  }
  const result = await response.json();
  if (result?.ok !== true || result.data?.identity_state !== "existing_member" ||
      result.data?.member_resolved !== true) return qaStage(403, "QA_MEMBER_START");
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!readSessionUpdate(response, headers)) return qaStage(503, "QA_MEMBER_COOKIE");
  return new Response(null, { status: 204, headers });
}

export async function handleSigilMemberEntry(request, env, {verify, readSmallBody}) {
  const url = new URL(request.url);
  if (url.origin !== QA_MEMBER_ORIGIN) return null;
  const {pathname} = url;
  const isEntry = entryRequested(url);
  const isRead = pathname === membership || pathname === renewal;
  if (!isEntry && pathname !== exchange && pathname !== script && !isRead && !assets.has(pathname)) return null;
  if (env.QA_ENABLED !== "true" || env.MY_MMD_QA_MEMBER_SESSION !== "true" || env.QA_LIFF_ID !== LIFF_ID ||
      env.QA_LINE_CHANNEL_ID !== CHANNEL || !env.QA_MEMBER_PAGES?.fetch || !env.QA_LIFF_PAYMENT_UI?.fetch) return fail(503);

  if (isEntry === "resume") {
    if (request.method !== "GET") return fail(405);
    return Response.redirect(QA_MEMBER_ORIGIN + "/qa/kenji-cta/resume/member/payments", 303);
  }

  if (pathname === exchange) {
    if (request.method !== "POST") return fail(405);
    if (request.headers.get("Origin") !== QA_MEMBER_ORIGIN) return fail(403);
    let response;
    try { response = await startSession(request, env, verify, readSmallBody); }
    catch { response = fail(503); }
    if (!response.ok) {
      response.headers.set("Set-Cookie", qaSessionName + "=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0");
    }
    return response;
  }

  if (request.method !== "GET") return fail(405);
  if (isEntry || pathname === script) {
    const headers = {
      "Content-Type": isEntry ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'self' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'",
    };
    return new Response(isEntry
      ? `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MY MMD · SĪGIL</title><p role="status">กำลังยืนยันสมาชิกผ่าน LINE…</p><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script defer src="${script}${isEntry === "renew" ? "?renew=1" : ""}"></script></html>`
      : url.searchParams.get("renew") === "1"
        ? makeClient("/member/liff?intent=renew&view=package&world=private", skin + "?renew=1")
        : makeClient(), {headers});
  }

  if (isRead) return readPrivate(request, env, pathname);
  if (pathname === skin && !memberCookie(request)) return fail(401);
  if (pathname === "/liff-payment/member.js") return new Response("\"use strict\";\n\nconst status = document.querySelector(\"#status\");\nconst membership = document.querySelector(\"#membership\");\nconst paymentCenter = document.querySelector(\"#payment-center\");\nconst offer = document.querySelector(\"#offer\");\nconst retry = document.querySelector(\"#retry\");\nconst signIn = document.querySelector(\"#sign-in\");\nconst preview = document.querySelector(\"#payment-preview\");\nconst method = document.querySelector(\"#method\");\nconst slip = document.querySelector(\"#slip\");\nconst track = document.querySelector(\"#track\");\nconst previewStatus = document.querySelector(\"#preview-status\");\nconst states = { active: \"ใช้งานอยู่\", grace: \"อยู่ในระยะผ่อนผัน\", expired: \"หมดอายุ\", restricted: \"จำกัดการเข้าถึง\" };\n\nasync function get(path) {\n  const response = await fetch(path, {\n    credentials: \"same-origin\", cache: \"no-store\", redirect: \"error\",\n    headers: { Accept: \"application/json\" },\n  });\n  if (!response.ok) throw Object.assign(new Error(\"Member read failed\"), { status: response.status });\n  const result = await response.json();\n  if (!result || typeof result !== \"object\" || result.ok === false) throw new Error(\"Invalid member response\");\n  return result;\n}\n\nfunction row(target, label, value) {\n  if (!value) return;\n  const item = document.createElement(\"div\");\n  item.className = \"receipt-line\";\n  const key = document.createElement(\"span\");\n  const text = document.createElement(\"strong\");\n  key.textContent = label;\n  text.textContent = value;\n  item.append(key, text);\n  target.append(item);\n}\n\nfunction formatDate(value) {\n  if (typeof value !== \"string\") return null;\n  const date = new Date(value);\n  return Number.isFinite(date.getTime())\n    ? new Intl.DateTimeFormat(\"th-TH\", { dateStyle: \"medium\", timeZone: \"Asia/Bangkok\" }).format(date)\n    : null;\n}\n\nasync function load() {\n  status.textContent = \"กำลังตรวจสอบบัญชีสมาชิกครับ\";\n  retry.hidden = signIn.hidden = membership.hidden = offer.hidden = true;\n  paymentCenter.hidden = true;\n  preview.hidden = true;\n  preview.open = false;\n  method.value = \"\";\n  slip.disabled = track.disabled = true;\n  previewStatus.textContent = \"\";\n  membership.replaceChildren();\n  offer.replaceChildren();\n  try {\n    const data = await get(\"/qa/sigil-member/membership\");\n    if (data.careBack?.premium90) {\n      row(membership, \"CARE BACK Premium +90 วัน\", data.careBack.premium90 === \"applied\" ? \"ได้รับแล้ว\" : \"รอตรวจ\");\n      membership.hidden = false;\n    }\n    if (data.state === \"none\") {\n      status.textContent = \"ยังไม่มีแพ็กเกจ SĪGIL\";\n      return;\n    }\n    if (data.simulated === true) row(membership, \"ข้อมูล QA\", \"แพ็กเกจทดสอบ\");\n    row(membership, \"ประเภทสมาชิก\", data.tier);\n    row(membership, \"สถานะ\", states[data.state]);\n    row(membership, \"ใช้ได้ถึง\", formatDate(data.expiresAt) ?? \"ยังไม่มีวันที่ยืนยัน\");\n    membership.hidden = paymentCenter.hidden = false;\n    status.textContent = \"ยืนยันเซสชันสมาชิกแล้วครับ\";\n    const renewal = await get(\"/qa/sigil-member/renewal-offer\");\n    if (renewal.available) {\n      row(offer, \"ข้อเสนอต่ออายุ\", renewal.package);\n      row(offer, \"ยอดจากระบบ\", new Intl.NumberFormat(\"th-TH\", { style: \"currency\", currency: \"THB\" }).format(renewal.amount));\n      row(offer, \"ใช้ได้ถึงหลังต่ออายุ\", formatDate(renewal.expiresAt));\n      offer.hidden = preview.hidden = false; if (offer.dataset?.renewalEntry === \"1\") preview.open = true;\n    } else {\n      status.textContent = \"ยืนยันสมาชิกแล้วครับ หากต้องการต่ออายุ ให้เปอร์ช่วยตรวจรายการใน LINE\";\n    }\n  } catch (error) {\n    if (error.status === 401) {\n      paymentCenter.hidden = membership.hidden = offer.hidden = true;\n      status.textContent = \"กรุณายืนยันบัญชีผ่าน LINE อีกครั้งครับ\";\n      signIn.hidden = false;\n    } else if (error.status === 403) {\n      paymentCenter.hidden = membership.hidden = offer.hidden = true;\n      status.textContent = \"ระบบยังไม่ยืนยันสิทธิ์ SĪGIL สำหรับบัญชีนี้ครับ\";\n    } else {\n      status.textContent = membership.hidden\n        ? \"ยังตรวจสอบสถานะสมาชิกไม่ได้ครับ\"\n        : \"ยืนยันสมาชิกแล้วครับ แต่ยังอ่านข้อเสนอต่ออายุไม่ได้\";\n      retry.hidden = false;\n    }\n  }\n}\n\nif (location.origin === \"https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev\") {\n  method.addEventListener(\"change\", () => {\n    slip.disabled = !method.value;\n    track.disabled = true;\n    previewStatus.textContent = \"\";\n  });\n  slip.addEventListener(\"click\", () => {\n    slip.disabled = true;\n    track.disabled = false;\n    previewStatus.textContent = \"รับสลิปตัวอย่างแล้ว\";\n  });\n  track.addEventListener(\"click\", () => { previewStatus.textContent = \"สถานะตัวอย่าง · รอตรวจสลิป\"; });\n  retry.addEventListener(\"click\", load);\n  load();\n}\n", {headers:{"Cache-Control":"no-store","Content-Type":"text/javascript; charset=utf-8"}});
  const asset = await env.QA_LIFF_PAYMENT_UI.fetch(new Request(url.origin + pathname, { redirect: "manual" }));
  if (!asset.ok) return fail(asset.status === 404 ? 404 : 503);
  const headers = new Headers({
    "Content-Type": asset.headers.get("Content-Type") || "application/octet-stream",
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  if (pathname === skin && url.searchParams.get("renew") === "1") {
    const html = (await asset.text())
      .replace("<title>MY SĪGIL · สถานะสมาชิก</title>", "<title>SĪGIL · ต่ออายุสมาชิก</title>")
      .replace("<h1>สถานะสมาชิก</h1>", "<h1>ต่ออายุสมาชิก</h1>")
      .replace("intent=status&amp;world=private", "intent=renew&amp;view=package&amp;world=private")
      .replace('<div id="offer"', '<div id="offer" data-renewal-entry="1"');
    return new Response(html, { headers });
  }
  return new Response(asset.body, { headers });
}
