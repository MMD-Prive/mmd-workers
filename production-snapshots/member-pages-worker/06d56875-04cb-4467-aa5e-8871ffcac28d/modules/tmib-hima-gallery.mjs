// Only the TMIB gallery uses this handler. Keep it outside ACT-001's free media tree.
export const galleryPath = "/member/api/liff/tmib/galleries/hima-after-05";
export const galleryKey = "tmib/members/hima-after-05-v2.html";
const webOrigin = "https://www.mmdbkk.com";
const accountOrigin = "https://mmdbkk.com";
const members = new Set(["public_member", "elite", "red_card", "private_standard",
  "private_premium", "vip", "svip", "black_card"]);

function memberStatus(session, resolved) {
  if (!resolved) return 503;
  if (!resolved.memberId || resolved.memberId !== session.memberId) return 403;
  const s = resolved.entitlementSnapshot;
  if (!s || s.schema_version !== "my_mmd_entitlement_resolver_v1" ||
      s.source_status !== "verified" || s.fail_closed !== true ||
      !Array.isArray(s.capability_state?.active) || !Array.isArray(s.entitlements)) return 503;
  if (s.member_blocked !== false || s.fast_trust?.active === true) return 403;
  // The resolver includes expiring_soon in active. Guest Pass and grace alone are not memberships.
  const valid = s.capability_state.active.some(cap => members.has(cap) &&
    (cap === "red_card" ? s.access?.red_card_request_lane : s.access?.public_service_access) === true &&
    s.entitlements.some(row => row?.capability === cap &&
      ![row.member_status, row.access_status].some(state =>
        ["blocked","suspended","revoked","expired","pending","pending_review","under_review","restricted","inactive"].includes(state)) &&
      (row.lifecycle === "active" || row.lifecycle === "expiring_soon")));
  return valid ? 200 : 403;
}

export async function handleHimaGallery(request, env, readSession, readProfile) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "private, no-store, max-age=0",
    "Vary": "Origin, Cookie",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, noarchive, noimageindex",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-site"
  });
  const empty = status => new Response(null, { status, headers });
  if (url.origin !== accountOrigin || url.pathname !== galleryPath || url.search) return empty(404);
  if (origin && origin !== webOrigin && origin !== accountOrigin) return empty(403);
  if (origin === webOrigin) {
    headers.set("Access-Control-Allow-Origin", webOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Expose-Headers", "X-TMIB-Gallery");
  }
  if (request.method !== "GET") {
    headers.set("Allow", "GET");
    return empty(405);
  }
  try {
    const session = await readSession(request, env);
    if (!session?.lineUserId || session.readGraceOnly === true) return empty(401);
    if (session.memberExists !== true || !session.memberId) return empty(403);
    const status = memberStatus(session, await readProfile(env, session.lineUserId));
    if (status !== 200) return empty(status);
    const file = await env.PRIVATE_MODEL_MEDIA.get(galleryKey);
    if (!file?.body || !file.size) return empty(503);
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("X-TMIB-Gallery", "hima-after-05-v2");
    return new Response(file.body, { headers });
  } catch {
    return empty(503);
  }
}
