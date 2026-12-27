// Bundled TH snapshot of MMD-Prive/mmd-i18n:
// assets/i18n/pages/my-mmd-blackcard-payment.th.json (no separate language engine).
import { blackcardDurationYears } from './blackcard-policy.mjs';

export const BLACKCARD_PAYMENT_TH = Object.freeze({
  title:'Black Card ของคุณ', back:'กลับ MY MMD', get subtitle() { return `ค่าสมาชิก 35,000 บาท / ${blackcardDurationYears()} ปี · ไม่ใช่เครดิตค่าจองหรือค่าบริการ`; },
  login:'เข้า LINE เพื่อชำระเงิน', loginNote:'ยืนยันตัวตนผ่าน LINE แล้วกลับมารายการเดิมได้ครับ',
  start:'เริ่มรายการ Black Card', retry:'ลองอีกครั้ง', refresh:'อัปเดตสถานะ', submit:'ส่งหลักฐานและเลือก Companion',
  choose:'เลือก Companion ของคุณ', save:'บันทึกตัวเลือก', saved:'บันทึกตัวเลือกแล้ว',
  preference:'เลือกผู้ดูแลไว้ได้ระหว่างรอตรวจยอด การเลือกยังไม่เปิดสิทธิ์สมาชิกครับ',
  ready:'ชำระตามยอดที่แสดง แล้วส่งหลักฐานด้านล่างได้เลยครับ',
  pending:'รับหลักฐานแล้ว · รอตรวจยอด เลือก Companion ต่อได้เลยครับ',
  verified:'ตรวจยอดแล้ว · เลือก Companion ได้ครับ การเปิดสิทธิ์สมาชิกจะแจ้งในบัญชีอีกครั้ง',
  closed:'รายการนี้ปิดแล้ว กรุณาติดต่อ MMD เพื่อตรวจสอบครับ',
  error:'ยังทำรายการไม่สำเร็จครับ ลองอีกครั้งได้ รายการเดิมยังอยู่',
  loading:'กำลังตรวจรายการ', uploading:'กำลังส่งหลักฐาน', saving:'กำลังบันทึกตัวเลือก',
  slip:'หลักฐานการชำระ', fileNote:'JPG, PNG, WEBP หรือ PDF ไม่เกิน 10 MB',
  account:'โอนเข้าบัญชี', numberHidden:'เลขบัญชีและเลข PromptPay ซ่อนไว้ · ใช้ QR หรือ PayPal', qr:'สแกนชำระ', paypal:'ชำระผ่าน PayPal', paypalNote:'เปิด PayPal ในหน้าใหม่ แล้วกลับมา MY MMD เพื่อส่งหลักฐาน การกดลิงก์อย่างเดียวไม่ยืนยันการชำระเงิน', companionNote:'Companion คือ Personal Main ผู้ดูแล ไม่ใช่ Travel Model สำหรับจองงาน',
});
