import { FIRST_CONTACT_API } from "../../shared/first-contact.mjs";

const LOGO = "https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-i18n@7878bbf8cc03232ab5321e96c558328243821fe8/assets/brand/mmd-2027-champagne-gold.svg";
const SDK = "https://static.line-scdn.net/liff/edge/2/sdk.js";
const browserJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

export function renderFirstContact({ nonce, liffId, handoff, budgets }) {
  return `<!doctype html>
<html lang="th">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>เริ่มต้นกับ MMD Privé</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link nonce="${nonce}" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap">
<style nonce="${nonce}">
  :root{color-scheme:light;font:16px/1.55 "Inter","Noto Sans Thai",system-ui,sans-serif;background:#f7f2ea;color:#292322}
  *{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;padding:clamp(18px,5vw,54px) 14px 36px}
  main{max-width:540px;margin:auto;background:#fffdf8;border:1px solid #ded5c6;border-radius:19px;padding:clamp(19px,5vw,36px)}
  header{display:flex;align-items:center;gap:12px;padding-bottom:17px;margin-bottom:19px;border-bottom:1px solid #ded5c6;font-weight:650}
  header img{width:52px;height:28px;object-fit:contain;object-position:left center;filter:brightness(0) opacity(.86)}
  h1,h2,p{margin:0}h1{font-size:clamp(1.55rem,6vw,2rem);line-height:1.3;margin:4px 0 7px}h2{font-size:1.35rem;margin-bottom:7px}
  p{color:#5c514e}.step{color:#702737;font-size:.88rem;font-weight:700}.notice{font-size:.9rem}
  form{display:grid;gap:15px;margin-top:20px}label,legend{font-weight:650}label:not(.choice){display:grid;gap:5px}
  input:not([type=radio]){width:100%;min-width:0;min-height:48px;border:1px solid #a89c8b;border-radius:9px;padding:8px 10px;background:white;color:#292322;font:inherit}
  fieldset{border:0;padding:0;margin:0;min-width:0}legend{margin-bottom:7px}.choices{display:flex;flex-wrap:wrap;gap:8px}
  .choice{display:flex;align-items:center;min-height:44px;gap:5px;padding:5px 9px;border:1px solid #a89c8b;border-radius:9px;font-weight:550;cursor:pointer}
  .choice:has(:checked){border-color:#702737;background:#f7e9ec;color:#702737}.choice input{margin:0;accent-color:#702737;inline-size:16px;block-size:16px}
  button{min-height:48px;width:100%;border:1px solid #702737;border-radius:9px;background:#702737;color:white;padding:9px 12px;font:inherit;font-weight:700;cursor:pointer}
  button:disabled{cursor:wait;opacity:.72}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #87562b;outline-offset:2px}
  nav{display:grid;gap:8px}nav a{display:grid;align-items:center;min-height:48px;padding:8px 12px;border:1px solid #702737;border-radius:9px;color:#702737;font-weight:700}
  .spaced{margin-top:18px}#message{min-height:1.55em;margin-top:9px;color:#702737}
</style>
<main>
  <header><img src="${LOGO}" alt="" width="52" height="28">MMD Privé Bangkok</header>
  <section id="contact">
    <p class="step">ขั้นที่ 1 จาก 2</p>
    <h1>เริ่มต้นกับ MMD</h1>
    <p>ฝากข้อมูลสำหรับติดต่อกลับได้เลยครับ</p>
    <form id="contact-form" hidden>
      <label>ชื่อที่ให้เราเรียก<input name="name" autocomplete="name" maxlength="100" required></label>
      <label>อีเมล<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
      <label>เบอร์โทร<input name="phone" type="tel" autocomplete="tel" maxlength="40" required></label>
      <p class="notice">เราใช้ข้อมูลนี้เพื่อติดต่อกลับและช่วยคัดนายแบบตามความต้องการของคุณ</p>
      <button type="submit">บันทึกแล้วไปต่อ</button>
    </form>
    <button id="connect" class="spaced" type="button" hidden>เริ่มต้นด้วย LINE</button>
  </section>
  <section id="preferences" hidden>
    <p class="step">ขั้นที่ 2 จาก 2</p>
    <h2 id="preferences-title" tabindex="-1">บอกสเปกที่คุณชอบ</h2>
    <p>บันทึกข้อมูลติดต่อแล้วครับ</p>
    <form id="preferences-form">
      <fieldset><legend>สนใจบริการแบบไหน</legend><div class="choices">
        <label class="choice"><input type="radio" name="world" value="public" required>Public</label>
        <label class="choice"><input type="radio" name="world" value="private">Private</label>
      </div></fieldset>
      <fieldset><legend>ความชอบของคุณในการเลือกนายแบบ</legend><div class="choices">
        <label class="choice"><input type="radio" name="model_preference" value="straight" required>Straight</label>
        <label class="choice"><input type="radio" name="model_preference" value="gay">Gay</label>
        <label class="choice"><input type="radio" name="model_preference" value="both">ทั้งคู่</label>
      </div></fieldset>
      <label>รูปร่างที่ชอบ<input name="body_type" placeholder="เช่น สมส่วน หรือ ไม่จำกัด" maxlength="120" required></label>
      <label>สีผิวที่ชอบ<input name="skin_tone" placeholder="เช่น ผิวแทน หรือ ไม่จำกัด" maxlength="120" required></label>
      <fieldset><legend>งบสูงสุดต่อครั้ง</legend>
        <p id="budget-hint" class="notice">เลือก Public หรือ Private เพื่อดูตัวเลือกงบ</p>
        <div id="budget-choices" class="choices"></div>
      </fieldset>
      <button type="submit">บันทึกความชอบ</button>
    </form>
  </section>
  <section id="complete" hidden>
    <h2 id="complete-title" tabindex="-1">บันทึกเรียบร้อย</h2>
    <p>เราได้รับข้อมูลติดต่อและความชอบของคุณแล้วครับ</p>
    <nav id="public-links" aria-label="ดูนายแบบและจอง" class="spaced" hidden>
      <a href="/profiles#profiles-audience-female" target="_blank" rel="noopener noreferrer">ดูโปรไฟล์นายแบบ</a>
      <a href="/booking" target="_blank" rel="noopener noreferrer">ไปหน้าจอง</a>
    </nav>
    <button id="return-to-line" class="spaced" type="button" hidden>กลับไปที่ LINE</button>
  </section>
  <p id="message" role="status" aria-live="polite">กำลังเชื่อมบัญชี LINE…</p>
</main>
<script nonce="${nonce}" src="${SDK}"></script>
<script nonce="${nonce}">
  const config = ${browserJson({ api: FIRST_CONTACT_API, liffId, handoff, budgets })};
  const byId = (value) => document.getElementById(value);
  const message = byId("message");
  const connect = byId("connect");
  const contact = byId("contact-form");
  const preferences = byId("preferences-form");
  const budgetChoices = byId("budget-choices");
  const sdk = window.liff;
  let initialized = false;

  async function start(interactive = false) {
    connect.disabled = true;
    message.textContent = "กำลังเชื่อมบัญชี LINE…";
    try {
      if (!initialized) {
        await sdk.init({ liffId: config.liffId });
        initialized = true;
      }
      if (sdk.getIDToken()) {
        contact.hidden = false;
        connect.hidden = true;
        message.textContent = "";
      } else if (interactive && !sdk.isInClient() && !sdk.isLoggedIn()) {
        const target = new URL("/member/liff?intent=first-contact", location.origin);
        if (config.handoff) target.searchParams.set("handoff", config.handoff);
        sdk.login({ redirectUri: target.href });
      } else {
        connect.hidden = false;
        message.textContent = interactive ? "กรุณาเปิดหน้านี้จาก LINE OA ของ MMD อีกครั้งครับ" : "";
      }
    } catch {
      connect.hidden = false;
      message.textContent = "เชื่อม LINE ไม่สำเร็จ กรุณาลองอีกครั้งครับ";
    } finally {
      connect.disabled = false;
    }
  }

  function addBudget(amount, index) {
    const label = document.createElement("label");
    label.className = "choice";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "budget";
    radio.value = amount;
    radio.required = index === 0;
    const display = amount === "100000_plus" ? "100,000+" : Number(amount).toLocaleString("en-US");
    label.append(radio, "฿" + display);
    budgetChoices.append(label);
  }

  preferences.addEventListener("change", (event) => {
    if (event.target.name !== "world") return;
    budgetChoices.replaceChildren();
    config.budgets[event.target.value].forEach(addBudget);
    byId("budget-hint").hidden = true;
  });

  async function save(event, stage) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = "กำลังบันทึก…";
    try {
      const idToken = sdk.getIDToken();
      if (!idToken) {
        message.textContent = "กรุณาเปิดลิงก์จาก LINE อีกครั้งเพื่อยืนยันบัญชีครับ";
        return;
      }
      const response = await fetch(config.api, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(new FormData(form)), stage, id_token: idToken,
          ...(stage === "contact" && config.handoff ? { handoff: config.handoff } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        message.textContent = result.code === "PREVIEW_LINK_EXPIRED"
          ? "ลิงก์จาก Telegram หมดอายุ กรุณากลับไปเลือกในแชตส่วนตัวกับ HYPE อีกครั้งครับ"
          : response.status === 401
          ? "เซสชัน LINE หมดอายุ กรุณาเปิดลิงก์จาก LINE อีกครั้งครับ"
          : response.status === 400 ? "กรุณาตรวจข้อมูลที่กรอกแล้วลองอีกครั้งครับ"
          : "บันทึกยังไม่สำเร็จ กรุณาลองอีกครั้งครับ";
        return;
      }
      message.textContent = "";
      if (stage === "contact") {
        byId("contact").hidden = true;
        byId("preferences").hidden = false;
        byId("preferences-title").focus();
      } else {
        byId("preferences").hidden = true;
        byId("complete").hidden = false;
        byId("public-links").hidden = result.show_public_links !== true;
        byId("return-to-line").hidden = !sdk.isInClient();
        byId("complete-title").focus();
      }
    } catch {
      message.textContent = "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้งครับ";
    } finally {
      button.disabled = false;
    }
  }

  connect.addEventListener("click", () => start(true));
  contact.addEventListener("submit", (event) => save(event, "contact"));
  preferences.addEventListener("submit", (event) => save(event, "preferences"));
  byId("return-to-line").addEventListener("click", () => sdk.closeWindow());
  void start();
</script>
</html>`;
}
