const cdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
const curatedLogo = cdn + '6aec945d0a09b10a4799ebda_transparent-gold-white-240px.webp';
const privateLogo = cdn + '6aec9538faadf68fb64e70eb_SIGIL%20Logo%202027.webp';
const heroMobile = cdn + '6af00f7040441227f49253cf_Kenji04%20Member%20NEXT%20LV%20Mobile%209x16.webp';
const heroDesktop = cdn + '6af00f6c543fc6f65ec870cc_Kenji04%20Member%20NEXT%20LV%20Desktop%2016x9.webp';
const avatar = cdn + '6af00f73a5e7765e6ebdb688_Kenji04%20Member%20NEXT%20LV%20Chat%20Avatar.webp';

export function kenjiPage(world, thread) {
  const privateLane = world === 'private';
  const lane = privateLane ? 'Private' : 'Curated';
  const logo = privateLane ? privateLogo : curatedLogo;
  const brand = privateLane ? 'SĪGIL' : 'MMD Privé';
  return `<!doctype html>
<html lang="th" data-mmd-app="2027" data-mmd-world="${privateLane ? 'sigil' : 'public'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>ถาม Kenji · ${lane}</title>
  <link rel="stylesheet" href="/member/kenji/skin.css">
</head>
<body class="${world}" data-thread="${thread}">
  <main class="kenji-next">
    <header class="kenji-top">
      <div class="kenji-brand">
        <img src="${logo}" alt="${brand}">
        <span>${lane.toUpperCase()}</span>
      </div>
      <a href="/my-mmd/">กลับ Home ↗</a>
    </header>
    <div class="kenji-workspace">
      <section class="kenji-hero" aria-labelledby="kenji-heading">
        <picture>
          <source media="(max-width: 920px)" srcset="${heroMobile}">
          <img src="${heroDesktop}" alt="Kenji ในห้องรับรอง ${brand}" fetchpriority="high" decoding="async">
        </picture>
        <div class="kenji-hero-copy">
          <span class="kenji-eyebrow">${privateLane ? 'SĪGIL PRIVATE CONCIERGE' : 'MMD MEMBER CONCIERGE'}</span>
          <div class="kenji-title" aria-hidden="true">Kenji.</div>
          <h1 id="kenji-heading">ถาม Kenji</h1>
        </div>
      </section>
      <section class="kenji-chat" aria-labelledby="kenji-chat-heading">
        <div class="kenji-chat-head">
          <img src="${avatar}" alt="" width="36" height="36" decoding="async">
          <h2 id="kenji-chat-heading">Kenji</h2>
        </div>
        <section aria-label="บทสนทนา" role="log" aria-live="polite"></section>
        <form>
          <label for="question">คำถามของคุณ</label>
          <input id="question" name="question" placeholder="พิมพ์คำถามถึง Kenji" required maxlength="800" autocomplete="off">
          <button>ส่งคำถาม</button>
        </form>
        <p role="status"></p>
        <a data-login href="/member/liff?intent=status" target="_blank" rel="noopener" hidden>ยืนยัน LINE แล้วกลับมาถามอีกครั้ง</a>
      </section>
    </div>
  </main>
  <script type="module" src="/member/kenji/client.js"></script>
</body>
</html>`;
}

export const kenjiCss = `
@font-face {
  font-family: "LINE Seed Sans TH";
  src: url("${cdn}6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}
@font-face {
  font-family: "LINE Seed Sans TH";
  src: url("${cdn}6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");
  font-weight: 700;
  font-display: swap;
}
@font-face {
  font-family: Canela;
  src: url("${cdn}6aa0f04650d5df1332b66adf_Canela-Regular-Trial.otf") format("opentype");
  font-weight: 400;
  font-display: swap;
}
@font-face {
  font-family: Inter;
  src: url("${cdn}6aaf094cbae381fe8aed58b5_Inter_18pt-SemiBold.ttf") format("truetype");
  font-weight: 600;
  font-display: swap;
}
:root { color-scheme: dark; background: #101113; }
* { box-sizing: border-box; }
body {
  margin: 0;
  color: #f6f2e9;
  font: 16px/1.6 "LINE Seed Sans TH", system-ui, sans-serif;
}
.kenji-next {
  --panel: #191a1d;
  --border: #49413e;
  --gold: #d3bc93;
  --button: #a21e39;
  max-width: 1440px;
  margin-inline: auto;
  padding: 0 clamp(14px, 3vw, 40px) 32px;
}
.kenji-next a { color: var(--gold); }
.kenji-next :focus-visible { outline: 2px solid #ffe0a2; outline-offset: 3px; }
.kenji-top, .kenji-brand, .kenji-chat-head { display: flex; align-items: center; gap: 10px; }
.kenji-top { justify-content: space-between; min-height: 68px; }
.kenji-top a { display: inline-flex; align-items: center; min-height: 44px; }
.kenji-brand img { width: 86px; height: 32px; object-fit: contain; }
.kenji-brand span, .kenji-eyebrow {
  color: var(--gold);
  font: 600 10px/1.5 Inter, system-ui, sans-serif;
  letter-spacing: .13em;
}
.kenji-workspace { display: grid; gap: 16px; }
.kenji-hero, .kenji-chat {
  overflow: hidden;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--panel);
}
.kenji-hero { display: flex; align-items: end; min-height: clamp(168px, 42vw, 285px); position: relative; isolation: isolate; }
.kenji-hero picture, .kenji-hero picture img, .kenji-hero::after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.kenji-hero picture img { object-fit: cover; object-position: 65% 20%; }
.kenji-hero::after {
  content: "";
  background: linear-gradient(90deg, #101113f0, #101113b0 40%, #1011131a 90%);
}
.kenji-hero-copy { position: relative; z-index: 1; padding: clamp(16px, 4vw, 44px); }
.kenji-title { font: 400 clamp(54px, 13vw, 100px)/.95 Canela, Georgia, serif; letter-spacing: -.045em; }
.kenji-next h1 { font-size: 16px; margin: 8px 0 0; }
.kenji-chat { padding: clamp(14px, 3vw, 24px); }
.kenji-chat-head img { border: 1px solid var(--gold); border-radius: 50%; object-fit: cover; }
.kenji-chat-head h2 { margin: 0; font-size: 16px; }
.kenji-chat [role=log]:not(:empty) { display: grid; gap: 8px; margin-top: 16px; }
.kenji-chat [role=log] p {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #27282a;
  overflow-wrap: anywhere;
}
.kenji-chat [role=log] p:nth-of-type(odd) { background: #4d2233; }
.kenji-chat [role=log] a { display: inline-flex; align-items: center; min-height: 44px; }
.kenji-chat form { margin-top: 16px; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.kenji-chat label { grid-column: 1 / -1; font-weight: 700; }
.kenji-chat input, .kenji-chat button {
  min-height: 48px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  color: #f6f2e9;
  background: #242428;
  font: inherit;
}
.kenji-chat input { min-width: 0; width: 100%; }
.kenji-chat input::placeholder { color: #cbc3b9; }
.kenji-chat button { background: var(--button); font-weight: 700; cursor: pointer; }
.kenji-chat button:disabled { opacity: .7; cursor: wait; }
.kenji-chat [role=status] { margin: 8px 0 0; color: var(--gold); overflow-wrap: anywhere; }
.kenji-chat [role=status]:empty { margin: 0; }
@media (min-width: 921px) {
  .kenji-workspace { grid-template-columns: minmax(0, .96fr) minmax(0, 1.04fr); gap: 20px; }
  .kenji-hero { min-height: clamp(460px, 72vh, 760px); }
  .kenji-hero picture img { object-position: center; }
  .kenji-brand img { width: 104px; }
}
@media (max-width: 375px) {
  .kenji-chat form { grid-template-columns: minmax(0, 1fr); }
}
`;
