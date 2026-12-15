import { jobInterestReassurance } from './job-interest-reassurance.js';
import { castingLocationFields, formatWorkLocation, resolveWorkLocation } from "./casting-location.js";
import { jobBoardTelegramMarkup, jobBoardTelegramScript } from "./job-board-telegram-form.js";

export const SHORT_FORM_VERSION = "job-interest-short-v1";
export const JOB_INTEREST_CTA = "สนใจส่งงานและฝากโปรไฟล์";
export const SHORT_MEDIA_LIMIT = 25 * 1024 * 1024;
const PHOTO_TYPES = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/heic", "heic"], ["image/heif", "heif"]]);
const CLIP_TYPES = new Map([["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/webm", "webm"]]);

export function shortMediaSlot(slot, contentType) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 10) return null;
  const kind = slot <= 8 ? "photo" : slot === 9 ? "clip" : "compcard";
  const extension = (kind === "clip" ? CLIP_TYPES : PHOTO_TYPES).get(contentType);
  return extension ? { kind, extension } : null;
}

export function shortProfile(input) {
  const value = (key, limit) => typeof input[key] === "string" ? input[key].trim().slice(0, limit) : "";
  const profile = { nickname: value("nickname", 80), line_id: value("line_id", 120), phone: value("phone", 40) };
  if (!profile.nickname) return { error: "nickname_required" };
  if (!profile.line_id && !profile.phone) return { error: "contact_required" };
  for (const [key, min, max] of [["age", 18, 100], ["height_cm", 120, 230], ["weight_kg", 35, 250]]) {
    if (input[key] === undefined || input[key] === "") continue;
    const number = Number(input[key]);
    if (!Number.isInteger(number) || number < min || number > max) return { error: key + "_invalid" };
    profile[key] = number;
  }
  const availableAt = value("available_at", 40);
  if (availableAt) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)\+07:00$/.test(availableAt) || !Number.isFinite(Date.parse(availableAt))) return { error: "availability_invalid" };
    profile.available_at = availableAt;
  }
  for (const [key, limit] of [["area", 120], ["work_scope", 500], ["referral", 120], ["customer_message", 500]]) {
    const text = value(key, limit);
    if (text) profile[key] = text;
  }
  if (Object.hasOwn(input, "work_location_code")) {
    const location = resolveWorkLocation(input.work_location_code);
    if (!location) return { error: "work_location_invalid" };
    profile.work_location = location;
    profile.area = formatWorkLocation(location);
  }
  if (input.share_profile_consent !== undefined) {
    if (input.share_profile_consent !== true) return { error: "profile_consent_required" };
    profile.share_profile_consent = true;
  }
  return { profile };
}

export function shortFormMarkup(jobId, title, escape, { publicJob = true, casting = false, castingDetails = "", recommendedPhotoCount = null, lineMarkup = "", inline = false } = {}) {
  const embedded = inline === true && publicJob && !casting;
  const reassurance = publicJob && !embedded;
  const group = (title) => casting ? `<fieldset><legend>${title}</legend>` : "";
  const endGroup = casting ? "</fieldset>" : "";
  const referral = '<label>ใครแนะนำมา (ถ้ามี)<input name="referral" maxlength="120"></label>';
  const supportingMedia = `<div class="jd-support"><label class="jd-slot">คลิป<video hidden controls playsinline></video><input type="file" accept="video/mp4,video/quicktime,video/webm" data-slot="9" aria-label="เลือกคลิป"></label><label class="jd-slot">คอมการ์ด<img hidden alt="พรีวิวคอมการ์ด"><input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" data-slot="10" aria-label="เลือกคอมการ์ด"></label></div>
  <p>ไฟล์ละไม่เกิน 25 MB · คลิปและคอมการ์ดส่งเพิ่มได้ตามสะดวก</p>`;
  const fullProfile = embedded ? "" : `${group("โปรไฟล์และเวลาที่พร้อม")}<div class="jd-contact"><label>อายุ<input name="age" type="number" min="18" max="100" required></label><label>ส่วนสูง (ซม.)<input name="height_cm" type="number" min="120" max="230" required></label><label>น้ำหนัก (กก.)<input name="weight_kg" type="number" min="35" max="250" required></label>${casting ? "" : '<label>ย่านที่พร้อมออกงาน<input name="area" maxlength="120" required></label>'}</div>
  <label>พร้อมออกงานเมื่อไหร่ (เวลาไทย)<input name="available_at" type="datetime-local" step="1800" required></label>
  <label>งานที่รับได้ / ขอบเขตที่อยากแจ้ง<input name="work_scope" maxlength="500" required></label>
  ${referral}${endGroup}`;
  const photoGuide = !casting && Number.isInteger(recommendedPhotoCount) && recommendedPhotoCount >= 1 && recommendedPhotoCount <= 8
    ? `<p data-job-photo-guide>แนบอย่างน้อย 1 รูปที่เห็นหน้าชัดเจน · แนะนำไม่เกิน ${recommendedPhotoCount} รูป (ส่งได้สูงสุด 8 รูป)</p>` : "";
  const intro = casting
    ? `<section id="casting-form" class="casting-form" aria-labelledby="casting-form-title"><h2 id="casting-form-title">สมัครร่วมงานกับ MMD</h2><p>ฝากข้อมูลที่ใช้ติดต่อคุณและเวลาที่สะดวกครับ</p>${castingDetails}`
    : embedded
      ? '<section class="jd-short jd-inline-form" aria-label="ส่งข้อมูลและรูปสำหรับงานนี้">'
      : `<main><a class="back" href="/public/api/jobs/${encodeURIComponent(jobId)}">← กลับไปอ่านบรีฟ</a><section class="detail jd-short"><p class="eyebrow">Jobs:</p><h1>${escape(title)}</h1>`;
  return `${intro}<form data-short-interest${embedded ? ' data-job-reply="true"' : ""}>
  ${lineMarkup}
  ${group("ข้อมูลติดต่อ")}
  <label>ชื่อเล่น<input name="nickname" autocomplete="nickname" required maxlength="80"></label>
  <div class="jd-contact"><label>LINE<input name="line_id" maxlength="120"></label><label>เบอร์โทร<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label></div>
  <p>ฝาก LINE หรือเบอร์โทรอย่างใดอย่างหนึ่งครับ</p>${endGroup}
  ${fullProfile}
  ${casting ? castingLocationFields() : ""}
  ${reassurance ? '<p><button class="jd-reassurance-trigger" type="button" data-reassurance-open>ยังไม่มั่นใจ? อ่านข้อความจากเปอร์ก่อนได้ครับ</button></p>' : ''}
  <fieldset><legend>รูปปัจจุบัน</legend>${casting ? "<p>แนบอย่างน้อย 1 รูปที่เห็นหน้าชัดเจนครับ</p>" : photoGuide}<div class="jd-photos">${Array.from({ length: 8 }, (_, i) => `<label class="jd-slot"><span>รูป ${i + 1}</span><img hidden alt="พรีวิวรูป ${i + 1}"><input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" data-slot="${i + 1}" aria-label="เลือกรูป ${i + 1}"></label>`).join("")}</div>
  <label class="jd-bulk">เลือกรูปพร้อมกัน<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple data-bulk></label>
  <p>กรุณาไม่ใช้รูปที่สวมแว่นดำ หมวก</p><p>กรุณาเลือกรูปที่เห็นหน้าชัดเจน ไม่เซลฟี่ ไม่แต่งสีภาพจนไม่ตรงกับปก</p></fieldset>
  ${supportingMedia}${embedded ? `<label>ต้องการเขียนบอกอะไรกับลูกค้าที่กำลังดูรูปคุณอยู่<textarea name="customer_message" rows="3" maxlength="500" placeholder="แนะนำตัว หรือฝากข้อความสั้น ๆ ถึงลูกค้าได้เลย (ไม่บังคับ)"></textarea></label><label>หมายเหตุสำหรับงานนี้ (ถ้ามี)<input name="work_scope" maxlength="500"></label>` : ""}<label${casting ? ' class="casting-consent"' : embedded ? ' class="jd-inline-consent"' : ""}><input type="checkbox" name="share_profile_consent" required> ${embedded ? "ยินยอมให้ส่งข้อมูลและรูปนี้ให้ลูกค้าพิจารณาสำหรับงานนี้" : "ยินยอมให้เปอร์ตรวจและส่งโปรไฟล์นี้ให้ลูกค้าเลือกสำหรับการจัดหางาน"}</label>${embedded ? "" : "<p>เมื่อมีงานตรงกัน เปอร์จะแจ้งรายละเอียด ค่าตอบแทน และเวลาจ่ายให้ตกลงก่อนครับ</p>"}<button class="primary" type="submit">${casting ? "ส่งโปรไฟล์และแจ้งความพร้อม" : JOB_INTEREST_CTA}</button><progress data-upload-progress hidden max="100" aria-label="ความคืบหน้าไฟล์ที่กำลังส่ง" style="width:100%;height:10px;accent-color:#98213d"></progress><p data-short-status role="status" aria-live="polite"></p></form>${jobBoardTelegramMarkup()}${reassurance ? jobInterestReassurance(`/public/api/jobs/${encodeURIComponent(jobId)}`) : ""}</section>${embedded ? INLINE_FORM_STYLES : casting ? "" : `</main>
  <style>body.mmd-worker-surface .detail.jd-short{background:#faf6ed!important;color:#26201c!important;border-color:#ded4c4!important;box-shadow:none!important;padding:22px!important}body.mmd-worker-surface .detail.jd-short h1{font-size:24px!important;line-height:1.4!important;color:#26201c!important;letter-spacing:normal!important}body.mmd-worker-surface .detail.jd-short :is(p,label,legend){color:#655a50!important}body.mmd-worker-surface .detail.jd-short input{background:#fffdf7!important;color:#26201c!important;border-color:#cfc3b3!important}body.mmd-worker-surface .detail.jd-short .primary{background:#8f2636!important;color:#fff!important}body.mmd-worker-surface .detail.jd-short .eyebrow{color:#8f2636!important}.jd-bulk{position:relative;min-height:44px;display:flex;justify-content:center;border:1px solid #cfc3b3;border-radius:8px;cursor:pointer}.jd-bulk input{position:absolute;inset:0;opacity:0;cursor:pointer}.jd-short{max-width:680px;margin:auto}.jd-short h1{font-size:clamp(24px,5vw,38px)!important;line-height:1.4!important}.jd-short p{font-size:13px;margin:8px 0}.jd-contact,.jd-support{display:grid;grid-template-columns:1fr 1fr;gap:12px}.jd-short fieldset{border:0;padding:0;margin:20px 0}.jd-photos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.jd-slot{min-width:0;position:relative;border:1px solid #89745d;border-radius:8px;padding:8px;overflow:hidden}.jd-photos .jd-slot{aspect-ratio:1;display:flex;align-items:center;justify-content:center;margin:0}.jd-slot input{position:absolute;inset:0;opacity:0;cursor:pointer;min-height:44px}.jd-slot:focus-within{outline:2px solid #c9a14a;outline-offset:2px}.jd-slot img,.jd-slot video{width:100%;max-height:180px;object-fit:contain}.jd-photos img{position:absolute;inset:0;height:100%;object-fit:cover}.jd-short input{min-height:44px;min-width:0;font-size:16px}.jd-support .jd-slot{min-height:100px}.jd-short button:disabled{opacity:.6}</style>`}`;
}

// An embedded form is part of the existing brief card, not another page/card.
// Keep these overrides scoped so standalone, casting and Private forms retain
// their current layout, while the direct Public route uses the r5 tokens.
const INLINE_FORM_STYLES = `<style>
.jd-short.jd-inline-form{max-width:100%;min-width:0;margin:0;padding:14px 0 0}
.jd-short.jd-inline-form [hidden]{display:none!important}
.jd-short.jd-inline-form label{display:block;margin:8px 0;color:var(--muted);font-size:14px;line-height:1.5}
.jd-short.jd-inline-form :is(input,select,textarea){box-sizing:border-box;width:100%;max-width:100%;min-width:0;min-height:44px;margin-top:4px;padding:9px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit;font-size:16px}
.jd-short.jd-inline-form .jd-contact,.jd-short.jd-inline-form .jd-support{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.jd-short.jd-inline-form .jd-contact>label,.jd-short.jd-inline-form .jd-support>label{margin:4px 0}
.jd-short.jd-inline-form fieldset{min-width:0;border:0;padding:0;margin:14px 0}
.jd-short.jd-inline-form legend{color:var(--ink);font-size:14px;font-weight:600}
.jd-short.jd-inline-form .jd-photos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.jd-short.jd-inline-form .jd-slot{position:relative;min-width:0;border:1px solid var(--line);border-radius:10px;padding:8px;overflow:hidden;background:var(--soft)}
.jd-short.jd-inline-form .jd-photos .jd-slot{aspect-ratio:1;min-height:44px;display:flex;align-items:center;justify-content:center;margin:0}
.jd-short.jd-inline-form .jd-slot img,.jd-short.jd-inline-form .jd-slot video{width:100%;max-height:160px;object-fit:contain}
.jd-short.jd-inline-form .jd-photos img{position:absolute;inset:0;height:100%;object-fit:cover}
.jd-short.jd-inline-form .jd-support .jd-slot{min-height:72px}
.jd-short.jd-inline-form .jd-bulk{position:relative;min-height:44px;display:flex;align-items:center;justify-content:center;margin:8px 0;border:1px solid var(--line);border-radius:10px;cursor:pointer;color:var(--brown)}
.jd-short.jd-inline-form .jd-slot input,.jd-short.jd-inline-form .jd-bulk input{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;padding:0;opacity:0;cursor:pointer}
.jd-short.jd-inline-form textarea{resize:vertical}
.jd-short.jd-inline-form .jd-inline-consent{display:flex;align-items:flex-start;gap:9px;margin:12px 0 8px;color:var(--ink)}
.jd-short.jd-inline-form .jd-inline-consent input{flex:0 0 auto;width:18px;min-height:18px;height:18px;margin:3px 0 0;padding:0;accent-color:var(--brown)}
.jd-short.jd-inline-form .primary{width:100%;min-height:48px;margin-top:8px;border-radius:11px;background:var(--brown);border-color:var(--brown);color:var(--card)!important;font-size:15px}
.jd-short.jd-inline-form :is(input,select,textarea,button,summary):focus-visible,.jd-short.jd-inline-form .jd-slot:focus-within,.jd-short.jd-inline-form .jd-bulk:focus-within{outline:2px solid var(--brown);outline-offset:2px}
.jd-short.jd-inline-form button:disabled{opacity:.6}
.jd-short.jd-inline-form [data-short-status]:empty{display:none}
</style>`;

// The same function is exercised by the focused browser tests and embedded below.
export function mountShortInterest(jobId, version, maxBytes) {
  const form = document.querySelector("[data-short-interest]");
  const status = document.querySelector("[data-short-status]");
  const submit = form.querySelector("button[type=submit]");
  const jobReply = form.dataset?.jobReply === "true";
  const meter = form.querySelector("[data-upload-progress]");
  const originalLabel = submit.textContent;
  const saved = new Map();
  const files = new Map();
  const urls = new Map();
  let applicationRef = "";
  let busy = false;
  let finished = false;
  const say = (message) => { status.textContent = message; };
  const base = "/public/api/jobs/" + encodeURIComponent(jobId);
  function reportAuthFailure(response, data) {
    if ([401, 403].includes(response.status) && ["model_login_required", "application_model_mismatch"].includes(data?.error)) {
      form.dispatchEvent(new CustomEvent("job-board-auth-required", { detail: { status: response.status, error: data.error } }));
    }
  }
  async function jsonRequest(path, body) {
    const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) { reportAuthFailure(response, data); throw new Error(data.error || "request_failed"); }
    return data;
  }
  async function uploadFile(url, file, slot, update) {
    const confirm = (response, body) => {
      reportAuthFailure(response, body);
      if (response.status < 200 || response.status >= 300 || body?.ok !== true ||
          body.upload_ref !== applicationRef + ":" + slot) throw Error("upload_failed");
    };
    if (typeof XMLHttpRequest === "undefined") {
      const response = await fetch(url, { method: "PUT", credentials: "same-origin", headers: { "content-type": file.type }, body: file });
      confirm(response, await response.json().catch(() => null));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type);
    xhr.responseType = "json";
    xhr.timeout = 10 * 60 * 1000;
    await new Promise((resolve, reject) => {
      xhr.upload.onprogress = event => {
        const total = event.lengthComputable && event.total ? event.total : file.size;
        update(Math.min(100, Math.floor(event.loaded * 100 / total)));
      };
      xhr.upload.onload = () => update(100);
      xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(Error("upload_failed"));
      xhr.onload = () => resolve();
      xhr.send(file);
    });
    confirm(xhr, xhr.response);
  }
  function select(slot, file) {
    if (!file || busy || finished) return;
    const isClip = slot === 9;
    const allowed = isClip ? ["video/mp4", "video/quicktime", "video/webm"] : ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
    if (!allowed.includes(file.type) || file.size < 1 || file.size > maxBytes) { say("เลือกชนิดไฟล์ให้ตรงช่อง และไฟล์ละไม่เกิน 25 MB ครับ"); return; }
    if (urls.has(slot)) URL.revokeObjectURL(urls.get(slot));
    saved.delete(slot);
    files.set(slot, file);
    const url = URL.createObjectURL(file); urls.set(slot, url);
    const input = form.querySelector('[data-slot="' + slot + '"]');
    const preview = input.parentElement.querySelector(isClip ? "video" : "img");
    preview.src = url; preview.hidden = false; say("");
  }
  for (const input of form.querySelectorAll("[data-slot]")) input.addEventListener("change", () => { select(Number(input.dataset.slot), input.files[0]); input.value = ""; });
  form.querySelector("[data-bulk]").addEventListener("change", (event) => {
    const selected = [...event.target.files]; event.target.value = "";
    const free = Array.from({ length: 8 }, (_, i) => i + 1).filter(slot => !files.has(slot));
    if (selected.length > free.length) { say("ส่งรูปได้สูงสุด 8 รูปครับ"); return; }
    selected.forEach((file, i) => select(free[i], file));
  });
  addEventListener("pagehide", () => { for (const url of urls.values()) URL.revokeObjectURL(url); }, { once: true });
  form.addEventListener("submit", async event => {
    event.preventDefault(); if (busy || finished) return;
    const data = new FormData(form);
    const profile = { nickname: String(data.get("nickname") || "").trim(), line_id: String(data.get("line_id") || "").trim(), phone: String(data.get("phone") || "").trim() };
    for (const key of ["age", "height_cm", "weight_kg", "area", "work_scope", "referral"]) profile[key] = String(data.get(key) || "").trim();
    if (jobReply) profile.customer_message = String(data.get("customer_message") || "").trim();
    const workLocation = data.get("work_location_code");
    if (workLocation != null) profile.work_location_code = workLocation;
    const availableAt = String(data.get("available_at") || "").trim();
    profile.available_at = availableAt ? availableAt + "+07:00" : "";
    if (data.get("line_invite")) profile.line_invite = data.get("line_invite");
    profile.share_profile_consent = data.get("share_profile_consent") === "on";
    if (!profile.nickname) return say("กรอกชื่อเล่นก่อนครับ");
    if (!profile.line_id && !profile.phone) return say("ฝาก LINE หรือเบอร์โทรอย่างใดอย่างหนึ่งครับ");
    if (![...files.keys()].some(slot => slot <= 8)) return say("เพิ่มรูปปัจจุบันที่เห็นหน้าชัดเจนก่อนครับ");
    busy = true; submit.disabled = true;
    let current = "";
    submit.textContent = "กำลังเตรียมส่ง…";
    for (const input of form.querySelectorAll("input, select, textarea")) input.disabled = true;
    try {
      say("กำลังส่งข้อมูล…");
      if (!applicationRef) applicationRef = (await jsonRequest(base + "/interest", { form_version: version })).application_ref;
      let index = 0;
      for (const [slot, file] of files) {
        index++;
        if (saved.get(slot) === file) continue;
        current = slot === 9 ? "คลิป" : slot === 10 ? "คอมการ์ด" : "รูปที่ " + slot;
        const label = current + " · ไฟล์ " + index + "/" + files.size;
        const show = percent => {
          if (meter) {
            meter.hidden = false;
            if (percent == null) meter.removeAttribute("value");
            else meter.value = percent;
          }
          submit.textContent = current + " · " + (percent == null ? "กำลังส่ง…" : percent + "%");
          const hint = label + (percent === 100 ? " · รอระบบบันทึก…" : " · กรุณาเปิดหน้านี้ไว้");
          if (status.textContent !== hint) say(hint);
        };
        show(null);
        const grant = await jsonRequest(base + "/applications/" + encodeURIComponent(applicationRef) + "/upload-grant", { slot, content_type: file.type, size: file.size });
        await uploadFile(grant.upload.url, file, slot, show);
        saved.set(slot, file);
        current = "";
      }
      if (meter) meter.hidden = true;
      submit.textContent = "กำลังยืนยันใบสมัคร…";
      say("บันทึกครบ " + files.size + " ไฟล์แล้ว · กำลังยืนยันใบสมัคร กรุณาเปิดหน้านี้ไว้");
      const receipt = await jsonRequest(base + "/applications/" + encodeURIComponent(applicationRef) + "/submit", { ...profile, form_version: version });
      if (receipt.ok !== true || receipt.application_ref !== applicationRef) throw Error("submission_unconfirmed");
      finished = true;
      if (receipt.line_invitation === "accepted") say("รับใบสมัครแล้วครับ เปิด LINE แล้วกด Start ใน Telegram ภายใน 15 นาที หากไม่ได้รับให้กดเชื่อมด้านล่าง");
      else if (receipt.line_invitation === "manual") say("รับใบสมัครแล้วครับ ยังยืนยันการส่ง LINE ไม่ได้ กดเชื่อม Telegram ด้านล่างได้เลย");
      else say(jobReply ? "ได้รับข้อมูลและรูปสำหรับงานนี้แล้ว รอแจ้งผลการพิจารณา" : "ได้รับโปรไฟล์และเวลาที่พร้อมแล้วครับ รอเปอร์ตรวจและติดต่อกลับ");
      submit.textContent = jobReply ? "ส่งงานแล้ว" : "ส่งข้อมูลแล้ว";
      const telegram = document.querySelector("[data-job-telegram-contact]");
      if (telegram && typeof telegram.dispatchEvent === "function") telegram.dispatchEvent(new CustomEvent("job-interest-submitted", { detail: { applicationRef } }));
    } catch (error) {
      submit.textContent = originalLabel;
      if (meter) meter.hidden = true;
      if (current) say("ยังยืนยันการบันทึก" + current + " ไม่ได้ · บันทึกแล้ว " + saved.size + "/" + files.size + " ไฟล์ กดส่งอีกครั้งในหน้านี้เพื่อส่งต่อครับ");
      else say(error.message === "job_interest_already_exists" ? "คุณมีข้อมูลความสนใจงานนี้อยู่แล้วครับ" : "ยังยืนยันการส่งไม่สำเร็จ ข้อมูลยังอยู่ กดลองอีกครั้งได้ครับ");
    }
    finally { busy = false; submit.disabled = finished; for (const input of form.querySelectorAll("input, select, textarea")) input.disabled = finished; }
  });
}

export function shortFormScript(jobId) {
  return `<script>(()=>{const __name=(value)=>value;(${mountShortInterest.toString()})(${JSON.stringify(jobId)},${JSON.stringify(SHORT_FORM_VERSION)},${SHORT_MEDIA_LIMIT});})();</script>${jobBoardTelegramScript(jobId)}`;
}
