// Notify only after entitlement materialization. Payment outcomes stay authoritative
// when Telegram is unavailable; the existing lifecycle scan retries reconciliation.
export async function notifyProtectedRoomChange(env, caller, lineId) {
  const token = caller === "admin" ? env.AUTH_SERVICE_STUDIO_TO_TELEGRAM : env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM;
  if (!env.TELEGRAM_ROUTER?.fetch || !token || !/^U[0-9a-f]{32}$/i.test(lineId || "")) return;
  try {
    const response = await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker.internal/__internal/hype/protected-rooms", {
      method: "POST", headers: { "content-type": "application/json", "x-hype-room-secret": token },
      body: JSON.stringify({ operation: "entitlement_changed", caller, lineId }),
      signal: AbortSignal.timeout(3500),
    }));
    if (!response.ok) console.warn({ event: "protected_room_recheck_deferred", caller });
  } catch {
    console.warn({ event: "protected_room_recheck_deferred", caller });
  }
}
