// Last-day membership offer for people arriving from ads. Stops by itself at midnight Bangkok time.
const START = Date.parse('2026-12-31T00:00:00+07:00');
const END = Date.parse('2027-01-01T00:00:00+07:00');
const page = 'https://www.mmdbkk.com/promotion/6-years-care-back';
const topic = /สมัคร|สมาชิก|premium|พรีเมี[ยี่]*ม|standard|สแตนดาร์ด|แพ็?[กคจ]+เกจ|โปร(?!ไฟล์|แกรม|ด)|ต่ออายุ|โฆษณา|จากแอด|membership|promo(?!te)|renew/;
const ask = /สนใจ|อยาก|ขอ|ต้องการ|สอบถาม|ไง|อย่างไร|เท่าไ|เท่าไร|กี่|ไหม|มั้ย|อะไร|บ้าง|รายละเอียด|ราคา|เห็น|วันไหน|เมื่อไ|วันนี้|คืนนี้|วันสุดท้าย|how|price|interested|join|detail/;
const bare = /^(?:สมัคร|สมัครสมาชิก(?:ใหม่)?|ต่ออายุ(?:สมาชิก)?|โปร(?:โมชั่น|โมชัน|เดือนนี้|สมาชิก)?|promotion|promo|premium|พรีเมี[ยี่]*ม|standard|สแตนดาร์ด|membership|renew)$/;
// One person's money, rights, account problems, jobs and refusals stay with the owner or the existing flow.
const skip = /https?:|www\.|สลิป|โอน.*แล้ว|จ่าย.*แล้ว|ชำระ.*แล้ว|แล้ว|คืนเงิน|refund|ยกเลิก|ของ(?:ผม|ฉัน|หนู|เรา|พี่)|สิทธิ์|หมดอายุ|ไม่สนใจ|ไม่ต่อ|ไม่ได้|ไม่ขึ้น|ไม่เข้า|not|งาน|จอง|นายแบบ|น้อง|โมเดล|model|นวด|คิว|job|vip|black|บัตรดำ|red\s*card|elite|guest|telegram|กลุ่ม|ร้องเรียน/;
const renewAsk = /^(?:จะ|ขอ|อยาก|ต้องการ)?ต่อ(?:อายุ)?(?:สมาชิก)?(?:premium|standard|พรีเมี[ยี่]*ม|สแตนดาร์ด|2,?500|1,?000|บาท)*(?:เลย|ค่ะ)?$|(?:care[_-]*back|แคร์แบ็?[คก]).*(?:ต่อ|ไง|อะไร|ไหม|สมัคร|เท่าไ)/;
const pay = /^(?:ต้อง)?(?:โอน|จ่าย|ชำระ)(?:เงิน)?(?:ยังไง|อย่างไร|ที่ไหน|ทางไหน|ช่องทางไหน)(?:ได้บ้าง)?$|^ขอ(?:เลข(?:ที่)?)?บัญชี(?:หน่อย)?$|^ขอqr(?:code)?(?:หน่อย)?$/;
const TH = `สวัสดีครับ 🖤 โปรวันสุดท้าย ถึง 23:59 น. คืนนี้ครับ

สมัครใหม่
• Premium 2,999 บาท ได้ 2 ปี + 180 วัน
• Standard 1,199 บาท ได้ 1 ปี + 180 วัน
สมัครและส่งสลิปที่นี่ครับ → ${page}#cb-signup

ต่ออายุ
• Premium 2,500 บาท ได้ 2 ปี + 90 วัน (ปีที่ 2 สำหรับผู้ที่ยังไม่เคยรับสิทธิ์ 1+1)
• Standard 1,000 บาท ได้ 1 ปี + 180 วัน
ต่ออายุที่นี่ครับ → ${page}

ถ้าเปอร์แจ้งข้อเสนอให้ไว้แล้ว ใช้ตามที่เปอร์แจ้งได้เลยครับ อยากถามอะไรเพิ่ม พิมพ์ไว้ได้เลย เดี๋ยวเปอร์มาตอบครับ`;
const RENEW = `ต่ออายุได้เลยครับ 🖤 โปรถึง 23:59 น. คืนนี้

• Premium 2,500 บาท ได้ 2 ปี + 90 วัน (ปีที่ 2 สำหรับผู้ที่ยังไม่เคยรับสิทธิ์ 1+1)
• Standard 1,000 บาท ได้ 1 ปี + 180 วัน

ชำระและส่งสลิปที่นี่ครับ → ${page}

ถ้าเปอร์แจ้งข้อเสนอให้ไว้แล้ว ใช้ตามที่เปอร์แจ้งได้เลยครับ ติดตรงไหนพิมพ์ไว้ได้เลย เดี๋ยวเปอร์มาตอบครับ`;
const EN = `Hello 🖤 Today is the last day of our offer, until 23:59 tonight (Bangkok time).

New members
• Premium 2,999 THB: 2 years + 180 days
• Standard 1,199 THB: 1 year + 180 days
Join and send your slip here → ${page}#cb-signup

Renewals
• Premium 2,500 THB: 2 years + 90 days (second year if you have not used the 1+1 offer)
• Standard 1,000 THB: 1 year + 180 days
Renew here → ${page}

If Per has already made you an offer, please use that one. Any questions, leave them here and Per will reply.`;
const PAY = `ถ้าเป็นค่าสมาชิก เลือกแพ็กเกจในหน้านี้ แล้วทำตามช่องทางชำระและส่งสลิปในหน้าเดียวกันได้เลยครับ
สมัครใหม่ → ${page}#cb-signup
ต่ออายุ → ${page}

ถ้าเป็นค่าจองงาน รอเปอร์แจ้งยอดก่อนโอนนะครับ หากโอนแล้วไม่ต้องโอนซ้ำครับ`;

export function lastDayOfferReply(event, env, now, continuity, reported = false) {
  if (!(now >= START && now < END) || reported || continuity?.available !== true || continuity.matrix?.handoff_required) return null;
  if (env?.KENJI_LINE_REPLY_CATEGORY_MODE !== 'approved_qa_promo' || ![true, 'true'].includes(env.KENJI_LINE_APPROVED_PROMO_ENABLED)) return null;
  if (event?.type !== 'message' || event.source?.type !== 'user' || event.message?.type !== 'text' || typeof event.message.text !== 'string') return null;
  const raw = event.message.text.normalize('NFKC').replace(/[\u200B\uFEFF]/g, '').replace(/\u0e4d\u0e32/g, 'ำ').trim().toLowerCase();
  if (!raw || raw.length > 80 || skip.test(raw)) return null;
  const value = raw.replace(/[\s?!.]+/g, '').replace(/(?:หน่อย)?(?:นะครับ|นะคะ|ครับผม|ครับ|คับ|ค้าบ|คร้าบ|ค่ะ|คะ)$/, '');
  const text = pay.test(value) ? PAY : renewAsk.test(value) ? (/สมัคร|ใหม่/.test(value) ? TH : RENEW) : bare.test(value) || (topic.test(value) && ask.test(value)) ? (/ต่ออายุ/.test(value) ? RENEW : /[ก-๙]/.test(raw) || /^(?:premium|standard|promotion|promo)$/.test(value) ? TH : EN) : '';
  return text ? {text, intent: 'approved_promotion', reply_source: 'last_day_offer', model_attempted: false} : null;
}

// From today, anything outside these topics waits for Per. No guessing.
export const onlyClearTopics = now => now >= START;
