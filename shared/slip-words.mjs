// What people write next to a slip: จอง = deposit, จบ = the balance paid on meeting, จ่ายโมเดล = money out.
// Words are a hint for the reviewer. They never pick a job, a customer or a payment status.
// A bare จอง / จบ counts only at the start of a line, so "จองโรงแรม" and "จบการศึกษา" stay ordinary talk.
const MONEY = "(?:ค่า|เงิน|ยอด|โอน|จ่าย|ชำระ|สลิป)\\s*";
const bare = word => `^[ \\t]*${word}(?:งาน)?(?![ก-๙])(?!.*(?:ไหม|มั้ย|ได้|\\?))`;
const WORDS = [
  ["deposit", new RegExp(`มัดจำ|\\bdeposit\\b|${MONEY}จอง(?!\\s*(?:โรงแรม|ห้อง|โต๊ะ|ตั๋ว|ที่พัก|ร้าน|รถ))|${bare("จอง")}`, "im")],
  ["final", new RegExp(`ยอดคงเหลือ|\\bfinal\\b|\\bbalance\\b|${MONEY}จบ(?!การ)|${bare("จบ")}`, "im")],
  ["full", /เต็มจำนวน|\bfull\b/i],
];
const PAYOUT = /จ่าย\s*(?:ค่าตัว|เงิน|ให้)?\s*(?:โมเดล|นายแบบ)|\bpayout\b/i;

// Every job stage named in the text. Two stages mean the words do not decide.
export const slipStages = value => WORDS.filter(([, words]) => words.test(String(value ?? ""))).map(([stage]) => stage);
export const saysPayout = value => PAYOUT.test(String(value ?? ""));
