import heroScript from "./hero.js.txt";
import heroStyle from "./hero.css.txt";

const qaAssets = {
  "/sigil-booking-step-hero.js": [heroScript, "text/javascript; charset=utf-8"],
  "/sigil-booking-step-hero.css": [heroStyle, "text/css; charset=utf-8"],
};

export default {
  async fetch(request, env) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Design preview only", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const url = new URL(request.url);
    const asset = Object.hasOwn(qaAssets, url.pathname) ? qaAssets[url.pathname] : null;
    const response = asset
      ? new Response(request.method === "HEAD" ? null : asset[0], { headers: { "Content-Type": asset[1] } })
      : await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    headers.set("Cache-Control", "no-cache");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-MMD-Preview", "next-lv-unified-assets-20261117");
    const enhance = request.method === "GET" && url.pathname === "/server-index.html" &&
      url.searchParams.get("server") === "1" && url.searchParams.get("world") === "sigil" &&
      response.ok && headers.get("Content-Type")?.includes("text/html");
    if (enhance) {
      for (const name of ["Content-Length", "ETag", "Last-Modified"]) headers.delete(name);
    }
    const result = new Response(response.body, { status: response.status, headers });
    if (!enhance) return result;
    return new HTMLRewriter().on("head", {
      element(head) {
        head.append('<link rel="stylesheet" href="./sigil-booking-step-hero.css"><script defer src="./sigil-booking-step-hero.js"></script>', { html: true });
      },
    }).transform(result);
  },
};
