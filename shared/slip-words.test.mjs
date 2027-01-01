import assert from "node:assert/strict";
import test from "node:test";
import { saysPayout, slipStages } from "./slip-words.mjs";

test("จอง is the deposit and จบ is the balance", () => {
  for (const text of ["จอง", "ค่าจอง", "โอนจองแล้วครับ", "จองงาน", "จอง Sample 3000", "มัดจำ", "deposit", "สวัสดีครับ\nจอง 3000"]) assert.deepEqual(slipStages(text), ["deposit"], text);
  for (const text of ["จบ", "ค่าจบ", "ยอดจบ 7000", "โอนจบครับ", "จบงาน", "จบ Sample", "ยอดคงเหลือ", "final payment"]) assert.deepEqual(slipStages(text), ["final"], text);
  assert.deepEqual(slipStages("ค่าจอง + ค่าจบ"), ["deposit", "final"]);
});

test("ordinary talk is not a payment", () => {
  for (const text of ["", null, "จองโรงแรมแล้วครับ", "ขอจองคิววันศุกร์", "จองได้ไหมครับ", "จอง วันศุกร์ได้ไหม", "เงินจองโรงแรม", "จบการศึกษาแล้ว", "เรียนจบแล้วครับ", "จบงานแล้วครับ ขอบคุณ", "โอนแล้วครับ", "สมัครสมาชิก"]) assert.deepEqual(slipStages(text), [], String(text));
});

test("money out is only read when the model is named as the receiver", () => {
  for (const text of ["จ่ายโมเดล", "จ่ายให้นายแบบ 9000", "จ่ายค่าตัวโมเดล", "payout"]) assert.equal(saysPayout(text), true, text);
  for (const text of ["จ่ายแล้วครับ", "จ่ายมัดจำ", "ค่าตัวเท่าไหร่", ""]) assert.equal(saysPayout(text), false, text);
});
