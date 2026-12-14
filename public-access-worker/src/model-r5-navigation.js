import { cleanModelJobBoardJobId } from "../../shared/model-job-board-links.mjs";
import {
  readR5JobBoardContext,
  r5JobBoardHomeUrl,
  r5JobBoardPhotosUrl,
  r5JobBoardPublicUrl,
  r5JobBoardVerifyUrl,
} from "../../shared/model-r5-job-board-navigation.mjs";

const PUBLIC_ORIGIN = "https://sigil.mmdbkk.com";
const RESERVED = new Set(["data", "events", "internal", "curated", "locations"]);

// This adapter carries a presentation preference only. The Public Board's
// signed gate and anonymous application ownership remain the authorities.
function publicPage(url) {
  const match = /^\/public\/api\/jobs(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})(?:\/(apply|reveal))?)?\/?$/.exec(url.pathname);
  if (!match || RESERVED.has(match[1])) return null;
  return { jobId: match[1] || "", action: match[2] || "" };
}

function publicDestination(value, context) {
  let url;
  try { url = new URL(value, PUBLIC_ORIGIN); } catch { return null; }
  const page = publicPage(url);
  if (url.origin !== PUBLIC_ORIGIN || url.username || url.password || !page) return null;
  // Only the Board's existing inline-form fragment is meaningful here.
  if (url.hash && url.hash !== "#job-interest") return null;
  const destination = new URL(r5JobBoardPublicUrl({ jobId: page.jobId, lang: context.lang }));
  if (page.action) destination.pathname += "/" + page.action;
  destination.hash = url.hash;
  return destination.toString();
}

export function modelR5BoardLoginUrl(request, jobId = "") {
  const context = readR5JobBoardContext(request);
  if (!context || jobId && cleanModelJobBoardJobId(jobId) !== jobId) return "";
  return r5JobBoardVerifyUrl({ jobId, lang: context.lang });
}

function navigationHref(value, context) {
  // Fragment links stay in the current document, including its r5 context.
  if (value.startsWith("#")) return value;
  const publicUrl = publicDestination(value, context);
  if (publicUrl) return publicUrl;
  let url;
  try { url = new URL(value, PUBLIC_ORIGIN); } catch { return value; }
  if (["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin) &&
      url.pathname === "/sigil/model/dashboard/photos" &&
      url.searchParams.get("source") === "job_board" &&
      url.searchParams.getAll("job_id").length === 1) {
    const jobId = url.searchParams.get("job_id");
    if (jobId && cleanModelJobBoardJobId(jobId) === jobId && !url.username && !url.password && !url.hash) {
      return r5JobBoardPhotosUrl({ jobId, lang: context.lang });
    }
  }
  return value;
}

const attribute = value => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function mountModelR5AuthRecovery() {
  const form = document.querySelector("[data-short-interest]");
  const recovery = document.querySelector("[data-model-r5-auth-recovery]");
  if (!form || !recovery) return;
  form.addEventListener("job-board-auth-required", event => {
    if ([401, 403].includes(event.detail?.status) &&
        ["model_login_required", "application_model_mismatch"].includes(event.detail?.error)) recovery.hidden = false;
  });
  form.addEventListener("submit", () => { recovery.hidden = true; });
}

function navigationHtml(body, context, page) {
  // Leave scripts, form state and uploaded files alone. Only generated anchor
  // and form destinations on the existing public pages receive the marker.
  const parts = body.split(/(<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)/gi);
  body = parts.map(part => /^<(?:script|style)\b/i.test(part) ? part : part.replace(/<(?:a|form)\b[^>]*>/gi, tag =>
    tag.replace(/\b(href|action)=(['"])([^'"]*)\2/gi, (match, name, quote, value) => {
      const decoded = value.replace(/&(?:amp|#38|#x26);/gi, "&");
      const target = navigationHref(decoded, context);
      return target === decoded ? match : `${name}=${quote}${attribute(target)}${quote}`;
    }))).join("");
  const labels = { th: "← กลับ MY MODEL", en: "← Back to MY MODEL", zh: "← 返回 MY MODEL" };
  const back = `<nav data-model-r5-navigation="1" aria-label="MY MODEL"><a class="back" href="${attribute(r5JobBoardHomeUrl(context))}">${labels[context.lang]}</a></nav>`;
  body = body.replace(/<main\b[^>]*>/i, match => match + back);
  if (page.jobId && /<form\b[^>]*\bdata-short-interest\b/i.test(body)) {
    const recoveryCopy = {
      th: ["ยืนยัน LINE บัญชีเดิมอีกครั้ง", "เปิดในแท็บใหม่ แล้วกลับมากดส่งอีกครั้ง ข้อมูลและไฟล์ยังอยู่ในหน้านี้"],
      en: ["Verify the same LINE account again", "Open the new tab, then return here and submit again. Your entries and files remain on this page."],
      zh: ["再次验证原 LINE 帐号", "在新标签页完成验证，然后返回本页重新提交。填写内容和文件仍保留在本页。"],
    }[context.lang];
    const recovery = `<p data-model-r5-auth-recovery hidden><a href="${attribute(r5JobBoardVerifyUrl({ jobId: page.jobId, lang: context.lang }))}" target="_blank" rel="noopener noreferrer">${recoveryCopy[0]}</a><br><small>${recoveryCopy[1]}</small></p>`;
    body = body.replace(/(<p\b[^>]*\bdata-short-status\b[^>]*>[\s\S]*?<\/p>)/i, "$1" + recovery);
    body = body.replace(/<\/body>/i, `<script data-model-r5-auth-recovery-script>(${mountModelR5AuthRecovery.toString()})();</script></body>`);
  }
  return body;
}

export async function withModelR5Navigation(request, response) {
  const context = readR5JobBoardContext(request);
  const page = publicPage(new URL(request.url));
  if (!response || !context || !page) return response;
  const headers = new Headers(response.headers);
  const location = headers.get("location");
  if (location) {
    const destination = publicDestination(location, context);
    if (!destination) return response;
    headers.set("location", destination);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  if (!headers.get("content-type")?.includes("text/html")) return response;
  const body = navigationHtml(await response.text(), context, page);
  headers.delete("content-length");
  headers.delete("etag");
  headers.set("x-mmd-model-navigation", "r5");
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}
