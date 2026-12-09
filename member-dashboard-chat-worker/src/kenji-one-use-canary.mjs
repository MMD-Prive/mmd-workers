// Only set this variable for an explicitly approved one-account round.
// Its absolute deadline also identifies the round in durable storage.
export function readOneUseCanary(env, now = Date.now()) {
  const value = env.LINE_KENJI_ONE_USE_CANARY_DEADLINE;
  if (value === undefined) return null;
  const deadline = Date.parse(value);
  if (!Number.isSafeInteger(deadline) || new Date(deadline).toISOString() !== value ||
      deadline <= now || deadline - now > 300_000) return 0;
  return deadline;
}

// Standard text pricing for gpt-5.4-mini: $0.75 / $4.50 per million.
// Limit the entire serialized request to 16 KiB, budget 32k input tokens
// including framing, and retain max_output_tokens=320 (includes reasoning).
// At 100 THB/USD and 2x headroom this is under 6 THB for a single call.
export const ONE_USE_CANARY_MODEL = "gpt-5.4-mini";
export const ONE_USE_CANARY_REQUEST_BYTES = 16_384;
