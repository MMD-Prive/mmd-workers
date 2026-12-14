// The index invokes this only after the existing webhook secret check. Keep the
// new applicant proof separate from canonical bind_ Model/Member identity flows.
// The sender is injected so a narrow production overlay reuses the live router.
export async function handleJobBoardTelegramStart({ update, message, chatId, startArg }, env, sendTelegramMessage) {
  const telegramUserId = String(message?.from?.id ?? ""), telegramChatId = String(chatId ?? "");
  const resultBase = { handled: true, flow: "job_board_telegram_contact" };
  if (!String(env.TELEGRAM_WEBHOOK_SECRET_TOKEN || "").trim()) {
    return { ...resultBase, ok: false, code_status: "webhook_verification_unavailable" };
  }
  if (!update?.message || update.message !== message || message.chat?.type !== "private" || message.from?.is_bot !== false ||
      !/^[1-9][0-9]{4,19}$/.test(telegramUserId) || telegramChatId !== telegramUserId || String(message.chat?.id ?? "") !== telegramChatId ||
      !/^jbt_[A-Za-z0-9_-]{43}$/.test(String(startArg || ""))) {
    return { ...resultBase, ok: false, code_status: "telegram_private_user_required" };
  }
  if (!env.TELEGRAM_BIND_AUTHORITY?.fetch) return { ...resultBase, ok: false, code_status: "bind_authority_unavailable" };
  let result;
  try {
    const response = await env.TELEGRAM_BIND_AUTHORITY.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
      body: JSON.stringify({ operation: "consume_job_board_contact", start_arg: startArg,
        telegram_user_id: telegramUserId, telegram_username: String(message.from?.username || ""),
        telegram_chat_id: telegramChatId, chat_type: "private", is_bot: false }),
      signal: AbortSignal.timeout(15000),
    }));
    result = await response.json().catch(() => null);
    if (!response.ok) result = { ok: false, error: result?.error };
  } catch { result = null; }
  const verified = result?.ok === true && result.telegram_verified === true && ["verified", "already_verified"].includes(result.state);
  if (verified && result.newly_verified !== true) return { ...resultBase, ok: true, code_status: "already_verified" };
  const text = verified
    ? "ยืนยันช่องทาง Telegram สำหรับรับแจ้งผลประกาศนี้แล้วครับ\nกลับไปหน้าเว็บเดิมที่ส่งงาน แล้วกด ‘ตรวจสถานะ Telegram’ ได้เลย\nรูปและข้อมูลที่ส่งไว้ยังอยู่ครบ"
    : result?.error === "telegram_verification_expired" || result?.error === "telegram_verification_superseded"
      ? "ลิงก์ยืนยัน Telegram หมดอายุแล้วครับ กลับไปหน้าเว็บเดิมที่ส่งงานเพื่อขอลิงก์ใหม่ได้เลย"
      : result?.error === "telegram_contact_already_verified" || result?.error === "telegram_contact_conflict"
        ? "ประกาศนี้ยืนยันช่องทางรับแจ้งผลไว้แล้วครับ ระบบจะไม่เปลี่ยนบัญชีเดิมอัตโนมัติ"
        : "ยังยืนยันช่องทาง Telegram ไม่สำเร็จครับ กลับไปหน้าเว็บเดิมที่ส่งงาน แล้วลองตรวจสถานะอีกครั้งได้เลย";
  const telegram = await sendTelegramMessage({ chat_id: telegramChatId, text, disable_web_page_preview: true }, env);
  return { ...resultBase, ok: verified, code_status: verified ? "verified" : /^[a-z_]+$/.test(result?.error || "") ? result.error : "verification_unavailable",
    telegram: { ok: telegram?.ok === true } };
}
