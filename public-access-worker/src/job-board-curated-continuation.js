const TRANSFER_ID = /^jbc_[a-f0-9]{32}$/;

// Insert immediately after <head>, before the shell can request its assets.
export function curatedContinuationBootstrap(transferId) {
  const id = TRANSFER_ID.test(String(transferId || "")) ? transferId : "";
  return `<script>(${consumeCuratedToken.toString()})(${JSON.stringify(id)});</script>`;
}

export function curatedContinuationMarkup(transferId) {
  const id = TRANSFER_ID.test(String(transferId || "")) ? transferId : "";
  return `<main><article class="detail curated-continuation" data-curated-continuation>
  <style>
  .curated-continuation{max-width:600px}
  .curated-continuation h1{font-size:26px;line-height:1.4;margin:4px 0 10px}
  .curated-continuation .continuation-intro{font-size:14px;line-height:1.7}
  .curated-continuation .continuation-model{font-size:11px;margin:0 0 10px;letter-spacing:.03em}
  .curated-continuation .continuation-existing{margin:16px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .curated-continuation summary{display:flex;justify-content:space-between;align-items:center;min-height:44px;gap:12px;list-style:none;cursor:pointer;font-size:13px;color:var(--muted)}
  .curated-continuation summary::-webkit-details-marker{display:none}
  .curated-continuation summary span[aria-hidden]{font-size:18px}
  .curated-continuation .continuation-existing dl{display:grid;grid-template-columns:1fr;gap:8px;margin:0 0 12px;border:0;border-radius:0;background:transparent;overflow:visible}
  .curated-continuation .continuation-existing dl div{display:grid;grid-template-columns:100px minmax(0,1fr);gap:8px;padding:0;border:0;background:transparent}
  .curated-continuation .continuation-existing dt,.curated-continuation .continuation-existing dd{font-size:12px;line-height:1.7;margin:0;font-weight:400;overflow-wrap:anywhere}
  .curated-continuation form>label{font-size:13px;font-weight:400;margin:11px 0;gap:4px}
  .curated-continuation label small{font-size:11px;color:var(--muted);font-weight:400}
  .curated-continuation input,.curated-continuation textarea{font-size:16px;line-height:1.5;min-height:44px;padding:9px 11px}
  .curated-continuation textarea{min-height:68px;resize:vertical}
  .curated-continuation .continuation-actions{display:grid;gap:8px;margin-top:16px}
  .curated-continuation .continuation-actions button,.curated-continuation .continuation-retry{min-height:46px;cursor:pointer;border:1px solid var(--line);border-radius:9px;padding:10px 14px;font:inherit;font-size:14px}
  .curated-continuation .continuation-yes{background:#8f2636;color:var(--card);border-color:#8f2636!important}
  .curated-continuation .continuation-no,.curated-continuation .continuation-retry{background:transparent;color:var(--ink)}
  .curated-continuation button:disabled{opacity:.6;cursor:default}
  .curated-continuation [data-continuation-status]{font-size:13px;line-height:1.7;margin:12px 0;overflow-wrap:anywhere}
  .curated-continuation [data-continuation-status]:empty{display:none}
  .curated-continuation .continuation-recovery{display:grid;gap:8px;margin-top:12px}
  .curated-continuation .continuation-recovery .back{font-size:13px;margin:0;justify-content:center}
  </style>
  <p class="eyebrow">Curated Application</p>
  <p class="continuation-model" data-continuation-model hidden></p>
  <h1 data-continuation-heading>กำลังเปิดข้อมูล…</h1>
  <p class="continuation-intro" data-continuation-intro hidden>ข้อมูลและรูปเดิมอยู่ครบ เติมเฉพาะที่อยากแจ้งเพิ่มได้</p>
  <section data-continuation-body hidden>
    <details class="continuation-existing" data-continuation-existing>
      <summary>ข้อมูลที่ส่งมาแล้ว <span data-existing-symbol aria-hidden="true">+</span></summary>
      <dl data-existing-facts></dl>
    </details>
    <form data-continuation-form>
      <label>อาชีพปัจจุบัน <small>ไม่บังคับ</small><input name="occupation" maxlength="160" autocomplete="organization-title" placeholder="อาชีพหรือสิ่งที่ทำอยู่ตอนนี้"></label>
      <label>งานที่สะดวกรับ <small>ไม่บังคับ</small><textarea name="work_scope" maxlength="1500" rows="2" placeholder="ประเภทงานหรือขอบเขตที่สะดวก"></textarea></label>
      <label>เวลาที่สะดวก <small>ไม่บังคับ</small><input name="available_at" maxlength="120" autocomplete="off" placeholder="เช่น วันศุกร์หลัง 18:00 น."></label>
      <label>อยากแจ้งอะไรเพิ่ม <small>ไม่บังคับ</small><textarea name="note" maxlength="1000" rows="2" placeholder="ฝากรายละเอียดเพิ่มเติมได้ตรงนี้"></textarea></label>
      <div class="continuation-actions">
        <button class="continuation-yes" type="button" data-continuation-choice="yes">ให้ช่วยดูงานอื่นต่อ</button>
        <button class="continuation-no" type="button" data-continuation-choice="no">ยังไม่รับงานเพิ่ม</button>
      </div>
    </form>
  </section>
  <p data-continuation-status role="status" aria-live="polite">กำลังตรวจลิงก์และข้อมูลที่ส่งไว้…</p>
  <div class="continuation-recovery" data-continuation-recovery hidden>
    <button class="continuation-retry" type="button" data-continuation-retry hidden>ลองเปิดข้อมูลอีกครั้ง</button>
    <a class="back" href="/public/api/jobs">กลับไปงานที่เปิดรับ</a>
  </div>
  <script>(()=>{const __name=(value)=>value;(${mountCuratedContinuation.toString()})(${JSON.stringify(id)});})();</script>
  </article></main>`;
}

function consumeCuratedToken(id) {
  const marker = { id, error: "" };
  const key = "mmd.job-board.curated." + id;
  try {
    const hash = new URLSearchParams(location.hash.slice(1));
    const supplied = hash.has("t");
    const token = hash.get("t") || "";
    // Strip even malformed fragments before parsing the rest of the document.
    if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    if (!id) throw Error("invalid_link");
    if (supplied && (token.length < 16 || token.length > 4089 || /[\u0000-\u0020\u007f]/.test(token))) throw Error("missing_token");
    let state;
    try { state = JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { state = {}; }
    if (!state || typeof state !== "object" || Array.isArray(state)) state = {};
    if (supplied) {
      const next = { token, ...(state.operation ? { operation: state.operation } : {}) };
      sessionStorage.setItem(key, JSON.stringify(next));
      if (sessionStorage.getItem(key) !== JSON.stringify(next)) throw Error("storage_unavailable");
    } else if (typeof state.token !== "string" || !state.token) throw Error("missing_token");
  } catch (error) {
    marker.error = ["invalid_link", "missing_token"].includes(error.message) ? error.message : "storage_unavailable";
  }
  window.__mmdCuratedBootstrap = marker;
}

function mountCuratedContinuation(id) {
  const root = document.querySelector("[data-curated-continuation]");
  const q = selector => root.querySelector(selector);
  const heading = q("[data-continuation-heading]");
  const intro = q("[data-continuation-intro]");
  const body = q("[data-continuation-body]");
  const status = q("[data-continuation-status]");
  const form = q("[data-continuation-form]");
  const model = q("[data-continuation-model]");
  const recovery = q("[data-continuation-recovery]");
  const retry = q("[data-continuation-retry]");
  const existing = q("[data-continuation-existing]");
  const key = "mmd.job-board.curated." + id;
  const endpoint = "/public/api/jobs/curated/" + encodeURIComponent(id);
  const limits = { occupation: 160, work_scope: 1500, available_at: 120, note: 1000 };
  let data = null, busy = false, pending = null, readVersion = 0, originalTime = "", displayTime = "";
  const text = (value, max = 1000) => typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "";
  const field = name => form.elements.namedItem(name);

  function readState() {
    let state;
    try { state = JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { throw Error("storage_unavailable"); }
    if (!state || typeof state.token !== "string" || state.token.length < 16 || state.token.length > 4089 || /[\u0000-\u0020\u007f]/.test(state.token)) throw Error("missing_token");
    return state;
  }
  function saveOperation(operation) {
    const state = readState();
    if (operation) state.operation = operation; else delete state.operation;
    const serialized = JSON.stringify(state);
    try { sessionStorage.setItem(key, serialized); if (sessionStorage.getItem(key) !== serialized) throw Error(); }
    catch { throw Error("storage_unavailable"); }
    pending = operation;
  }
  function validOperation(operation) {
    return operation && typeof operation.operation_id === "string" && /^[a-f0-9-]{36}$/i.test(operation.operation_id)
      && typeof operation.future_matching_consent === "boolean" && operation.extras
      && Object.entries(limits).every(([name, max]) => typeof operation.extras[name] === "string" && operation.extras[name].length <= max);
  }
  function formatTime(value) {
    const raw = text(value, 120);
    if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(raw) || !Number.isFinite(Date.parse(raw))) return raw;
    return new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(raw)) + " น.";
  }
  function lockForm(locked) { form.querySelectorAll("input,textarea,button").forEach(element => { element.disabled = locked; }); }
  function showRecovery(label, allowRetry = true) {
    recovery.hidden = false;
    retry.hidden = !allowRetry;
    retry.textContent = label;
    retry.disabled = busy;
  }
  function safeError(error, hasPending = false) {
    const code = String(error?.code || error?.message || "");
    if (error?.status === 410 || /expired/i.test(code)) return "ลิงก์นี้หมดอายุแล้ว กรุณาเปิดลิงก์ล่าสุดที่ได้รับ";
    if (error?.status === 401 || error?.status === 403 || /missing_token|invalid_link|token_invalid/.test(code)) return "ลิงก์ไม่ครบหรือใช้เปิดข้อมูลนี้ไม่ได้ กรุณาเปิดจากข้อความล่าสุดอีกครั้ง";
    if (code === "storage_unavailable") return "หน้าต่างนี้เก็บรายการที่กำลังส่งไม่ได้ กรุณาเปิดลิงก์เดิมในหน้าต่างปกติแล้วลองอีกครั้ง";
    if (code === "curated_completion_conflict") return "มีคำตอบก่อนหน้ารอยืนยันอยู่ กรุณากลับไปแท็บเดิมเพื่อส่งรายการเดิมอีกครั้ง";
    return hasPending ? "ยังยืนยันผลไม่ได้ รายการเดิมยังอยู่ กดตรวจและส่งรายการเดิมอีกครั้งได้" : "ยังเปิดข้อมูลไม่ได้ กดลองอีกครั้งได้โดยไม่ต้องส่งโปรไฟล์ใหม่";
  }
  async function request(path, options = {}) {
    const state = readState();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(endpoint + path, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", ...options,
        headers: { authorization: "Bearer " + state.token, ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers }, signal: controller.signal });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) throw Object.assign(Error(result.error || "request_failed"), { code: result.error || "request_failed", status: response.status });
      return result;
    } finally { clearTimeout(timer); }
  }
  function renderFacts(profile, source) {
    const facts = q("[data-existing-facts]");
    facts.replaceChildren();
    const rows = [
      ["งานเดิม", source?.job_title], ["ชื่อ", profile.nickname],
      ["อายุ", profile.age ? text(profile.age) + " ปี" : ""],
      ["ส่วนสูง", profile.height_cm ? text(profile.height_cm) + " ซม." : ""],
      ["น้ำหนัก", profile.weight_kg ? text(profile.weight_kg) + " กก." : ""],
      ["เขตที่แจ้ง", profile.area], ["ขอบเขตงาน", profile.work_scope],
      ["เวลาที่แจ้ง", formatTime(profile.available_at)], ["LINE", profile.line_id], ["เบอร์โทร", profile.phone],
    ];
    for (const [name, value] of rows) {
      if (!text(value)) continue;
      const row = document.createElement("div"), label = document.createElement("dt"), detail = document.createElement("dd");
      label.textContent = name;
      detail.textContent = text(value);
      row.append(label, detail);
      facts.append(row);
    }
    if (!facts.childElementCount) {
      const note = document.createElement("div"), detail = document.createElement("dd");
      detail.textContent = "ข้อมูลเดิมยังอยู่กับรายการนี้";
      note.append(detail); facts.append(note);
    }
  }
  function setFields(extras, profile) {
    field("occupation").value = text(extras?.occupation, limits.occupation);
    field("work_scope").value = text(extras?.work_scope ?? profile.work_scope, limits.work_scope);
    originalTime = text(extras?.available_at ?? profile.available_at, limits.available_at);
    displayTime = formatTime(originalTime);
    field("available_at").value = displayTime;
    field("note").value = text(extras?.note, limits.note);
  }
  function completionState(result) {
    const state = result?.completion?.state;
    if (!["pending", "completed", "declined"].includes(state)) throw Error("invalid_response");
    return state;
  }
  function render(result) {
    if (result.transfer_id !== id || !result.profile || typeof result.profile !== "object") throw Error("invalid_response");
    const state = completionState(result);
    data = result;
    heading.textContent = "คิวงานนี้คืนให้แล้ว";
    intro.hidden = false;
    body.hidden = false;
    const modelId = typeof result.model_id === "string" ? result.model_id.trim().slice(0, 120) : "";
    model.hidden = !modelId;
    model.textContent = modelId ? "รหัสโปรไฟล์ " + modelId : "";
    renderFacts(result.profile, result.source);
    recovery.hidden = true;
    if (state !== "pending") {
      try { saveOperation(null); } catch { pending = null; }
      setFields(result.completion.extras, result.profile);
      form.hidden = true;
      intro.textContent = state === "completed" ? "บันทึกแล้ว ข้อมูลเดิมและสิ่งที่เติมไว้พร้อมสำหรับดูงานอื่นต่อ" : "บันทึกแล้ว ยังไม่รับงานเพิ่มเติมในตอนนี้";
      status.textContent = state === "completed" ? "ได้รับความยินยอมให้ช่วยดูงานอื่นต่อแล้ว" : "ยังไม่ได้ให้ความยินยอมสำหรับดูงานอื่นต่อ";
      return;
    }
    form.hidden = false;
    intro.textContent = "ข้อมูลและรูปเดิมอยู่ครบ เติมเฉพาะที่อยากแจ้งเพิ่มได้";
    setFields(pending?.extras || result.completion.extras, result.profile);
    lockForm(!!pending || busy);
    status.textContent = pending ? "มีรายการเดิมรอยืนยัน ข้อมูลถูกเก็บไว้ในแท็บนี้แล้ว" : "";
    if (pending) showRecovery("ตรวจและส่งรายการเดิมอีกครั้ง");
  }
  async function load() {
    const version = ++readVersion;
    retry.disabled = true;
    try {
      const result = await request("/data");
      if (version !== readVersion) return false;
      const operation = readState().operation;
      if (operation && !validOperation(operation)) throw Error("stored_operation_invalid");
      pending = operation || null;
      render(result);
      return true;
    } catch (error) {
      if (version !== readVersion) return false;
      if (!data) { heading.textContent = "เปิดข้อมูลยังไม่สำเร็จ"; body.hidden = true; intro.hidden = true; model.hidden = true; }
      status.textContent = safeError(error, !!pending);
      const terminal = [401, 403, 410].includes(error.status) || /missing_token|invalid_link|storage_unavailable/.test(error.message);
      showRecovery("ลองเปิดข้อมูลอีกครั้ง", !terminal);
      return false;
    } finally { retry.disabled = busy; }
  }
  function extrasFromForm() {
    const extras = {};
    for (const [name, max] of Object.entries(limits)) {
      const value = field(name).value.trim();
      if (value.length > max) { field(name).focus(); throw Error("field_too_long"); }
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) { field(name).focus(); throw Error("invalid_characters"); }
      extras[name] = name === "available_at" && value === displayTime ? originalTime : value;
    }
    return extras;
  }
  async function sendOperation(operation) {
    if (busy) return;
    busy = true;
    lockForm(true);
    retry.disabled = true;
    status.textContent = "กำลังบันทึกคำตอบ…";
    try {
      await request("/complete", { method: "POST", body: JSON.stringify(operation) });
      // Read back the authoritative outcome; a successful transport alone is not a saved UI state.
      await load();
    } catch (error) {
      if (error.status === 409 && await load() && completionState(data) !== "pending") return;
      status.textContent = safeError(error, true);
      showRecovery("ตรวจและส่งรายการเดิมอีกครั้ง", ![401, 403, 410].includes(error.status) && error.code !== "curated_completion_conflict");
    } finally {
      busy = false;
      lockForm(!!pending);
      retry.disabled = false;
    }
  }
  async function choose(consent) {
    if (busy || pending || !data || completionState(data) !== "pending") return;
    try {
      const extras = extrasFromForm();
      const operation = { operation_id: crypto.randomUUID(), future_matching_consent: consent, extras };
      saveOperation(operation);
      await sendOperation(operation);
    } catch (error) {
      status.textContent = error.message === "field_too_long" ? "ข้อความยาวเกินช่องที่กำหนด กรุณาย่อแล้วกดเลือกอีกครั้ง" : error.message === "invalid_characters" ? "มีอักขระที่บันทึกไม่ได้ กรุณาพิมพ์ข้อความในช่องนี้ใหม่" : safeError(error, !!pending);
      if (!pending) lockForm(false);
    }
  }
  form.addEventListener("submit", event => event.preventDefault());
  q('[data-continuation-choice="yes"]').addEventListener("click", () => choose(true));
  q('[data-continuation-choice="no"]').addEventListener("click", () => choose(false));
  existing.addEventListener("toggle", () => { q("[data-existing-symbol]").textContent = existing.open ? "−" : "+"; });
  retry.addEventListener("click", async () => {
    if (busy) return;
    if (await load() && pending && completionState(data) === "pending") await sendOperation(pending);
  });
  const bootstrap = window.__mmdCuratedBootstrap;
  if (!bootstrap || bootstrap.id !== id || bootstrap.error) {
    heading.textContent = "ลิงก์นี้เปิดข้อมูลไม่ได้";
    status.textContent = safeError(Error(bootstrap?.error || "missing_token"));
    showRecovery("", false);
    return;
  }
  load();
}
