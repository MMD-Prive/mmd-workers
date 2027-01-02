import {assets} from './pr23-art.mjs';
import {curatedKenjiHero, privateKenjiHero} from './kenji-concierge-art.mjs';

export function kenjiPage(world) {
  const privateLane = world === 'private';
  const lane = privateLane ? 'Private' : 'Curated';
  const logo = assets[privateLane ? 'brand/sigil-2027.webp' : 'brand/mmd-2027.webp'];
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ถาม Kenji · ${lane}</title><link rel="stylesheet" href="/qa/kenji-chat/skin.css"></head>
<body class="${world}"><main><header><img src="${logo}" alt="${privateLane?'SĪGIL':'MMD Privé'}"><a href="/my-mmd/entry">กลับ Home ↗</a></header>
<section class="intro"><div class="intro-copy"><small>${lane.toUpperCase()} · CONCIERGE</small><h1>ถาม Kenji</h1><p class="hero-subheadline">บริการของ Kenji</p><p>พิมพ์เรื่องที่อยากให้ผมช่วยดูแลได้เลยครับ</p></div><img src="${privateLane ? privateKenjiHero : curatedKenjiHero}" alt="Kenji"></section>
<small>QA · ข้อมูลทดสอบ</small> <a href="https://liff.line.me/2012247942-w3oDpgpB/?intent=status" rel="noreferrer">เปิด MY MMD ใน LINE QA ↗</a><section aria-label="บทสนทนา" role="log" aria-live="polite"></section>
<form><label for="question">คำถามของคุณ · QA</label><input id="question" name="question" placeholder="พิมพ์คำถามถึง Kenji" required maxlength="800" autocomplete="off"><button>ส่งคำถาม</button></form>
<p role="status"></p><a data-login href="/member/liff" target="_blank" rel="noopener" hidden>ยืนยัน LINE QA แล้วกลับมาถามอีกครั้ง</a>
</main><script type="module" src="/qa/kenji-chat/client.js"></script></body></html>`;
}

export const kenjiCss = `
@font-face{font-family:Manrope;src:url(${assets['assets/manrope-latin.woff2']})}
@font-face{font-family:Thai;src:url(${assets['assets/noto-thai-thai.woff2']})}
*{box-sizing:border-box}body{--ink:#231f1a;--bg:#f7f0e8;--panel:#fffaf3;--line:#cdbda9;--accent:#72572f;--button:#302a22;--button-text:#fffaf0;margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Manrope,Thai,sans-serif}
body.private{--ink:#e9e4d7;--bg:#0c0d0e;--panel:#191a19;--line:#44413a;--accent:#cbb88d;--button:#d6c39a;--button-text:#141411}
main{max-width:460px;margin:auto;padding:0 22px 36px}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}
header{height:70px}header img{width:54px;height:50px;object-fit:contain}a{color:var(--accent);font-size:14px}header a{padding:10px 0}
.intro{position:relative;isolation:isolate;display:grid;align-items:end;min-height:365px;padding:20px;margin-top:12px;overflow:hidden;background:#241d19;color:#fffaf1}
.intro img,.intro::before{position:absolute;inset:0;width:100%;height:100%}
.intro img{z-index:-2;object-fit:cover;object-position:center top}
.intro::before{content:"";z-index:-1;background:linear-gradient(0deg,#160f0cf7,#160f0caa 38%,transparent 78%)}
.intro-copy p{font-size:14px;line-height:1.5;margin:5px 0}
.intro-copy .hero-subheadline{font-weight:650}
.intro-copy small{color:#ead1a2}small{font-size:10px;letter-spacing:.15em;color:var(--accent)}h1{font:500 36px/1.25 Georgia,Thai,serif;margin:8px 0}
[role=log]:not(:empty){padding-top:16px}[role=log] p{margin:0 0 8px;background:var(--panel);padding:10px 14px;border-inline-start:2px solid var(--accent);overflow-wrap:anywhere}[role=log] p:nth-child(odd){background:transparent;border-inline-start-color:var(--line)}
form{margin-top:20px}label{font-weight:600}input,button{display:block;width:100%;border-radius:6px;font:inherit;padding:11px 14px}input{margin:7px 0 10px;background:var(--panel);color:var(--ink);border:1px solid var(--line)}button{background:var(--button);color:var(--button-text);border:0;font-weight:700;cursor:pointer}button:disabled{opacity:.7}[role=status]{color:var(--accent);overflow-wrap:anywhere;font-size:12px}
@media (max-width: 480px) {
  body { font-size: 17px; line-height: 1.6; }
  main { width: 100%; max-width: none; margin: 0; padding: 0 16px 32px; }
  header a { display: inline-flex; align-items: center; min-height: 48px; font-size: 16px; }
  .intro small { font-size: 12px; }
  button, input { min-height: 48px; font-size: 17px; }
  [data-recent] { margin-block: 16px 0; min-height: 52px; }
  [data-recent-result] p { margin: 0; padding: 12px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  [role=status] { font-size: 15px; }
}
`;
