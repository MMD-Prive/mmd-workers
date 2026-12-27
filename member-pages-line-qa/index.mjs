import { verifiedReceiptReaders } from "./verified-receipt-readers.mjs";
import { readCareBackCoupons } from "../member-pages-worker/src/vfinal-care-back.js";
import evidenceCore from "../my-status-care-back-evidence-worker/index.mjs";
import { readBoundedJsonObject } from "../member-pages-worker/src/bounded-json.js";
import { verifyLineIdToken } from "../member-pages-worker/src/line-id-token-verification.js";
import { handleLiffRenewalCard } from "../member-pages-worker/src/liff-renewal-card.js";
import { RENEWAL_VERIFIED_SESSION } from "../member-pages-worker/src/renewal-session-context.js";
import { serializeMemberWorlds } from "../shared/member-worlds.mjs";
import { SESSION_SECONDS } from "./session.mjs";
import { realMemberMatch, realMemberMatchURL } from "./real-member-match.mjs";
export { QaMemberSession } from "./session.mjs";

const origin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const channel = "2012247942";
const start = "/member/api/liff/start";
const membership = "/api/member/app/membership";
const renewal = "/member/api/liff/renewal/offer";
const cookieName = "__Host-mmd_liff_session";
const storageURL = "https://qa-session.invalid/";
const subject = /^U[a-f0-9]{32}$/;
const qaRecord = /^MMD-STAGING-[A-Z0-9_-]+$/;
const resolverHeader = "x-mmd-member-resolver-secret";
const homeMembershipHeader = "x-mmd-qa-home-membership-secret";

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

function fail(status) {
  return json({ ok: false }, status);
}

// An explicitly provisioned QA-only association. No lookup by name, Home
// audience or browser claims, and no reuse of a Personal Main approval.
function approvedLinks(secret) {
  try {
    const links = JSON.parse(secret);
    if (!Array.isArray(links) || !links.length || links.some(link =>
      typeof link?.lineSubject !== "string" || !subject.test(link.lineSubject) ||
      typeof link.recordSubject !== "string" || !subject.test(link.recordSubject) ||
      typeof link.memberId !== "string" || !qaRecord.test(link.memberId))) return null;
    for (const key of ["lineSubject", "recordSubject", "memberId"]) {
      if (new Set(links.map(link => link[key])).size !== links.length) return null;
    }
    return links;
  } catch {
    return null;
  }
}

async function realPayProfile(env, lineSubject) {
  const secret = env.QA_REAL_MEMBER_READER_SECRET;
  if (!subject.test(lineSubject) || !env.QA_REAL_MEMBER_READER?.fetch ||
      typeof secret !== "string" || secret.length < 32 || secret === env.QA_AUTH_RESOLVER_SECRET) return {error:503};
  // "manual", not "error": a redirect from the reader is refused (it is not ok)
  // without following it, and a plain 200 is read normally.
  let response;
  try {
    response = await env.QA_REAL_MEMBER_READER.fetch(new Request("https://auth.internal/__internal/qa-sigil-profile", {
      method:"POST", redirect:"manual", signal:AbortSignal.timeout(22000),
      headers:{"Content-Type":"application/json","x-mmd-qa-reader-secret":secret},
      body:JSON.stringify({lineSubject}),
    }));
  } catch {
    return {error:503};
  }
  if (!response.ok) return {error:[403,409].includes(response.status) ? 403 : 503};
  const data = await response.json().catch(() => null);
  if (!data) return {error:503};
  const {sigil:world} = serializeMemberWorlds({schema:"member_worlds_v1",sigil:data.world});
  // "none" is a confirmed answer (this member has no SĪGIL package), not a failure.
  if (!["none","active","grace","expired"].includes(world.state) || typeof data.memberId !== "string" ||
      !data.memberId.trim() || qaRecord.test(data.memberId)) return {error:503};
  return {world,memberId:data.memberId,simulated:data.simulated === true || data.synthetic === true};
}

async function memberProfile(env, link) {
  const response = await env.QA_AUTH.fetch(new Request("https://qa-auth.invalid/__internal/member-profile/read", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", [resolverHeader]: env.QA_AUTH_RESOLVER_SECRET },
    body: JSON.stringify({ purpose: "liff_member_profile_read", line_user_id: link.recordSubject }),
  }));
  if (response.status === 404 || response.status === 409) return { error: 403 };
  if (!response.ok) return { error: 503 };
  const { ok, data } = await response.json();
  if (ok !== true || typeof data?.member_exists !== "boolean") return { error: 503 };
  if (!data.member_exists || data.member_id !== link.memberId || data.profile?.member_id !== link.memberId) return { error: 403 };
  const profile = data.profile;
  const worlds = serializeMemberWorlds(profile.customer_360?.membership_worlds);
  const world = worlds.sigil;
  if (world.state === "checking") return { error: 503 };
  if (!["active", "grace", "expired"].includes(world.state) || !world.tier ||
      !["active", "grace", "expired"].includes(profile.membership_status)) return { error: 403 };
  return { world };
}

async function createSession(request, env, links) {
  const body = await readBoundedJsonObject(request, 8192);
  if (!body.ok) return fail(body.status);
  if (Object.keys(body.value).some(k => !["id_token", "liff_intent"].includes(k)) ||
      body.value.liff_intent !== "status" || typeof body.value.id_token !== "string" || !body.value.id_token.trim()) return fail(400);
  // Pass only this audience. The shared verifier uses LINE's fixed HTTPS
  // endpoint; production, backup audiences and synthetic verifiers are excluded.
  const verified = await verifyLineIdToken(body.value.id_token, { LINE_LOGIN_CHANNEL_ID: channel });
  if (!verified.ok) return fail(verified.status);
  const real = env.QA_PAY_REAL_PROFILE === "true" ? await realPayProfile(env, verified.sub) : null;
  if (real?.error) return fail(real.error);
  const link = real ? {lineSubject:verified.sub, memberId:real.memberId, real:true} :
    links.find(item => item.lineSubject === verified.sub);
  if (!link) return fail(403);
  const member = real || await memberProfile(env, link);
  if (member.error) return fail(member.error);

  const id = env.QA_MEMBER_SESSIONS.newUniqueId();
  const saved = await env.QA_MEMBER_SESSIONS.get(id).fetch(storageURL, { method: "POST",
    body: JSON.stringify(link) });
  if (saved.status !== 204) return fail(503);
  return json({ ok: true, data: { identity_state: "existing_member", member_resolved: true } }, 200, {
    "Set-Cookie": cookieName + "=" + id.toString() + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + SESSION_SECONDS,
  });
}

async function readSession(request, env, links) {
  const cookies = (request.headers.get("Cookie") || "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(cookieName + "="));
  const value = cookies.length === 1 ? cookies[0].slice(cookieName.length + 1) : "";
  if (!/^[a-f0-9]{64}$/.test(value)) return { error: 401 };
  let id;
  try { id = env.QA_MEMBER_SESSIONS.idFromString(value); } catch { return { error: 401 }; }
  const stored = await env.QA_MEMBER_SESSIONS.get(id).fetch(storageURL);
  if (!stored.ok) return { error: stored.status === 401 ? 401 : 503 };
  const session = await stored.json();
  if (env.QA_PAY_REAL_PROFILE === "true") return session.real === true ? {link:session} : {error:401};
  const link = links.find(item => item.lineSubject === session.lineSubject &&
    item.recordSubject === session.recordSubject && item.memberId === session.memberId);
  return link ? { link } : { error: 403 };
}

function renewalOffer(world, link, env = {}) {
  // The offer now needs the member's verified 365-day spend, read from the batch preload.
  return handleLiffRenewalCard(new Request(origin + renewal), {
    LIFF_RENEWAL_CARD_ENABLED: "true",
    LIFF_IDENTITY_KV: env.LIFF_IDENTITY_KV, AIRTABLE_API_KEY: env.AIRTABLE_API_KEY, AIRTABLE_BASE_ID: env.AIRTABLE_BASE_ID,
    [RENEWAL_VERIFIED_SESSION]: { memberExists: true, memberId: link.memberId, lineUserId: link.lineSubject,
      memberProfile: { tier: world.tier, membership_status: world.state, membership_expires_at: world.expiresAt } },
  });
}

// Home accepts only the dedicated Gateway credential. Auth staging and the
// real member reader each use their own upstream credentials.
async function homeMembership(request, env) {
  if (request.method !== "POST") return fail(405);
  if (env.LINE_LOGIN_CHANNEL_ID !== channel) return fail(503);
  const secret = env.QA_HOME_MEMBERSHIP_SECRET;
  if (typeof secret !== "string" || secret.length < 32 ||
      request.headers.get(homeMembershipHeader) !== secret) return fail(403);
  if (env.QA_PAY_REAL_PROFILE === "true") return await realHomeMembership(request, env);
  if (!env.QA_AUTH?.fetch || typeof env.QA_AUTH_RESOLVER_SECRET !== "string" ||
      env.QA_AUTH_RESOLVER_SECRET.length < 32) return fail(503);
  const links = approvedLinks(env.QA_APPROVED_MEMBER_LINKS);
  if (!links) return fail(503);
  const body = await readBoundedJsonObject(request, 256);
  if (!body.ok || Object.keys(body.value).length !== 1 || !subject.test(body.value.lineSubject || "")) return fail(400);
  const link = links.find(row => row.lineSubject === body.value.lineSubject);
  if (!link) return fail(403);
  const member = await memberProfile(env, link);
  if (member.error) return fail(member.error);
  const quote = await renewalOffer(member.world, link, env);
  if (!quote.ok) return fail(503);
  const data = await quote.json();
  const offer = data.status === "ready" && data.payment_available === true;
  if (offer && (!["standard", "premium"].includes(data.package_code) ||
      data.package_code !== member.world.tier.toLowerCase() || !Number.isSafeInteger(data.amount_thb) ||
      data.amount_thb <= 0 || !Number.isFinite(Date.parse(data.new_expires_at)))) return fail(503);
  return json({member: member.world, offer: offer ? {amount: data.amount_thb, expiresAt: data.new_expires_at} : null});
}

// With the real profile reader on, SĪGIL Pay reads the member from it; Home
// reads the same source so both pages agree. No approved-link list is needed
// here: the reader itself answers 403/409 for a LINE account it does not match.
async function realHomeMembership(request, env) {
  const body = await readBoundedJsonObject(request, 256);
  if (!body.ok || Object.keys(body.value).length !== 1 || !subject.test(body.value.lineSubject || "")) return fail(400);
  const member = await realPayProfile(env, body.value.lineSubject);
  if (member.error) return fail(member.error);
  if (member.world.state === "none") return json({member: member.world, offer: null});
  const link = {lineSubject: body.value.lineSubject, memberId: member.memberId};
  const quote = await renewalOffer(member.world, link, env);
  if (!quote.ok) return fail(503);
  const data = await quote.json();
  const offer = data.status === "ready" && data.payment_available === true;
  if (offer && (!["standard", "premium"].includes(data.package_code) ||
      data.package_code !== member.world.tier.toLowerCase() || !Number.isSafeInteger(data.amount_thb) ||
      data.amount_thb <= 0 || !Number.isFinite(Date.parse(data.new_expires_at)))) return fail(503);
  return json({member: member.world, ...(member.simulated ? {simulated:true} : {}), offer: offer ? {amount: data.amount_thb, expiresAt: data.new_expires_at} : null});
}

// Private service call from the isolated gateway only. Existing QA fixtures
// and the wallet switcher are intentionally not part of the verified path.
async function verifiedCareBack(request, env) {
  if (request.method !== "POST") return fail(405);
  const secret = env.QA_HOME_MEMBERSHIP_SECRET;
  if (typeof secret !== "string" || secret.length < 32 ||
      request.headers.get(homeMembershipHeader) !== secret) return fail(403);
  if (env.QA_PAY_REAL_PROFILE !== "true") return fail(503);
  const body = await readBoundedJsonObject(request,256);
  if (!body.ok || !body.value || typeof body.value.lineSubject !== "string" ||
      !subject.test(body.value.lineSubject) ||
      Object.keys(body.value).some(key=>!["lineSubject","status"].includes(key))) return fail(400);
  const {lineSubject, status} = body.value;
  if (status !== undefined && (typeof status !== "string" || !/^cb90-[a-f0-9]{64}$/.test(status))) return fail(400);
  const profile = await realPayProfile(env,lineSubject);
  if (profile.error) return fail(profile.error);
  const {memberId,world} = profile;
  if (profile.simulated || !/^[A-Za-z0-9_-]{1,128}$/.test(memberId) ||
      /^(?:CB_QA_|QA[-_]|MMD-STAGING-)/i.test(memberId) || !world.expiresAt ||
      !["Standard","Premium"].includes(world.tier)) return fail(403);

  // Separate read-only sources. Never use MY_STATUS_CARE_BACK_EVIDENCE
  // on this host because its legacy service resolves synthetic scenarios.
  const sources = {};
  // Only this server-side mode uses the V274 receipt projection. No partial
  // mixing with the pre-normalized service bindings or the checkout database.
  let readers = env;
  if (env.QA_VERIFIED_RECEIPT_MODE !== undefined) {
    if (env.QA_VERIFIED_RECEIPT_MODE !== "issued-only" || world.tier !== "Premium" ||
        !env.QA_VERIFIED_MEMBER_HISTORY?.readApprovedHistory ||
        !env.QA_VERIFIED_CAMPAIGN_GRANTS?.prepare ||
        !env.QA_VERIFIED_PREMIUM_EVIDENCE?.readPaymentSnapshot) return fail(503);
    readers = verifiedReceiptReaders(memberId, {
      profileState: world.state,
      readApprovedHistory: id => env.QA_VERIFIED_MEMBER_HISTORY.readApprovedHistory(id),
      ledger: env.QA_VERIFIED_CAMPAIGN_GRANTS,
      readPaymentSnapshot: id => env.QA_VERIFIED_PREMIUM_EVIDENCE.readPaymentSnapshot(id),
    });
  }
  const bindings = {
    MEMBER_HISTORY: readers.QA_VERIFIED_MEMBER_HISTORY,
    CAMPAIGN_GRANTS: readers.QA_VERIFIED_CAMPAIGN_GRANTS,
    VERIFIED_PREMIUM_EVIDENCE: readers.QA_VERIFIED_PREMIUM_EVIDENCE,
  };
  for (const [key,source] of Object.entries(bindings)) {
    if (!source?.fetch) return fail(503);
    sources[key] = {async fetch(req) {
      const res = await source.fetch(req);
      if (res.status !== 200) return fail(503);
      const record = await res.json();
      if (key === "MEMBER_HISTORY" && (record?.expiry !== world.expiresAt ||
          record?.memberState !== world.tier.toLowerCase())) return fail(503);
      return Response.json(record);
    }};
  }
  const identity = await crypto.subtle.digest("SHA-256",new TextEncoder().encode("qa-receipt:"+lineSubject));
  const identityHash = Array.from(new Uint8Array(identity),b=>b.toString(16).padStart(2,"0")).join("");
  const input = new Request(origin+"/api/member/app/coupons"+(status ? "?status="+status : ""));
  const response = await readCareBackCoupons(input,
    {MY_STATUS_CARE_BACK_EVIDENCE:{fetch:req=>evidenceCore.fetch(req,sources)}},
    async()=>({memberId,lineUserId:lineSubject,identityHash}), async()=>[]);
  if (response.status !== 200) return fail(503);
  response.headers.set("x-mmd-qa-source","verified-care-back");
  return response;
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.href === "https://member-pages-line-qa.internal/home/verified-care-back")
        return await verifiedCareBack(request,env);
      if (url.href === realMemberMatchURL) return await realMemberMatch(request, env);
      if (url.href === "https://member-pages-line-qa.internal/home/membership") return await homeMembership(request, env);
      if (url.origin !== origin || ![start, membership, renewal].includes(url.pathname)) return fail(404);
      if (url.search) return fail(400);
      const isStart = url.pathname === start;
      if (request.method !== (isStart ? "POST" : "GET")) return fail(405);
      const caller = request.headers.get("Origin");
      if ((isStart || caller !== null) && caller !== origin) return fail(403);
      if (env.LINE_LOGIN_CHANNEL_ID !== channel || !env.QA_MEMBER_SESSIONS) return fail(503);
      const realProfileEnabled = env.QA_PAY_REAL_PROFILE === "true";
      const links = realProfileEnabled ? null : approvedLinks(env.QA_APPROVED_MEMBER_LINKS);
      if (!realProfileEnabled && (!links || !env.QA_AUTH?.fetch ||
          typeof env.QA_AUTH_RESOLVER_SECRET !== "string" || env.QA_AUTH_RESOLVER_SECRET.length < 32)) return fail(503);
      if (isStart) return await createSession(request, env, links);
      const session = await readSession(request, env, links);
      if (session.error) return fail(session.error);
      const member = realProfileEnabled
        ? await realPayProfile(env, session.link.lineSubject) : await memberProfile(env, session.link);
      if (session.link.real && !member.error && member.memberId !== session.link.memberId) return fail(403);
      if (member.error) return fail(member.error);
      const { world } = member;
      if (url.pathname === membership) {
        return json({ worlds: { schema: "member_worlds_v1", sigil: world }, status: world.state, displayOnly: false, ...(member.simulated ? {simulated:true} : {}) });
      }
      // No SĪGIL package: there is nothing to renew.
      if (world.state === "none") {
        return json({ ok: true, schema: "mmd_liff_renewal_offer_v1", status: "unavailable", payment_available: false });
      }
      // Use the existing GET-only quote calculation with the private package
      // from this read, even if a newer public package exists on the account.
      return await renewalOffer(world, session.link, env);
    } catch {
      return fail(503);
    }
  },
};
