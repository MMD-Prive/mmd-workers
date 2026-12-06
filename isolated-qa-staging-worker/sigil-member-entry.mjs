import { serializeMemberWorlds } from "../shared/member-worlds.mjs";

export const QA_MEMBER_ORIGIN = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const LIFF_ID = "2012247942-w3oDpgpB";
const CHANNEL = "2012247942";
const entry = "/member/liff?intent=status&world=private";
const skin = "/liff-payment/index.html";
const exchange = "/qa/sigil-member/session";
const script = "/qa/sigil-member/liff.js";
const assets = new Set([skin, "/liff-payment/member.css", "/liff-payment/member.js",
  "/liff-payment/mmd-2027-official-gold.webp", "/liff-payment/sigil-hero.webp"]);
const membership = "/qa/sigil-member/membership";
const renewal = "/qa/sigil-member/renewal-offer";
const qaSessionName = "__Host-sigil_qa_liff";
const upstreamSessionName = "__Host-mmd_liff_session";

function entryRequested(url) {
  if (!["/member/liff", "/member/liff/"].includes(url.pathname)) return false;
  const state = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  const nested = new URLSearchParams(state.includes("?") ? state.slice(state.indexOf("?") + 1) : state);
  const intent = url.searchParams.get("intent") ?? nested.get("intent");
  if (intent === "continue_payment") return "resume";
  return intent === "status" &&
    (url.searchParams.get("world") ?? nested.get("world")) === "private";
}

function fail(status, headers = { "Cache-Control": "no-store" }) {
  return Response.json({ok: false, error: {code: "SIGIL_MEMBER_ENTRY_UNAVAILABLE"}}, {
    status, headers,
  });
}

const client = `
const message = document.querySelector("[role=status]");
async function signIn() {
  await liff.init({liffId: ${JSON.stringify(LIFF_ID)}});
  if (!liff.isLoggedIn()) {
    liff.login({redirectUri: location.origin + ${JSON.stringify(entry)}});
    return;
  }
  const token = liff.getIDToken();
  if (!token) throw new Error();
  const response = await fetch(${JSON.stringify(exchange)}, {
    method: "POST", credentials: "same-origin",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({id_token: token}),
  });
  if (!response.ok) throw new Error();
  location.replace(${JSON.stringify(skin)});
}
signIn().catch(() => { message.textContent = "เปิดเซสชันสมาชิกไม่ได้ครับ กรุณากลับไปเปิดลิงก์นี้จาก LINE อีกครั้ง"; });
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
  if (member.displayOnly === true || !world.tier || !["active", "grace", "expired"].includes(world.state)
      || (member.access === "restricted" && member.status !== "expired")) return fail(403, headers);
  if (path === membership) return Response.json(world, { headers });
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

async function startSession(request, env, verify, readSmallBody) {
  let token;
  try { token = JSON.parse(await readSmallBody(request, 8192))?.id_token; }
  catch { return fail(400); }
  if (typeof token !== "string" || !token) return fail(400);
  const verified = await verify(token, CHANNEL);
  const subject = typeof verified === "string" ? verified : verified?.subject;
  if (!subject || subject !== env.QA_LINE_SUBJECT) return fail(403);

  const response = await env.QA_MEMBER_PAGES.fetch(new Request(QA_MEMBER_ORIGIN + "/member/api/liff/start", {
    method: "POST", redirect: "manual",
    headers: {Origin: QA_MEMBER_ORIGIN, "Content-Type": "application/json", Accept: "application/json"},
    body: JSON.stringify({id_token: token, liff_intent: "status"}),
  }));
  if (!response.ok) return fail(response.status === 401 || response.status === 403 ? 403 : 503);
  const result = await response.json();
  if (result?.ok !== true || result.data?.identity_state !== "existing_member" ||
      result.data?.member_resolved !== true) return fail(403);
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!readSessionUpdate(response, headers)) return fail(503);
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
      ? `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MY MMD · SĪGIL</title><p role="status">กำลังยืนยันสมาชิกผ่าน LINE…</p><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script defer src="${script}"></script></html>`
      : client, {headers});
  }

  if (isRead) return readPrivate(request, env, pathname);
  if (pathname === skin && !memberCookie(request)) return fail(401);
  const asset = await env.QA_LIFF_PAYMENT_UI.fetch(new Request(url.origin + pathname, { redirect: "manual" }));
  if (!asset.ok) return fail(asset.status === 404 ? 404 : 503);
  const headers = new Headers({
    "Content-Type": asset.headers.get("Content-Type") || "application/octet-stream",
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  return new Response(asset.body, { headers });
}
