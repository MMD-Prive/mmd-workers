const RELEASE = /^[a-f0-9]{64}$/;
const ASSET_MOUNT = "/my-mmd/_next-assets/";
const ORIGIN = "https://my-mmd-next-lv-origin.internal";
const ROUTES = ["", "membership", "profile", "points", "coupons", "history", "menu", "kenji"];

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

function rewritePresentation(text, prefix, type) {
  let output = text
    .replace(/(["'`(])\/assets\//g, `$1${prefix}assets/`)
    .replace(/(["'`(])\/favicon\.(?:ico|png)\b/g, `$1${prefix}favicon.ico`);
  if (/javascript/i.test(type)) {
    // Vite prepends "/" to dependency-map paths for dynamically loaded CSS.
    output = output.replace(/(["'`])assets\//g, `$1${prefix.slice(1)}assets/`);
  }
  if (/text\/html/i.test(type)) {
    output = output
      .replace(/(href|src)=(["'])\/hype-l15\.webp\2/g, `$1=$2/my-mmd/hype-l15.webp$2`)
      .replace(/href=(["'])(\/[^"']*)\1/g, (tag, quote, path) =>
        ROUTES.includes(path.replace(/^\//, "")) ? `href=${quote}/my-mmd${path}${quote}` : tag);
  }
  return output;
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
    if (versioned && !/^(?:assets\/[A-Za-z0-9_.\/-]+|favicon\.ico|hype-l15\.webp)$/.test(assetPath)) {
      return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    }
    const upstreamPath = versioned ? "/" + assetPath : path.slice("/my-mmd".length) || "/";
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
    const rewrite = /(?:text\/html|text\/css|javascript)/i.test(contentType);
    const outgoing = {
      "content-type": contentType,
      "cache-control": versioned ? "public, max-age=31536000, immutable" : "private, no-store",
      "x-mmd-next-lv-release": release,
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
    };
    const page = upstreamPath === "/" || upstreamPath === "/membership";
    if (page !== /text\/html/i.test(contentType)) return unavailable();
    const body = request.method === "HEAD" ? null : rewrite
      ? rewritePresentation(await upstream.text(), prefix, contentType)
      : upstream.body;
    return new Response(body, { status: upstream.status, headers: outgoing });
  };
}
