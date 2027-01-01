// Only the public frame size crosses the origin boundary. Account state, lists
// and protected Blob URLs stay on the MY MMD origin.
export function profilesPanel(request, signedIn) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-store, max-age=0",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-site",
    "content-security-policy": `default-src 'none'; frame-ancestors https://www.mmdbkk.com; base-uri 'none'; form-action 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob:; connect-src 'self'`,
  };
  if (request.method === "HEAD") return new Response(null, {headers});
  return new Response(`<!doctype html>
<html lang="th"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>โปรไฟล์สำหรับสมาชิก MMD</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
body{margin:0;background:#f7f4ee;color:#242321;font:16px/1.55 system-ui,sans-serif}
main{padding:6px 0 12px;max-width:1120px;margin:auto}
@media(display-mode:standalone){main{padding-inline:12px}}
[hidden]{display:none!important}
p{color:#514b43;margin:0 0 8px}
a,button{display:inline-flex;align-items:center;min-height:44px;color:#542c30;font:inherit;text-underline-offset:4px}
button{border:0;background:transparent;cursor:pointer;padding:0 8px;text-decoration:underline}
#grid{display:grid;grid-auto-flow:column;grid-auto-columns:min(82vw,320px);gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding:12px 0}
@media(min-width:900px){#grid{grid-auto-flow:row;grid-template-columns:repeat(3,minmax(0,1fr));overflow:visible}}
article{scroll-snap-align:start;border:1px solid #ded6c9;border-radius:18px;overflow:hidden;background:#fffdf8;max-width:390px;width:100%;justify-self:center}
img{width:100%;aspect-ratio:4/5;object-fit:contain;display:block;background:#eee9df}
article div{padding:20px}
h3{font-size:25px;margin:0 0 4px;overflow-wrap:anywhere}
</style></head><body>
<main>
  <p id="note" role="status">กำลังตรวจสิทธิ์สมาชิก…</p>
  <a id="login" target="_top" href="/member/liff?world=public" hidden>เข้าสู่ MY MMD ↗</a>
  <button id="retry" type="button" hidden>ตรวจสิทธิ์อีกครั้ง</button>
  <section id="grid" aria-label="โปรไฟล์สำหรับสมาชิก" hidden></section>
</main>
<script nonce="${nonce}">
(function(){
  "use strict";
  const note = document.getElementById("note");
  const grid = document.getElementById("grid");
  const login = document.getElementById("login");
  const retry = document.getElementById("retry");
  const main = document.querySelector("main");
  const prefix = "/member/api/liff/profiles";
  const guest = "เข้าสู่ MY MMD เพื่อดูโปรไฟล์เพิ่มเติมตามสิทธิ์สมาชิกของคุณ";
  const resize = () => {
    if (parent !== window) parent.postMessage({
      type: "mmd-profiles-height", height: Math.ceil(main.getBoundingClientRect().height)
    }, "https://www.mmdbkk.com");
  };
  if (window.ResizeObserver) new ResizeObserver(resize).observe(main);
  window.addEventListener("resize", resize);
  const urls = new Set();
  let controller, timer, resume = ${signedIn ? "true" : "false"};
  // The epoch can invalidate a view, never authorize it. Do not read the HttpOnly session.
  function epoch() {
    try {
      return document.cookie.split(";").map(part => part.trim())
        .find(part => part.startsWith("__Host-mmd-account-epoch=")) || "";
    } catch { return ""; }
  }
  let seen = epoch();
  function clear() {
    clearTimeout(timer);
    if (controller) controller.abort();
    controller = null;
    grid.replaceChildren();
    grid.hidden = true;
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    retry.hidden = login.hidden = true;
    note.textContent = "กำลังตรวจสิทธิ์สมาชิก…";
  }
  function stop(message, showLogin = true) {
    clear();
    resume = false;
    note.textContent = message;
    retry.hidden = false;
    login.hidden = !showLogin;
    resize();
  }
  function card(item, blob) {
    const url = URL.createObjectURL(blob);
    urls.add(url);
    const article = document.createElement("article");
    const image = document.createElement("img");
    const body = document.createElement("div");
    const name = document.createElement("h3");
    const label = document.createElement("p");
    const link = document.createElement("a");
    image.src = url;
    image.alt = name.textContent = String(item.display_name || "MMD Profile");
    label.textContent = "สำหรับสมาชิก MMD";
    link.target = "_top";
    link.href = "https://www.mmdbkk.com/public/access?from=profiles&model=" + encodeURIComponent(item.slug);
    link.textContent = "ให้ MMD ช่วยดูรายละเอียด ↗";
    body.append(name, label, link);
    article.append(image, body);
    grid.append(article);
    grid.hidden = false;
    resize();
  }
  async function refresh() {
    clear();
    resume = true;
    if (document.hidden) return;
    seen = epoch();
    const job = controller = new AbortController();
    const current = () => controller === job && !document.hidden && seen === epoch();
    async function load(path) {
      const response = await fetch(path, {credentials:"same-origin", mode:"same-origin",
        cache:"no-store", redirect:"error", signal:job.signal});
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        stop(response.status === 401 ? guest : "บัญชีนี้ยังไม่มีสิทธิ์ดูโปรไฟล์สมาชิก");
        return;
      }
      if (response.status === 404 && path !== prefix) return response;
      if (!response.ok) throw Error("unavailable");
      return response;
    }
    try {
      const response = await load(prefix);
      if (!response || !current()) return;
      const payload = await response.json();
      if (!current()) return;
      if (!payload || payload.ok !== true || !Array.isArray(payload.items)) throw Error("invalid list");
      let count = 0;
      for (const item of payload.items) {
        if (!item || item.audience_visibility !== "mmd_members" || typeof item.slug !== "string"
            || !/^[a-z0-9ก-๙-]+$/.test(item.slug)
            || item.image_url !== prefix + "/" + encodeURIComponent(item.slug) + "/photo") continue;
        const photo = await load(item.image_url);
        if (!photo || !current()) return;
        if (photo.status === 404) continue;
        const blob = await photo.blob();
        if (!current()) return;
        if (!["image/jpeg","image/png","image/webp"].includes(blob.type)) continue;
        card(item, blob);
        count++;
        note.textContent = "ให้ MMD ช่วยดูความเหมาะและความพร้อมก่อนส่งคำขอ";
      }
      if (!count) return stop("ยังไม่มีโปรไฟล์ที่เปิดให้ดูในขณะนี้", false);
      // Schedule only after a complete, authorized load. No timer survives a denial.
      timer = setTimeout(refresh, 60000);
    } catch {
      if (current()) stop("ยังโหลดโปรไฟล์ไม่ได้ กรุณาลองอีกครั้ง");
    }
  }
  function changed() {
    if (!document.hidden && seen !== epoch()) refresh();
  }
  function restore() {
    if (document.hidden) return;
    if (seen !== epoch() || (resume && !controller)) refresh();
    resize();
  }
  retry.addEventListener("click", refresh);
  function hide() { if (resume) clear(); }
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", restore);
  document.addEventListener("visibilitychange", () => document.hidden ? hide() : restore());
  // Local marker only. No network polling while signed out.
  if (window.cookieStore) window.cookieStore.addEventListener("change", changed);
  else setInterval(() => { if (!document.hidden) changed(); }, 500);
  if (resume) refresh(); else stop(guest);
  resize();
})();
</script></body></html>`, {headers});
}
