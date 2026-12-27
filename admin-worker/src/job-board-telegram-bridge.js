const AUTHORITY_PATH = "/__internal/telegram-identity-bind";
const START = /^jbt_[A-Za-z0-9_-]{43}$/;
const TELEGRAM_ID = /^[1-9][0-9]{4,19}$/;
const REC = /^rec[A-Za-z0-9]{14,24}$/;

function json(value, status = 200) { return Response.json(value, { status, headers: { "cache-control": "no-store, private" } }); }
function safeUsername(value) { const name = String(value || "").replace(/^@/, ""); return /^[A-Za-z0-9_]{3,64}$/.test(name) ? name : ""; }

// Narrow extensions of the existing Telegram binding authority. The applicant
// branch verifies a notification channel only and never writes a Model record.
export async function handleJobBoardTelegramBridge(request, env, input, { readModel } = {}) {
  const url = new URL(request.url), caller = request.headers.get("x-mmd-service-binding");
  if (request.method !== "POST" || url.hostname !== "admin-worker.internal" || url.pathname !== AUTHORITY_PATH) {
    return json({ ok: false, error: "internal_only" }, 403);
  }
  if (input?.operation === "job_application_line" && caller === "public-access-worker") {
    const auth=String(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY || "").trim();
    const {job_id,application_ref,connect_url,model_record_id,line_user_id}=input;
    if (!auth || !env.EVENTS_WORKER?.fetch || !/^JOB-\d{8}-[A-F0-9]{12}$/.test(job_id) ||
        !/^APP-\d{8}-[A-F0-9]{12}$/.test(application_ref) ||
        !/^https:\/\/t\.me\/[a-zA-Z0-9_]{5,64}\?start=jbt_[a-zA-Z0-9_-]{43}$/.test(connect_url))
      return json({ok:false},400);
    try {
      let uid=line_user_id;
      if (model_record_id) {
        if (!/^rec[A-Za-z0-9]{14,24}$/.test(model_record_id)) return json({ok:false},409);
        const lookup=await readModel(model_record_id),fields=lookup?.record?.fields;
        const bound=String(fields?.[env.AT_MODELS__LINE_USER_ID || "line_user_id"] || "").trim();
        if (!lookup?.ok || lookup.record?.id!==model_record_id || String(fields?.status||fields?.Status||"").toLowerCase()!=="active" ||
            (uid && uid!==bound)) return json({ok:false},409);
        uid=bound;
      }
      if (typeof uid!=="string" || !/^U[0-9a-f]{32}$/i.test(uid)) return json({ok:false},409);
      const reply=await env.EVENTS_WORKER.fetch(new Request("https://events-worker.internal/__internal/model/job-board/line",{
        method:"POST",headers:{"content-type":"application/json","x-internal-token":auth,"x-mmd-service-caller":"admin-worker"},
        body:JSON.stringify({kind:"application_invite",job_id,application_ref,connect_url,verified_line:uid}),signal:AbortSignal.timeout(10000)}));
      const data=await reply.json();
      if (reply.ok && data.ok===true && data.status==="sent") return json({ok:true});
    } catch { /* The applicant still has the on-page Telegram action. */ }
    return json({ok:false},502);
  }
  if (input?.operation === "job_board_telegram_ready" && caller === "public-access-worker") {
    if (!env.TELEGRAM_ROUTER?.fetch) return json({ ok: false, error: "telegram_verification_unavailable" }, 503);
    try {
      const response = await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker/health", { signal: AbortSignal.timeout(5000) }));
      const result = await response.json().catch(() => null), marker = result?.job_board_telegram_contact;
      if (!response.ok || result?.ok !== true || result.worker !== "telegram" || marker?.schema !== "mmd_job_board_telegram_contact_v1" || marker.ready !== true) {
        return json({ ok: false, error: "telegram_verification_unavailable" }, 503);
      }
      return json({ ok: true, ready: true, schema: marker.schema });
    } catch { return json({ ok: false, error: "telegram_verification_unavailable" }, 503); }
  }
  if (input?.operation === "job_board_model_contact" && caller === "public-access-worker") {
    if (!REC.test(input.model_record_id || "")) return json({ ok: false, error: "model_record_id_invalid" }, 400);
    if (typeof readModel !== "function") return json({ ok: false, error: "model_lookup_unavailable" }, 503);
    try {
      const result = await readModel(input.model_record_id);
      if (!result?.ok || result.record?.id !== input.model_record_id) return json({ ok: false, error: "model_lookup_unavailable" }, 503);
      const fields = result.record.fields || {};
      if (String(fields.status || fields.Status || "").toLowerCase() !== "active") return json({ ok: false, error: "model_not_active" }, 403);
      const id = String(fields.telegram_user_id || "").trim(), verifiedAt = String(fields.telegram_verified_at || "");
      if (String(fields.telegram_verification_status || "").toLowerCase() !== "verified" || !TELEGRAM_ID.test(id) || !Number.isFinite(Date.parse(verifiedAt))) {
        return json({ ok: true, telegram_verified: false });
      }
      return json({ ok: true, telegram_verified: true, telegram_user_id: id,
        telegram_username: safeUsername(fields.telegram_username), verified_at: verifiedAt });
    } catch { return json({ ok: false, error: "model_lookup_unavailable" }, 503); }
  }
  if (input?.operation !== "consume_job_board_contact" || caller !== "telegram-worker") {
    return json({ ok: false, error: "operation_not_allowed" }, 403);
  }
  if (!START.test(input.start_arg || "") || !TELEGRAM_ID.test(input.telegram_user_id || "") ||
      input.chat_type !== "private" || input.is_bot !== false || input.telegram_chat_id !== input.telegram_user_id) {
    return json({ ok: false, error: "telegram_contact_proof_invalid" }, 400);
  }
  if (!env.PUBLIC_JOB_BOARD_WORKER?.fetch) return json({ ok: false, error: "telegram_verification_unavailable" }, 503);
  try {
    const response = await env.PUBLIC_JOB_BOARD_WORKER.fetch(new Request("https://public-job-board.internal/__internal/job-board/telegram/consume", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "admin-worker" },
      body: JSON.stringify({ start_arg: input.start_arg, telegram_user_id: input.telegram_user_id,
        telegram_username: safeUsername(input.telegram_username), telegram_chat_id: input.telegram_chat_id, chat_type: "private", is_bot: false }),
      signal: AbortSignal.timeout(10000),
    }));
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true || result.telegram_verified !== true || !["verified", "already_verified"].includes(result.state)) {
      return json({ ok: false, error: /^[a-z_]+$/.test(result?.error || "") ? result.error : "telegram_verification_unavailable" },
        response.status >= 400 ? response.status : 502);
    }
    const notifyTeam = result.newly_verified === true && result.state === "verified" &&
      /^JOB-[A-Za-z0-9_-]{3,90}$/.test(result.job_id || "") && /^APP-[A-Za-z0-9_-]{3,90}$/.test(result.application_ref || "");
    const per = String(env.PRICING_REVIEW_TELEGRAM_PER_ID || "").trim();
    if (notifyTeam && TELEGRAM_ID.test(per) && per !== input.telegram_user_id && env.TELEGRAM_ROUTER?.fetch && env.AUTH_SERVICE_ADMIN_TO_TELEGRAM) {
      // A private owner reminder is independent of the original team notice and the applicant receipt.
      try {
        await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker/telegram/internal/send",{
          method:"POST",headers:{"content-type":"application/json","x-internal-token":env.AUTH_SERVICE_ADMIN_TO_TELEGRAM},
          body:JSON.stringify({chat_id:per,disable_web_page_preview:true,
            text:"เปอร์ครับ · Model เชื่อม Telegram แล้ว\n"+result.job_id+" · "+result.application_ref+
              "\nตรวจผลและเลือกส่งซ้ำได้ที่ Job Board\nhttps://mmdbkk.com/internal/admin/jobs/job-board?job_id="+result.job_id+"&application_ref="+result.application_ref}),
          signal:AbortSignal.timeout(3000)
        }));
      } catch { /* Do not fail a verified Start when the owner cannot be reached. */ }
    }
    return json({ ok: true, state: result.state, telegram_verified: true, newly_verified: result.newly_verified === true,
      ...(notifyTeam ? { job_id:result.job_id, application_ref:result.application_ref } : {}) });
  } catch { return json({ ok: false, error: "telegram_verification_unavailable" }, 503); }
}
