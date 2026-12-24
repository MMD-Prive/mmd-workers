// Presentation only: what a visitor sees when Kenji cannot open the conversation yet.
const cdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
const logo = cdn + '6aec945d0a09b10a4799ebda_transparent-gold-white-240px.webp';
const heroMobile = cdn + '6af00f7040441227f49253cf_Kenji04%20Member%20NEXT%20LV%20Mobile%209x16.webp';
const heroDesktop = cdn + '6af00f6c543fc6f65ec870cc_Kenji04%20Member%20NEXT%20LV%20Desktop%2016x9.webp';
const account = '/member/liff?intent=status&amp;view=account';
const membership = 'https://mmdbkk.com/pay/membership';

const states = {
  verify: {
    title: 'ยืนยันบัญชีก่อน<br> แล้วคุยกันครับ',
    body: 'ผม Kenji ผู้ช่วย AI สำหรับสมาชิก MMD เมื่อยืนยันผ่าน LINE แล้ว ผมช่วยเช็กสถานะสมาชิก แนะนำขั้น&#8288;ตอนจอง และบอกวิธีต่ออายุได้ครับ',
    primary: ['ยืนยันผ่าน LINE', '/member/liff?intent=status'],
    secondary: ['ยังไม่เป็นสมาชิก ดูแพ็ก&#8288;เกจ', membership],
    note: 'ยืนยันเสร็จแล้ว กลับมาที่หน้านี้ได้เลยครับ',
  },
  access: {
    title: 'ผมยังเปิดบทสนทนา<br> ให้ไม่ได้ครับ',
    body: 'ยังไม่พบสิทธิ์สมาชิกที่ใช้งานได้กับ LINE นี้ ลองตรวจ&#8288;สอบบัญชีก่อนนะครับ ถ้ายังเข้าไม่ได้ ทัก MMD ทาง LINE ได้เลย',
    primary: ['ตรวจ&#8288;สอบบัญชีสมาชิก', account],
    secondary: ['คุยกับ MMD ทาง LINE', 'https://lin.ee/xRqsALs'],
  },
  unavailable: {
    title: 'ตอนนี้ผมยังตรวจ<br> บัญชีไม่ได้ครับ',
    body: 'ระบบอ่านข้อมูลสมาชิกไม่สำเร็จ รอสักครู่แล้วลองอีก&#8288;ครั้งนะครับ',
    primary: ['ลองอีก&#8288;ครั้ง', '/member/kenji'],
    secondary: ['ตรวจ&#8288;สอบบัญชีสมาชิก', account],
  },
};

export const lockedState = truth => truth.ok || truth.status === 403 ? 'access' : truth.status === 401 ? 'verify' : 'unavailable';

export const lockedCss = `
@font-face{font-family:"LINE Seed Sans TH";src:url("${cdn}6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("${cdn}6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:Canela;src:url("${cdn}6aa0f04650d5df1332b66adf_Canela-Regular-Trial.otf") format("opentype");font-weight:400;font-display:swap}
:root{color-scheme:dark;background:#101113}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;position:relative;isolation:isolate;color:#f6f2e9;background:#101113;font:17px/1.7 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif;-webkit-text-size-adjust:100%}
a{color:inherit;text-underline-offset:5px}
a:focus-visible{outline:2px solid #fff8ef;outline-offset:4px}
header{display:flex;align-items:center;justify-content:space-between;min-height:68px;padding:6px 20px}
header img{display:block;width:93px;height:40px}
header a{display:inline-flex;align-items:center;min-height:44px;font-size:15px;text-decoration:none}
picture{position:absolute;inset:0 0 auto;z-index:-1;height:min(108vw,60svh);overflow:hidden}
picture img{display:block;width:100%;height:100%;object-fit:cover;object-position:50% 6%}
picture::after{content:"";position:absolute;inset:0;background:linear-gradient(#101113b3,#10111300 22%,#10111300 52%,#101113 98%)}
main{width:100%;max-width:560px;margin:0 auto;padding:min(80vw,42svh) 20px max(28px,env(safe-area-inset-bottom))}
.name{margin:0;font:400 58px/1 Canela,Georgia,serif;letter-spacing:-.035em}
h1{margin:14px 0 0;font-size:25px;line-height:1.45;font-weight:700}
.body{margin:12px 0 0;max-width:34em;color:#ddd5ca}
nav{display:grid;gap:4px;margin-top:22px}
.primary{display:flex;align-items:center;justify-content:center;min-height:54px;padding:10px 24px;border-radius:12px;background:#8f1d35;color:#fff8ef;font-weight:700;text-decoration:none}
.primary:hover{background:#a21e39}
.secondary{display:flex;align-items:center;justify-content:center;min-height:48px;padding:6px 10px}
.note{margin:6px 0 0;font-size:15px;color:#c4bbb0;text-align:center}
@media(min-width:1000px){
header{padding:14px clamp(28px,5vw,72px)}header img{width:112px;height:48px}
picture{inset:0;height:auto}
picture img{object-position:100% 20%}
picture::after{background:linear-gradient(90deg,#101113 18%,#101113d9 40%,#10111300 66%),linear-gradient(#10111300 70%,#101113)}
main{margin:auto 0;padding:24px clamp(28px,5vw,72px) 96px;max-width:660px}
.name{font-size:clamp(84px,8vw,124px)}
h1{margin-top:22px;font-size:32px}h1 br{display:none}
.body{font-size:18px;max-width:29em}
nav{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:30px}
.note{text-align:left;margin-top:14px}
}
@media(max-width:999px) and (max-height:620px){picture{height:62svh}main{padding-top:30svh}.name{font-size:46px}}
`;

export function kenjiLockedPage(state) {
  const s = states[state];
  const link = (kind, [label, href]) => `<a class="${kind}" href="${href}">${label}</a>`;
  return `<!doctype html>
<html lang="th" data-mmd-app="2027">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#101113">
<title>ถาม Kenji · MMD Privé</title>
<style>${lockedCss}</style>
</head>
<body>
<header><a href="https://mmdbkk.com/" aria-label="MMD Privé หน้าแรก"><img src="${logo}" alt="MMD Privé" width="240" height="103"></a><a href="https://mmdbkk.com/">กลับหน้าแรก</a></header>
<picture><source media="(max-width:999px)" srcset="${heroMobile}"><img src="${heroDesktop}" alt="" fetchpriority="high"></picture>
<main>
<p class="name" lang="en">Kenji.</p>
<h1>${s.title}</h1>
<p class="body">${s.body}</p>
<nav aria-label="ขั้น&#8288;ตอนถัดไป">${link('primary', s.primary)}${link('secondary', s.secondary)}</nav>
${s.note ? `<p class="note">${s.note}</p>` : ''}
</main>
</body>
</html>`;
}
