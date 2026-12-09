const RELEASE = /^[a-f0-9]{64}$/;
const ASSET_MOUNT = "/my-mmd/_next-assets/";
const ORIGIN = "https://my-mmd-next-lv-origin.internal";
// V Final origin: files are already rebased onto ASSET_MOUNT + release at build time,
// so nothing is rewritten here. Pages are "/" and "/membership"; files are any safe path.
const FILE = /^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/;

export function productionNextLvOriginReady(env) {
  return RELEASE.test(env?.MY_MMD_NEXT_LV_RELEASE || "") &&
    typeof env?.MY_MMD_NEXT_LV_ORIGIN?.fetch === "function";
}

function unavailable() {
  return new Response("My MMD ยังเปิดไม่ได้ กรุณาลองอีกครั้ง", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

export function createPinnedNextLvProxy(env) {
  return async function pinnedNextLv(request) {
    if (!productionNextLvOriginReady(env)) return unavailable();
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
    }

    const release = env.MY_MMD_NEXT_LV_RELEASE;
    const prefix = ASSET_MOUNT + release + "/";
    const path = new URL(request.url).pathname;
    const versioned = path.startsWith(ASSET_MOUNT);
    if (versioned && !path.startsWith(prefix)) {
      return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    }
    const assetPath = versioned ? path.slice(prefix.length) : "";
    if (versioned && !FILE.test(assetPath)) {
      return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    }
    const upstreamPath = versioned ? "/" + assetPath : path.slice("/my-mmd".length) || "/";
    const page = !versioned && (upstreamPath === "/" || upstreamPath === "/membership");
    if (!versioned && !page) {
      return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    }
    const upstreamUrl = new URL(ORIGIN);
    upstreamUrl.pathname = upstreamPath;
    const headers = new Headers();
    const accept = request.headers.get("accept");
    if (accept) headers.set("accept", accept);
    let upstream;
    try {
      upstream = await env.MY_MMD_NEXT_LV_ORIGIN.fetch(new Request(upstreamUrl, {
        method: request.method, headers, redirect: "manual",
      }));
    } catch {
      return unavailable();
    }
    if (upstream.headers.get("x-mmd-next-lv-release") !== release ||
        (upstream.status >= 300 && upstream.status < 400)) return unavailable();
    if (!upstream.ok) {
      return new Response(null, {
        status: upstream.status === 404 ? 404 : 503,
        headers: { "cache-control": "no-store" },
      });
    }

    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    if (page !== /text\/html/i.test(contentType)) return unavailable();
    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: {
        "content-type": contentType,
        "cache-control": versioned ? "public, max-age=31536000, immutable" : "private, no-store",
        "x-mmd-next-lv-release": release,
        "x-content-type-options": "nosniff",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  };
}
