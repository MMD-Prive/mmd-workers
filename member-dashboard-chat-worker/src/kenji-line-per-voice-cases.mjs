const IMAGE_CLARIFICATION = "รูปนี้อยากให้เปอร์ช่วยดูว่าเป็นน้องคนไหน หรือช่วยติดต่อให้ครับ?";
const PER_REVIEW_REPLY = "เดี๋ยวเปอร์ขอดูเรื่องนี้ให้ก่อนนะครับ";

export function isKenjiPerVoiceDecision(decision) {
  if (decision?.reply_source === "per_voice_adult_review") {
    return decision.text === PER_REVIEW_REPLY && decision.handoff_required === true;
  }
  return decision?.reply_source === "per_voice_image_clarification" &&
    decision.text === IMAGE_CLARIFICATION;
}

export function isKenjiAdultReviewEvent(event = {}) {
  if (event.type !== "message" || event.source?.type !== "user" || event.message?.type !== "text") return false;
  const text = String(event.message.text || "").normalize("NFKC").replace(/[\u200B\uFEFF]/g, "");
  return /(?:^|[^\d])18\s*\+(?!\d)/u.test(text);
}

export function isKenjiPerVoiceEvent(event = {}, now = Date.now()) {
  const stamp = event.timestamp;
  return event.type === "message" && event.source?.type === "user" &&
    /^U[0-9a-f]{32}$/i.test(event.source.userId || "") &&
    event.mode === "active" && event.deliveryContext?.isRedelivery !== true &&
    typeof event.replyToken === "string" && Boolean(event.replyToken.trim()) &&
    Number.isSafeInteger(stamp) && stamp >= now - 300_000 && stamp <= now + 60_000;
}

export function kenjiPerVoiceCaseDecision(event, { generalImage = false } = {}) {
  if (!isKenjiPerVoiceEvent(event)) return null;
  if (isKenjiAdultReviewEvent(event)) {
    return { text: PER_REVIEW_REPLY, reply_source: "per_voice_adult_review", handoff_required: true };
  }
  if (generalImage && event.message?.type === "image" && /^[A-Za-z0-9_-]{1,100}$/.test(event.message.id || "")) {
    return { text: IMAGE_CLARIFICATION, reply_source: "per_voice_image_clarification" };
  }
  return null;
}
