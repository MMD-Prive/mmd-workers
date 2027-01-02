// Navigation only. Catalog visibility remains enforced by the destination.
export async function discovery(message, previous, scope) {
  if (!scope) return null;
  const value = message.trim();
  const choices = {topic:'model-choice',signature:await scope.sign('topic/model-choice')};
  const pending = previous?.topic === choices.topic && previous.signature === choices.signature;
  const catalog = /\bcatalog(?:ue)?s?\b|แค[ตท]ต?[าะ]ล็อ[กค]/iu.test(value);
  const request = /หาตามสเป[กค]|หา(?:คน|โมเดล|นายแบบ)?(?:ใหม่)?(?:ให้|ตามสเป[กค])|ฝากคำขอหาโมเดล/u.test(value);
  const recent = /ดู(?:คน|โมเดล|นายแบบ)?ที่เพิ่งเพิ่ม|ดูคนใหม่/u.test(value);
  const ambiguous = /\bnew\s*models?\b|มี(?:คน|โมเดล|นายแบบ)ใหม่|ขอดู(?:คน|โมเดล|นายแบบ)ใหม่/iu.test(value);
  if(request || (pending && /^(?:ให้หา|สเป[กค]|ชอบ|อยากได้|สูง\s*\d|ขอคน)/u.test(value)))return {reply:'ผมเปิดแบบฟอร์มหาโมเดลใหม่ให้ครับ ตรวจสเปกก่อนส่งได้เลย',context:{topic:'open-sourcing'}};
  if(ambiguous && !recent)return {reply:'อยากดูคนที่เพิ่งเพิ่ม หรือให้ผมหาตามสเปกครับ?',context:choices};
  if(catalog || (pending && recent))return {reply:recent?'ตอนนี้ยังไม่มีรายการเรียงตามวันที่เพิ่มที่ยืนยันได้ครับ ดูแคตตาล็อกตามสิทธิ์ได้ที่ปุ่มด้านล่างครับ':'ผมเปิดแคตตาล็อกตามสิทธิ์ให้ครับ',context:{topic:recent?'offer-catalog':'open-catalog',lane:scope.lane}};
  return null;
}
