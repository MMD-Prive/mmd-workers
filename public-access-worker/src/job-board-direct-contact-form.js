const MAX_FILES = 5;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

// The same owner-only inquiry can sit in the Private brief or open from the
// Public MMD × AI panel. Both presentations keep one mounted form and upload set.
export function directContactMarkup(jobId, { popup = false } = {}) {
  const endpoint = `/public/api/jobs/${encodeURIComponent(jobId)}/direct-contact`;
  const label = "สำหรับคนที่มีโปรไฟล์ อยากสอบถามเพิ่มเติมเกี่ยวกับงาน";
  const privacyLabel = '<span class="contact-label-lead">สำหรับคนที่มีโปรไฟล์</span> <span class="contact-label-detail">อยากสอบถามเพิ่มเติมเกี่ยวกับการดูแลความลับและความเป็นส่วนตัว</span>';
  const privacyStar = '<span class="mmd-ai-contact-star" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" focusable="false"><path fill="currentColor" d="m12 3 2.78 5.63 6.22.9-4.5 4.39 1.06 6.2L12 17.19l-5.56 2.93 1.06-6.2L3 9.53l6.22-.9Z"/></svg></span>';
  const toggle = popup
    ? `<button id="direct-contact-trigger" class="mmd-ai-contact-bar" type="button" data-direct-contact-toggle aria-haspopup="dialog" aria-controls="direct-contact" aria-expanded="false">${privacyStar}<span data-direct-contact-label>${privacyLabel}</span><span class="contact-symbol" data-contact-symbol aria-hidden="true">+</span></button>`
    : `<summary data-direct-contact-toggle aria-controls="direct-contact-panel" aria-expanded="false"><span data-direct-contact-label>${label}</span><span class="contact-symbol" data-contact-symbol aria-hidden="true">+</span></summary>`;
  const opening = popup
    ? `${toggle}<dialog id="direct-contact" class="direct-contact direct-contact-dialog" aria-labelledby="direct-contact-title"><div class="contact-dialog-head"><h2 id="direct-contact-title" tabindex="-1">การดูแลความลับและความเป็นส่วนตัว</h2><button class="contact-dialog-close" type="button" data-direct-contact-close aria-label="ปิดหน้าสอบถามเรื่องความลับและความเป็นส่วนตัว">×</button></div>`
    : '<details id="direct-contact" class="direct-contact">';
  return `${opening}
  <style>
  .direct-contact{margin-top:24px;padding-top:8px;border-top:1px solid var(--line)}
  .direct-contact>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:8px 0;list-style:none;cursor:pointer;color:var(--muted);font-size:12px;font-weight:400;line-height:1.6}
  .direct-contact>summary::-webkit-details-marker{display:none}
  .direct-contact .contact-symbol{flex:0 0 20px;text-align:center;font-size:18px;font-weight:400;line-height:1}
  .direct-contact .contact-panel{padding:4px 0 0;animation:contact-reveal 160ms ease-out}
  .direct-contact .contact-panel>p,.direct-contact .contact-note{font-size:13px;line-height:1.7}
  .direct-contact form{margin-top:14px}
  .direct-contact form>label{font-size:14px;font-weight:400}
  .direct-contact input,.direct-contact textarea{width:100%;min-width:0;font-size:16px}
  .direct-contact .contact-upload{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:14px;border:1px dashed var(--line);border-radius:10px;cursor:pointer;background:transparent;font-weight:400}
  .direct-contact .contact-upload:focus-within{outline:3px solid var(--brown);outline-offset:3px}
  .direct-contact .contact-upload strong{font-size:14px;font-weight:400;color:var(--ink)}
  .direct-contact .contact-upload small{font-size:12px;line-height:1.7;color:var(--muted)}
  .direct-contact .contact-upload input{position:absolute;width:1px;height:1px;min-height:0;padding:0;opacity:0;overflow:hidden;clip-path:inset(50%)}
  .direct-contact .contact-files{list-style:none;padding:0;margin:10px 0;display:grid;gap:8px}
  .direct-contact .contact-file{display:grid;grid-template-columns:40px minmax(0,1fr) 36px;gap:10px;align-items:center;min-width:0}
  .direct-contact .contact-file-preview{width:40px;height:44px;border-radius:6px;object-fit:cover;background:var(--soft);display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--muted)}
  .direct-contact .contact-file-name{display:block;font-size:13px;line-height:1.5;overflow-wrap:anywhere;color:var(--ink)}
  .direct-contact .contact-file-size{font-size:12px;color:var(--muted)}
  .direct-contact .contact-remove{width:36px;min-height:44px;border:0;background:transparent;color:var(--muted);font-size:20px;cursor:pointer}
  .direct-contact .contact-send{width:100%;min-height:46px;padding:10px 14px;border:1px solid var(--line);border-radius:9px;background:var(--soft);color:var(--ink);font:inherit;font-size:14px;cursor:pointer}
  .direct-contact button:disabled{opacity:.6;cursor:default}
  .direct-contact [data-direct-contact-status]{font-size:13px;line-height:1.7}
  .direct-contact [data-direct-contact-status]:empty{display:none}
  @keyframes contact-reveal{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}
  @media(prefers-reduced-motion:reduce){.direct-contact .contact-panel{animation:none}}
  </style>
  ${popup ? "" : toggle}
  <div id="direct-contact-panel" class="contact-panel">
    ${popup
      ? '<p>สอบถามเรื่องการเปิดเผยโปรไฟล์ รูปภาพ และการดูแลความเป็นส่วนตัวได้ ฝากเฉพาะข้อมูลที่สะดวกให้พี่เปอร์ดู พร้อมบอกข้อจำกัดหรือเรื่องที่อยากให้ช่วยดูแล</p><p>ถ้าเคยติดต่อหรือมีโปรไฟล์กับ MMD อยู่แล้ว ระบุชื่อและช่องทางติดต่อที่เคยใช้ เพื่อให้พี่เปอร์ตรวจสอบข้อมูลเดิมและติดต่อกลับเป็นการส่วนตัว</p>'
      : '<p>เฉพาะบุคคลที่มีชื่อเสียง หรือผู้ที่มีข้อจำกัดในการเปิดเผยโปรไฟล์และไม่สะดวกส่งรูปผ่านแบบฟอร์มปกติ</p><p>สอบถามเพิ่มเติมเกี่ยวกับงานประเภทดังกล่าวกับพี่เปอร์โดยตรง ฝากเฉพาะข้อมูลที่สะดวกให้ดูและติดต่อกลับเป็นการส่วนตัว</p>'}
    <form id="direct-contact-form" method="post" action="${endpoint}" data-direct-contact-form>
      <label>ชื่อที่สะดวกให้เรียก<input name="nickname" maxlength="80" required autocomplete="nickname"></label>
      <label>LINE ID<input name="line_id" maxlength="120" autocomplete="off"></label>
      <label>เบอร์โทร<input name="phone" type="tel" maxlength="40" autocomplete="tel" inputmode="tel"></label>
      <p class="contact-note">ระบุ LINE ID หรือเบอร์โทรอย่างใดอย่างหนึ่ง</p>
      <label>ข้อความที่ต้องการฝากถึงพี่เปอร์<textarea name="message" maxlength="1000" rows="4" placeholder="เกริ่นคร่าวๆมาก่อนได้ ว่าสะดวกคุยกับพี่ตอนไหน เดี๋ยวติดต่อกลับน้าา :  )" required></textarea></label>
      <label class="contact-upload"><strong>＋ แนบไฟล์เพิ่มเติม <small>(ไม่บังคับ)</small></strong><small>รูป คลิป เสียง หรือไฟล์ที่อยากให้พี่เปอร์ดู</small><small>สูงสุด ${MAX_FILES} ไฟล์ · ไฟล์ละ 25 MB</small><input name="attachments" type="file" multiple data-direct-contact-files aria-label="แนบไฟล์เพิ่มเติม (ไม่บังคับ)"></label>
      <ul class="contact-files" data-direct-contact-file-list aria-label="ไฟล์ที่เลือก"></ul>
      <p class="contact-note">ข้อมูลและไฟล์ใช้เพื่อให้พี่เปอร์ติดต่อกลับเป็นการส่วนตัวเท่านั้น ไม่ใช่การสมัครงานหรือการยินยอมให้ส่งโปรไฟล์แก่ลูกค้า</p>
      <button class="contact-send" type="submit">ฝากข้อความให้พี่เปอร์ติดต่อกลับ</button>
    </form>
    <p data-direct-contact-status role="status" aria-live="polite"></p>
  </div>
  <script>(()=>{const __name=(value)=>value;(${mountDirectContact.toString()})(${MAX_FILES},${MAX_FILE_BYTES});})();</script></${popup ? "dialog" : "details"}>`;
}

// Serialized into the real Worker-rendered page. The raw browser-local __name
// above satisfies Wrangler's keepNames instrumentation inside this function.
function mountDirectContact(maxFiles, maxBytes) {
  const section = document.getElementById("direct-contact");
  const popup = section.tagName === "DIALOG";
  const toggle = popup ? document.getElementById("direct-contact-trigger") : section.querySelector("[data-direct-contact-toggle]");
  const symbol = toggle.querySelector("[data-contact-symbol]");
  const summary = toggle.querySelector("[data-direct-contact-label]");
  const form = section.querySelector("[data-direct-contact-form]");
  const status = section.querySelector("[data-direct-contact-status]");
  const input = form.querySelector("[data-direct-contact-files]");
  const list = form.querySelector("[data-direct-contact-file-list]");
  const submit = form.querySelector("button[type=submit]");
  const selected = [];
  let busy = false, finished = false;

  function syncToggle() {
    toggle.setAttribute("aria-expanded", String(section.open));
    symbol.textContent = section.open ? "−" : "+";
  }
  if (popup) {
    toggle.addEventListener("click", () => {
      if (section.open) return;
      section.showModal();
      syncToggle();
      section.querySelector("#direct-contact-title").focus();
    });
    section.querySelector("[data-direct-contact-close]").addEventListener("click", () => section.close());
    // Native dialog handles Esc, focus containment and an inert background.
    // Closing never resets the form or the selected upload objects.
    section.addEventListener("close", () => { syncToggle(); toggle.focus(); });
  } else {
    section.addEventListener("toggle", syncToggle);
  }

  function release(item) {
    if (item.preview) URL.revokeObjectURL(item.preview);
  }

  function renderFiles() {
    list.replaceChildren();
    selected.forEach((item, index) => {
      const row = document.createElement("li");
      row.className = "contact-file";
      const preview = document.createElement(item.preview ? "img" : "span");
      preview.className = "contact-file-preview";
      if (item.preview) { preview.src = item.preview; preview.alt = ""; }
      else { preview.textContent = item.file.name.split(".").pop().slice(0, 4).toUpperCase(); preview.setAttribute("aria-hidden", "true"); }
      const info = document.createElement("span");
      const name = document.createElement("span");
      name.className = "contact-file-name";
      name.textContent = item.file.name;
      const size = document.createElement("span");
      size.className = "contact-file-size";
      size.textContent = item.file.size < 1024 * 1024 ? Math.max(1, Math.ceil(item.file.size / 1024)) + " KB" : (item.file.size / (1024 * 1024)).toFixed(1) + " MB";
      info.append(name, size);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "contact-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "นำ " + item.file.name + " ออก");
      remove.disabled = busy;
      remove.addEventListener("click", () => {
        if (busy || finished) return;
        release(selected.splice(index, 1)[0]);
        // Slot order is fixed by the upload grant; re-upload after a removal.
        selected.forEach(file => { file.ref = ""; });
        status.textContent = "";
        renderFiles();
      });
      row.append(preview, info, remove);
      list.append(row);
    });
  }

  input.addEventListener("change", () => {
    if (busy || finished) return;
    const files = Array.from(input.files || []);
    input.value = "";
    const additions = files.filter(file => !selected.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified));
    if (selected.length + additions.length > maxFiles) { status.textContent = "แนบได้สูงสุด " + maxFiles + " ไฟล์ เลือกไฟล์ที่อยากให้ดูมากที่สุด"; return; }
    if (additions.some(file => !file.size || file.size > maxBytes)) { status.textContent = "เลือกไฟล์ที่มีข้อมูลและขนาดไม่เกิน 25 MB ต่อไฟล์"; return; }
    for (const file of additions) selected.push({ file, ref: "", preview: /^(image\/(jpeg|png|webp|gif))$/.test(file.type) ? URL.createObjectURL(file) : "" });
    status.textContent = selected.length ? "เลือกแล้ว " + selected.length + " ไฟล์ · จะส่งพร้อมข้อความ" : "";
    renderFiles();
  });

  async function jsonRequest(url, options) {
    const response = await fetch(url, { credentials: "same-origin", ...options });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok !== true) throw Error(result.error || "contact_failed");
    return result;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || finished || !section.open) return;
    const data = new FormData(form);
    const body = {
      contact_requested: true,
      nickname: String(data.get("nickname") || "").trim(),
      line_id: String(data.get("line_id") || "").trim(),
      phone: String(data.get("phone") || "").trim(),
      message: String(data.get("message") || "").trim(),
    };
    if (!body.nickname || !body.message || (!body.line_id && !body.phone)) { status.textContent = "กรุณากรอกชื่อ ช่องทางติดต่อ และข้อความให้ครบ"; return; }
    busy = true;
    const fields = Array.from(form.querySelectorAll("input,textarea,button"));
    fields.forEach(field => { field.disabled = true; });
    try {
      for (let index = 0; index < selected.length; index++) {
        const item = selected[index];
        if (item.ref) continue;
        status.textContent = "กำลังแนบไฟล์ " + (index + 1) + " / " + selected.length + "…";
        const grant = await jsonRequest(form.action + "/upload-grant", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ slot: index + 1, name: item.file.name, content_type: item.file.type || "application/octet-stream", size: item.file.size }),
        });
        const uploaded = await jsonRequest(grant.upload.url, {
          method: "PUT", headers: { "content-type": grant.upload.content_type || item.file.type || "application/octet-stream" }, body: item.file,
        });
        if (!uploaded.attachment_ref) throw Error("attachment_missing");
        item.ref = uploaded.attachment_ref;
      }
      body.attachments = selected.map(item => item.ref);
      status.textContent = "กำลังฝากข้อความ…";
      const result = await jsonRequest(form.action, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      finished = true;
      const hadAttachments = selected.length > 0;
      selected.forEach(release);
      selected.length = 0;
      renderFiles();
      form.reset();
      form.hidden = true;
      summary.textContent = "ได้รับข้อความส่วนตัวแล้ว";
      status.textContent = result.duplicate ? "ได้รับข้อความของคุณไว้แล้ว พี่เปอร์จะติดต่อกลับเป็นการส่วนตัว" : (hadAttachments ? "ได้รับข้อความและไฟล์ที่แนบแล้ว" : "ได้รับข้อความแล้ว") + " พี่เปอร์จะติดต่อกลับเป็นการส่วนตัว";
      if (popup) {
        if (section.open) section.close();
      } else {
        section.open = false;
        toggle.focus();
      }
    } catch (error) {
      if (["direct_contact_attachment_expired", "direct_contact_attachment_unavailable", "attachment_missing"].includes(error.message)) selected.forEach(item => { item.ref = ""; });
      status.textContent = "ยังส่งไม่สำเร็จ ข้อมูลที่กรอกและไฟล์ยังอยู่ กดลองอีกครั้ง";
    } finally {
      busy = false;
      fields.forEach(field => { field.disabled = finished; });
      submit.disabled = finished;
    }
  });
  window.addEventListener("pagehide", event => { if (!event.persisted) selected.forEach(release); });
}
