const HERO_IMAGE = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ae76674a927a5ac110481a5_tart-public-cafe-hero-desktop-20261101.png";

// This homepage campaign has its own editorial treatment.
export function isTarTCasting(job) {
  return job.id === "JOB-20261128-DB176888EFA5" &&
    job.public.world === "public" &&
    job.public.listing_kind === "recruitment";
}

export const castingTitle = "เปิดรับ Pretty Boys / นักแสดงชาย / นายแบบชาย";

export function castingHero(cta, inlineForm = false) {
  return `<header class="casting-hero">
  <img class="casting-portrait" src="${HERO_IMAGE}" alt="TarT ในบรรยากาศคาเฟ่กรุงเทพ" fetchpriority="high" decoding="async">
  <div class="casting-intro">
    <p class="casting-kicker">MMD CASTING · BANGKOK</p>
    <h1>เปิดรับ Pretty Boys <span>นักแสดงชาย / นายแบบชาย</span></h1>
    <p>มือใหม่สมัครได้ครับ ถ้าพร้อมรับงานวันนี้ ระบุเวลาที่พร้อมได้เลย</p>
    <a class="casting-button" href="${cta}"${inlineForm ? " data-interest-cta" : ""}>${inlineForm ? "เริ่มกรอกใบสมัคร" : "ฝากโปรไฟล์และเวลาที่พร้อม"} <span aria-hidden="true">↗</span></a>
    <small>สมัครผ่านเว็บได้เลย</small>
  </div>
</header>`;
}

export function castingPage({ cta, content = "", inlineForm = false }) {
  return `<!doctype html>
<html lang="th" data-mmd-casting>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#651e2a">
<meta property="og:title" content="${castingTitle} · MMD">
<meta property="og:description" content="ฝากโปรไฟล์และระบุเวลาที่พร้อมรับงานกับ MMD">
<meta property="og:image" content="${HERO_IMAGE}">
<meta property="og:image:alt" content="TarT ในบรรยากาศคาเฟ่กรุงเทพ">
<title>${castingTitle} · MMD</title>
<style>${castingStyles}</style>
</head>
<body><main class="casting-main">
  <a class="casting-home" href="https://www.mmdbkk.com/">MMD PRIVÉ <span>กลับหน้าแรก</span></a>
  ${castingHero(cta, inlineForm)}
  ${content}
  <footer class="casting-contact">มีคำถามก่อนสมัคร? <a href="https://t.me/per_mmd" rel="noreferrer">คุยกับเปอร์ทาง Telegram</a></footer>
</main></body></html>`;
}

const castingStyles = `
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
:root{color-scheme:light;font-family:"LINE Seed Sans TH",system-ui,sans-serif;color:#291b1c;background:#f8f1e8}
*{box-sizing:border-box}
body{margin:0}
[hidden]{display:none!important}
.casting-main{width:min(1040px,100% - 28px);margin:auto;padding:0 0 max(36px,env(safe-area-inset-bottom))}
.casting-home{display:flex;justify-content:space-between;align-items:center;min-height:50px;color:#651e2a;text-decoration:none;font-weight:700;letter-spacing:.1em}
.casting-home span{font-size:13px;font-weight:400;letter-spacing:0}
.casting-contact{text-align:center;font-size:14px;color:#5d4e49;margin:16px 0 0}
.casting-contact a{display:inline-flex;align-items:center;min-height:44px;color:#651e2a;text-underline-offset:3px}
.casting-hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:stretch;overflow:hidden;border-radius:22px;background:#651e2a;color:#fffaf2}
.casting-portrait{width:100%;height:100%;min-width:0;min-height:0;object-fit:cover;object-position:65% center}
.casting-intro{align-self:center;padding:clamp(22px,4.5vw,54px)}
.casting-kicker{font-size:12px;font-weight:700;letter-spacing:.16em;color:#ffdfd1;margin:0 0 12px}
.casting-intro h1{margin:0;font-size:clamp(32px,4.5vw,57px);line-height:1.14;letter-spacing:-.02em}
.casting-intro h1 span{display:block;margin-top:7px;font-size:clamp(20px,2.6vw,32px);line-height:1.35;letter-spacing:0}
.casting-intro p:not(.casting-kicker){font-size:16px;line-height:1.6;margin:12px 0 14px;color:#fff0e8}
.casting-intro small{display:block;margin-top:8px;color:#ffe5dc}
.casting-button,.casting-form .primary{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:10px 16px;border:0;border-radius:10px;background:#fffaf2;color:#651e2a;font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}
.casting-form{scroll-margin-top:12px;max-width:740px;margin:24px auto 0;border:1px solid #e4d7c9;border-radius:20px;background:#fffcf8;padding:clamp(16px,4vw,36px)}
.casting-form h2{color:#651e2a;font-size:clamp(24px,4vw,34px);line-height:1.3;margin:0 0 5px}
.casting-form p{font-size:14px;line-height:1.6;margin:7px 0;color:#5d4e49}
.casting-form fieldset{min-width:0;margin:17px 0 0;padding:12px 0 4px;border:0;border-top:1px solid #e8dbd0}
.casting-form legend{padding:0 9px 0 0;font-weight:700;font-size:17px;color:#651e2a}
.casting-form label{display:grid;min-width:0;gap:5px;margin:5px 0 10px;font-size:15px;font-weight:700}
.casting-form input:not([type=checkbox]),.casting-form select{box-sizing:border-box;display:block;width:100%;min-width:0;min-height:46px;border:1px solid #c6b5a7;border-radius:8px;padding:9px 10px;background:#fff;color:#291b1c;font:inherit;font-size:16px}
.casting-form :is(.jd-contact,.jd-support){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
.casting-form .jd-photos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.casting-form :is(.jd-slot,.jd-bulk){position:relative;overflow:hidden;border:1px solid;border-radius:8px}
.casting-form .jd-photos .jd-slot{aspect-ratio:1;display:grid;place-items:center}
.casting-form .jd-photos img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.casting-form :is(.jd-slot,.jd-bulk) input{position:absolute;inset:0;opacity:0;cursor:pointer}
.casting-form .jd-support :is(img,video){width:100%;max-height:150px;object-fit:contain}
.casting-form .jd-bulk{min-height:46px;justify-content:center}
.casting-form button:disabled{opacity:.65;cursor:default}
.casting-main > .back{display:block;max-width:740px;margin:12px auto;color:#651e2a}
.casting-form .jd-slot,.casting-form .jd-bulk{border-color:#c6b5a7;background:#faf3ec;text-align:center}
.casting-form .jd-slot:focus-within,.casting-form .jd-bulk:focus-within,:focus-visible{outline:2px solid #ac675e;outline-offset:3px}
.casting-form :is(.jd-slot,.jd-bulk) input{height:100%;padding:0}
.casting-form .jd-photos .jd-slot{margin:0}
.casting-form .jd-bulk{display:flex;align-items:center;margin:9px 0}
.casting-form .jd-support .jd-slot{min-height:56px;padding:8px}
.casting-form .casting-consent{display:flex;align-items:flex-start;gap:9px;margin:17px 0 10px;font-weight:400;line-height:1.55}
.casting-form .casting-consent input{margin:3px 0 0;min-height:0;width:19px;height:19px;flex:none;accent-color:#651e2a}
.casting-form .primary{width:100%;background:#651e2a;color:#fffaf2;margin-top:12px}
.casting-form [data-short-status]{font-weight:700}
.casting-form .back{display:inline-block;margin-top:16px;color:#651e2a}
.casting-form .casting-details{margin:18px 0;color:#5d4e49}
.casting-form .casting-details summary{cursor:pointer;font-weight:700;color:#651e2a}
@media(max-width:640px){
  .casting-hero{grid-template-columns:1fr;border-radius:16px}
  .casting-portrait{height:auto;aspect-ratio:16/8;object-position:center 41%}
  .casting-intro{padding:17px 18px 20px}
  .casting-button{width:100%}
  .casting-form{margin-top:16px}
}
@media(max-width:360px){.casting-form .jd-contact{grid-template-columns:1fr}}
`;
