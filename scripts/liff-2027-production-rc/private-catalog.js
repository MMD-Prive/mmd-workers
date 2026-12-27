// LIFF 2027 RC: read-only SĪGIL private signup catalog for the LIFF page.
// GET only. Reads the existing LINE session without rotating it
// (authenticateSession), applies the existing private signup rule
// (isPrivateSignupPackage) and returns prices from the existing private catalog
// reader (readKenjiPrivateSignupCatalog). No writes, no new bindings, no
// package selection and no payment.
var LIFF_PRIVATE_CATALOG_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/private-membership/catalog", "/member/api/liff/private-membership/catalog/"]);
function liffPrivateCatalogReply(body, status, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...extra }
  });
}
async function liffPrivateCatalogRoute(request, env = {}) {
  const url2 = new URL(request.url);
  if (!LIFF_PRIVATE_CATALOG_PATHS.has(url2.pathname)) return null;
  if (request.method !== "GET") return liffPrivateCatalogReply({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405, { allow: "GET" });
  if (!env.LIFF_IDENTITY_KV) return liffPrivateCatalogReply({ ok: false, error: { code: "LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED" } }, 503);
  let auth;
  try {
    auth = await authenticateSession(request, env);
  } catch {
    return liffPrivateCatalogReply({ ok: false, error: { code: "LIFF_SESSION_UNAVAILABLE" } }, 503);
  }
  if (!auth?.ok || !auth.session) return liffPrivateCatalogReply({ ok: false, error: { code: "LIFF_SESSION_REQUIRED" } }, 401);
  if (!isPrivateSignupPackage(auth.session, "standard")) return liffPrivateCatalogReply({ ok: false, error: { code: "PRIVATE_CATALOG_NOT_AVAILABLE" } }, 403);
  const catalog = await readKenjiPrivateSignupCatalog(env);
  if (catalog?.status !== "verified" || !Array.isArray(catalog.packages)) return liffPrivateCatalogReply({ ok: false, error: { code: "PRIVATE_CATALOG_UNAVAILABLE" } }, 503);
  return liffPrivateCatalogReply({
    ok: true,
    authority: catalog.authority,
    packages: catalog.packages.map((p) => ({ package_code: p.code, amount_thb: p.price_thb, duration_days: p.base_years * 365 }))
  }, 200);
}
