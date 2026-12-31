// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/shared/payment-notification-outbox.mjs
var LEASE_MS = 5 * 6e4;
var MAX_AGE_MS = 23 * 36e5;
async function notificationDigest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/admin-worker/src/kenji-membership-qa.mjs
var isQaRef = (ref) => typeof ref === "string" && /^pay_qaonly_[0-9a-f]{16}$/.test(ref);

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/admin-worker/src/qa-entry.mjs
var MEMBERSHIP_REVIEW = "/v1/admin/kenji/control/messages/membership/review";
var response = (status, data) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
function requestGuard(request, actor) {
  if (actor.role !== "owner" || !actor.id || actor.id === "unknown") return response(403, { error: "owner_required" });
  if (request.method !== "POST" || request.headers.get("origin") !== new URL(request.url).origin || !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "") || !request.headers.get("Idempotency-Key")?.trim()) return response(403, { error: "invalid_request" });
}
function manualLedger(evidence, ledger) {
  const history = evidence.manual || "incomplete";
  const reason = ledger?.state === "owner_report" ? ledger.result === "MANUAL_UNKNOWN" ? "unknown" : "prior_attempt" : ledger?.state === "outbox" ? "outbox_hold" : history !== "clear" ? history : !ledger ? "qa_only" : ledger.state !== "empty" ? "ledger_unverified" : null;
  return { history, hold: reason !== null, reason };
}
function qaMessageLink(link) {
  if (!link) return void 0;
  const count = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
  const result = { state: "unverified" };
  if (count(link.kenji_replies)) result.kenji_replies = link.kenji_replies;
  if (link.state !== "matched" || !count(link.matched) || !link.matched || !count(link.kenji_replies) || !Number.isSafeInteger(link.observed_at) || !Array.isArray(link.references) || link.references.length !== Math.min(link.matched, 3) || !link.references.every((x) => typeof x === "string" && /^[a-f0-9]{12}$/.test(x))) return result;
  const tags = link.owner_tags;
  if (Array.isArray(tags?.seen) && tags.seen.every((x) => ["#Test", "#block", "#ban"].includes(x))) {
    result.owner_tags = {
      seen: tags.seen,
      complete: tags.complete === true,
      exclusion: tags.exclusion !== false || tags.seen.some((x) => x !== "#Test")
    };
  }
  return { ...result, state: "matched", matched: link.matched, references: link.references, observed_at: link.observed_at };
}
async function inspectQa(env, ref) {
  const locked2 = { mode: "isolated-qa", send_enabled: false, lock: "SEND_LOCKED" };
  const hold = () => response(409, { ...locked2, error: "qa_source_unavailable" });
  if (env.QA_STORAGE && env.QA_STORAGE === env.LINE_SLIP_EVIDENCE) return hold();
  const started = Date.now(), id = crypto.randomUUID();
  let data;
  try {
    data = await env.QA_MEMBERSHIP_REVIEW.inspectQa({ payment_ref: ref, read_id: id });
  } catch {
    return hold();
  }
  const now = Date.now();
  const fresh = (t) => Number.isSafeInteger(t) && t >= started && t <= now;
  if (data?.schema !== "mmd.qa.oa.review.v1" || data.lock !== locked2.lock || data.send_enabled !== false || data.scope !== await notificationDigest(JSON.stringify([id, ref])) || !fresh(data.checked_at) || now - started >= 3e4 || !["verified", "unverified"].includes(data.identity) || !["unverified", "excluded", "clear"].includes(data.tags) || !["unverified", "prior_attempt", "clear"].includes(data.history) || !["incomplete", "prior_attempt", "unknown", "clear"].includes(data.manual) || ![
    null,
    "owner_exclusion_observed",
    "owner_evidence_incomplete",
    "live_oa_evidence_unavailable",
    "oa_identity_unverified",
    "tags_unverified",
    "recipient_excluded",
    "prior_delivery_unresolved"
  ].includes(data.reason)) return hold();
  const message_link = qaMessageLink(data.message_link);
  const verified = data.identity === "verified";
  const tags = data.tags !== "unverified", history = data.history !== "unverified";
  const c = data.checks;
  const reason = data.tags === "excluded" ? "recipient_excluded" : !tags ? "tags_unverified" : data.history !== "clear" ? "prior_delivery_unresolved" : null;
  if (verified ? data.reason !== reason : !data.reason) return hold();
  if (verified && (message_link?.state !== "matched" || !message_link.owner_tags?.complete || message_link.owner_tags.exclusion || message_link.observed_at > now || now - message_link.observed_at >= 3e4 || !fresh(c?.contact_at)) || !verified && (tags || history) || tags && !fresh(c?.tags_at) || history && !fresh(c?.history_at) || data.history === "clear" !== (data.manual === "clear") || data.history === "unverified" !== (data.manual === "incomplete")) return hold();
  return response(200, {
    ...locked2,
    qa_fixture: "matched",
    identity: data.identity,
    tags: data.tags,
    history: data.history,
    checks: verified ? { contact_at: c.contact_at, tags_at: tags ? c.tags_at : null, history_at: history ? c.history_at : null } : void 0,
    reason: data.reason,
    message_link,
    manual_ledger: {
      ...manualLedger({ manual: data.manual }),
      outcome: verified && data.history === "prior_attempt"
        ? data.manual === "prior_attempt" && ["sent","failed"].includes(data.manual_outcome)
          ? data.manual_outcome : "unknown"
        : null
    }
  });
}
// Staging-only: the host must supply its existing authenticated Owner resolver.
// No caller-selected role, sender, write endpoint, production reader or approval.

export const PANEL = "/qa/kenji/membership";
const headers = {
  "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
};
const locked = { lock:"SEND_LOCKED", send_enabled:false };
const refuse = (status, error) => Response.json({ ...locked, error }, { status, headers });

function render() {
  function outcomeText(outcome) {
    if (outcome === "sent") return "ส่งสำเร็จตามที่เจ้าหน้าที่บันทึก · ไม่ยืนยันว่าลูกค้าได้รับ · ห้ามส่งซ้ำ";
    if (outcome === "failed") return "ส่งไม่สำเร็จ · ห้ามส่งซ้ำ";
    return "ไม่ทราบผล ห้ามส่งซ้ำ";
  }
  const form = document.querySelector("form");
  const result = document.querySelector("output");
  const button = form.querySelector("button");
  let busy = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const ref = form.elements.ref.value.trim();
    if (!/^pay_qaonly_[a-f0-9]{16}$/.test(ref)) {
      result.textContent = "รับเฉพาะรหัสทดสอบ QA"; return;
    }
    busy = button.disabled = form.elements.ref.disabled = true;
    result.textContent = "กำลังตรวจ…";
    try {
      const res = await fetch(form.dataset.review, {
        method: "POST", redirect: "error", credentials:"same-origin", cache:"no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({action:"inspect_qa", payment_ref:ref}),
      });
      const data = await res.json();
      if (!res.ok || data.lock !== "SEND_LOCKED" || data.send_enabled !== false ||
          data.mode !== "isolated-qa" || data.qa_fixture !== "matched" ||
          data.manual_ledger?.hold !== true || data.review || data.until) throw Error();
      const link = data.message_link;
      const tags = data.tags === "excluded" || link?.owner_tags?.exclusion
        ? "ห้ามติดต่อ" : data.tags === "clear" ? "ตรวจครบ ไม่พบข้อห้าม" : "หลักฐานไม่ครบ";
      const ledger = data.manual_ledger;
      let history = "หลักฐานไม่ครบ · ปิดการส่ง";
      if (data.identity === "verified" && data.history === "prior_attempt") {
        history = outcomeText(ledger.history === "prior_attempt" ? ledger.outcome : "unknown");
      } else if (data.identity === "verified" && data.history === "clear" &&
                 ledger.history === "clear" && ledger.outcome == null) {
        history = "ตรวจครบ ไม่พบการส่งมือ · ปิดการส่ง";
      }
      result.textContent = [
        "ผู้รับ: " + (data.identity === "verified" ? "ยืนยันแล้ว" : "ยังยืนยันไม่ได้"),
        "รหัสข้อความที่ตรงกัน: " + (link?.state === "matched" ? link.matched : "ตรวจไม่ได้"),
        "Spam / block / ban / รายชื่อห้ามติดต่อ: " + tags,
        "Kenji อัตโนมัติ (ไม่นับเป็นการส่งมือ): " + (link?.kenji_replies ?? "ตรวจไม่ได้"),
        "ประวัติส่งมือ: " + history,
      ].join("\n");
    } catch { result.textContent = "หลักฐานไม่ครบ · ปิดการส่ง"; }
    finally { busy = button.disabled = form.elements.ref.disabled = false; }
  };
  form.oninput = () => { result.textContent = ""; };

  // A separate, page-local exercise. Its references cannot pass isQaRef.
  // No form, storage, transport, or access to the reviewed payment_ref.
  const simulator = document.querySelector("#simulator");
  if (!simulator) return;
  const mockResult = simulator.querySelector("output");
  const choices = simulator.querySelectorAll("[data-case]");
  let simulation;
  function startCase() {
    simulation = {ref:"sim_" + crypto.randomUUID().slice(0, 8), outcome:null};
    simulator.querySelector("code").textContent = simulation.ref;
    mockResult.textContent = "เลือกหนึ่งผลต่อรายการจำลอง";
    for (const choice of choices) choice.disabled = false;
  }
  for (const choice of choices) {
    choice.onclick = () => {
      const value = choice.dataset.case;
      if (simulation.outcome !== null || !["sent","failed","unknown"].includes(value)) return;
      simulation.outcome = value;
      for (const option of choices) option.disabled = true;
      mockResult.textContent = "ผลจำลองเท่านั้น · " + outcomeText(simulation.outcome);
    };
  }
  simulator.querySelector("#new-case").onclick = startCase;
  startCase();
}

export async function ownerQaPanel(request, env) {
  const url = new URL(request.url);
  if (![PANEL, MEMBERSHIP_REVIEW].includes(url.pathname)) return null;
  if (env.QA_ENABLED !== "true" || env.LINE_KENJI_MODEL_ENABLED !== "false" ||
      env.KENJI_QA_LINE_ENABLED === "true" || env.QA_STORAGE || env.MEMBERSHIP_OA_EVIDENCE ||
      env.LINE_SLIP_EVIDENCE || url.search || url.protocol !== "https:") return refuse(403,"qa_only");
  // Internal adapter contract, not a public header. Absent on the current staging stub.
  let actor;
  try { actor = await env.QA_OWNER_SESSION?.authenticate(request); } catch {}
  if (actor?.role !== "owner" || typeof actor.id !== "string" || !actor.id.trim() ||
      actor.id.trim() === "unknown" || actor.authenticated !== true) return refuse(403,"owner_required");
  if (url.pathname === PANEL) {
    if (request.method !== "GET") return refuse(405,"get_only");
    const nonce = crypto.randomUUID();
    return new Response(`<!doctype html><html lang="th"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Kenji · Owner QA</title>
      <style nonce="${nonce}">body{background:#16181d;color:#fff5e5;font:17px/1.6 system-ui;max-width:35rem;margin:6vh auto;padding:1rem}
      input,button{display:block;box-sizing:border-box;width:100%;padding:.8rem;margin:.6rem 0;font:inherit;border-radius:.6rem}
      button{background:#ffe1ac;color:#231a0f;border:0;cursor:pointer}
      button:disabled{cursor:not-allowed;opacity:.55}output{display:block;white-space:pre-line}
      strong,code{color:#ffe1ac}section{border-top:1px solid #62616b;margin-top:2rem}
      h2{font-size:1.2rem}section div{display:flex;gap:.5rem;flex-wrap:wrap}
      section div button{flex:1 1 8rem}#new-case{background:none;border:1px solid;color:#ffe1ac}</style>
      <main><strong>SEND_LOCKED · Model OFF</strong><h1>ตรวจการแจ้งผลสมาชิก</h1>
      <p>Owner QA · @mmdprive · ตรวจอย่างเดียว ไม่บันทึกและไม่ส่ง LINE</p>
      <form data-review="${MEMBERSHIP_REVIEW}"><label>รหัสรายการทดสอบ
      <input name="ref" autocomplete="off" maxlength="27" required pattern="pay_qaonly_[a-f0-9]{16}"></label>
      <button disabled>ตรวจหลักฐาน QA</button></form><output role="status" aria-live="polite"></output>
      <section id="simulator" aria-labelledby="sim-title">
      <h2 id="sim-title">จำลองผลส่งมือ · ไม่ใช่ประวัติจริง</h2>
      <p>ทดลองเฉพาะหน้านี้ ไม่บันทึก ไม่ส่ง LINE และไม่เปลี่ยนผลตรวจด้านบน</p>
      รายการจำลอง <code></code>
      <div><button type="button" data-case="sent">ส่งสำเร็จ</button>
      <button type="button" data-case="failed">ส่งไม่สำเร็จ</button>
      <button type="button" data-case="unknown">ไม่ทราบผล</button></div>
      <output role="status" aria-live="polite"></output>
      <button type="button" id="new-case">เริ่มรายการจำลองใหม่</button>
      </section>
      </main><script nonce="${nonce}">(${render.toString()})();document.querySelector('button').disabled=false;</script></html>`, {
      headers:{ ...headers, "Content-Type":"text/html; charset=utf-8",
        "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'` } });
  }
  if (requestGuard(request, actor)) return refuse(403,"request_rejected");
  if (!request.body || Number(request.headers.get("Content-Length")) > 256) return refuse(400,"invalid_request");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(256);
  let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) { await reader.cancel(); return refuse(413,"too_large"); }
      bytes.set(value, length); length += value.length;
    }
    const body = JSON.parse(new TextDecoder().decode(bytes.subarray(0,length)));
    if (body?.action !== "inspect_qa" || !isQaRef(body.payment_ref) || Object.keys(body).length !== 2)
      return refuse(400,"inspect_qa_only");
    return await inspectQa({ QA_MEMBERSHIP_REVIEW:env.QA_MEMBERSHIP_REVIEW }, body.payment_ref);
  } catch { return refuse(409,"evidence_unavailable"); }
}
