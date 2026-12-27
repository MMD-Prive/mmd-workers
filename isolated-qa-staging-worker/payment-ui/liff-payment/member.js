"use strict";

const status = document.querySelector("#status");
const membership = document.querySelector("#membership");
const paymentCenter = document.querySelector("#payment-center");
const offer = document.querySelector("#offer");
const retry = document.querySelector("#retry");
const signIn = document.querySelector("#sign-in");
const preview = document.querySelector("#payment-preview");
const method = document.querySelector("#method");
const slip = document.querySelector("#slip");
const track = document.querySelector("#track");
const previewStatus = document.querySelector("#preview-status");
const states = { active: "ใช้งานอยู่", grace: "อยู่ในระยะผ่อนผัน", expired: "หมดอายุ", restricted: "จำกัดการเข้าถึง" };

async function get(path) {
  const response = await fetch(path, {
    credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Object.assign(new Error("Member read failed"), { status: response.status });
  const result = await response.json();
  if (!result || typeof result !== "object" || result.ok === false) throw new Error("Invalid member response");
  return result;
}

function row(target, label, value) {
  if (!value) return;
  const item = document.createElement("div");
  item.className = "receipt-line";
  const key = document.createElement("span");
  const text = document.createElement("strong");
  key.textContent = label;
  text.textContent = value;
  item.append(key, text);
  target.append(item);
}

function formatDate(value) {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format(date)
    : null;
}

async function load() {
  status.textContent = "กำลังตรวจสอบบัญชีสมาชิกครับ";
  retry.hidden = signIn.hidden = membership.hidden = offer.hidden = true;
  paymentCenter.hidden = true;
  preview.hidden = true;
  preview.open = false;
  method.value = "";
  slip.disabled = track.disabled = true;
  previewStatus.textContent = "";
  membership.replaceChildren();
  offer.replaceChildren();
  try {
    const data = await get("/qa/sigil-member/membership");
    if (data.state === "none") {
      status.textContent = "ยังไม่มีแพ็กเกจ SĪGIL";
      return;
    }
    if (data.simulated === true) row(membership, "ข้อมูล QA", "แพ็กเกจทดสอบ");
    row(membership, "ประเภทสมาชิก", data.tier);
    row(membership, "สถานะ", states[data.state]);
    row(membership, "ใช้ได้ถึง", formatDate(data.expiresAt) ?? "ยังไม่มีวันที่ยืนยัน");
    membership.hidden = paymentCenter.hidden = false;
    status.textContent = "ยืนยันเซสชันสมาชิกแล้วครับ";
    const renewal = await get("/qa/sigil-member/renewal-offer");
    if (renewal.available) {
      row(offer, "ข้อเสนอต่ออายุ", renewal.package);
      row(offer, "ยอดจากระบบ", new Intl.NumberFormat("th-TH", { style: "currency", currency: "THB" }).format(renewal.amount));
      row(offer, "ใช้ได้ถึงหลังต่ออายุ", formatDate(renewal.expiresAt));
      offer.hidden = preview.hidden = false; if (offer.dataset?.renewalEntry === "1") preview.open = true;
    } else {
      status.textContent = "ยืนยันสมาชิกแล้วครับ หากต้องการต่ออายุ ให้เปอร์ช่วยตรวจรายการใน LINE";
    }
  } catch (error) {
    if (error.status === 401) {
      paymentCenter.hidden = membership.hidden = offer.hidden = true;
      status.textContent = "กรุณายืนยันบัญชีผ่าน LINE อีกครั้งครับ";
      signIn.hidden = false;
    } else if (error.status === 403) {
      paymentCenter.hidden = membership.hidden = offer.hidden = true;
      status.textContent = "ระบบยังไม่ยืนยันสิทธิ์ SĪGIL สำหรับบัญชีนี้ครับ";
    } else {
      status.textContent = membership.hidden
        ? "ยังตรวจสอบสถานะสมาชิกไม่ได้ครับ"
        : "ยืนยันสมาชิกแล้วครับ แต่ยังอ่านข้อเสนอต่ออายุไม่ได้";
      retry.hidden = false;
    }
  }
}

if (location.origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev") {
  method.addEventListener("change", () => {
    slip.disabled = !method.value;
    track.disabled = true;
    previewStatus.textContent = "";
  });
  slip.addEventListener("click", () => {
    slip.disabled = true;
    track.disabled = false;
    previewStatus.textContent = "รับสลิปตัวอย่างแล้ว";
  });
  track.addEventListener("click", () => { previewStatus.textContent = "สถานะตัวอย่าง · รอตรวจสลิป"; });
  retry.addEventListener("click", load);
  load();
}
