// Private Renew22 scene 07 only. Reuse Kenji QA after the Dec 31 campaign.
// Pure transformation of the live entry module. No network, quote or payment changes.
export function applyRenewalLayout(source) {
  const css = `/* Private membership renewal only. Keep the title in the negative space. */
main.private[data-mode="renew"] #art .hero.s7{
  aspect-ratio:1.91;min-height:158px;container-type:inline-size;
  background:#0b090a;align-items:center;padding:18px 5%;
}
#art .s7.hito-renewal>img{width:94%;left:auto;object-position:50% 6%}
#art .s7.hito-renewal::before{
  background:linear-gradient(90deg,#0b090a 6%,transparent 23%),linear-gradient(0deg,#0b0e1059,transparent 27%);
}
main.private[data-mode="renew"] #art .s7 .hero-title{max-width:55%}
main.private[data-mode="renew"] #art .s7 small{color:var(--accent);margin-bottom:9px}
main.private[data-mode="renew"] #art .s7 h3{
  font-size:min(5.75vw,31px);font-size:min(6.95cqw,31px);-webkit-text-size-adjust:100%;text-size-adjust:100%;
  text-wrap:initial;overflow-wrap:normal;line-height:1.14
}
main.private[data-mode="renew"][data-step="7"] { background: #090d0e; }
main.private[data-mode="renew"][data-step="7"] #art .logo-line { margin: 5px 20px 11px; }
main.private[data-mode="renew"][data-step="7"] #art .hero.s7 { margin: 0 16px; width: calc(100% - 32px); min-height: 160px; aspect-ratio: 2.15; border-radius: 18px; }
main.private[data-mode="renew"][data-step="7"] #art .s7 .hero-title { max-width: 53%; }
main.private[data-mode="renew"][data-step="7"] #art .s7 h3 { font-size: 28px; line-height: 1.08; }
main.private[data-mode="renew"][data-step="7"] .screen-body { padding: 16px 20px 16px !important; }
main.private[data-mode="renew"][data-step="7"] .screen-body h3 { font-size: 25px !important; line-height: 1.2; margin: 0 0 10px !important; }
main.private[data-mode="renew"][data-step="7"] #signup-status { line-height: 1.55; margin: 0 0 12px; font-size: 14px; }
main.private[data-mode="renew"][data-step="7"] #signup-plans { display: flex; flex-direction: column; gap: 8px; }
main.private[data-mode="renew"][data-step="7"] #signup-plans button { margin: 0 !important; min-height: 44px; border-radius: 14px !important; font-size: 16px !important; }

main.private[data-mode="renew"][data-step="7"] .renewal-guide { margin-bottom: 16px; text-align:left; }
main.private[data-mode="renew"][data-step="7"] .rule-label { font-size: 12px; color:#b5afa1; margin-bottom:8px; }
main.private[data-mode="renew"][data-step="7"] .tier-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
main.private[data-mode="renew"][data-step="7"] .tier { padding: 11px; border:1px solid #645745; border-radius:12px; background:#171b1d; color:#f5e8cc; }
main.private[data-mode="renew"][data-step="7"] .tier-name { font-size:11px; font-weight:650; letter-spacing:1.2px; color:#d5bc89; }
main.private[data-mode="renew"][data-step="7"] .tier strong { display:block; font-size:26px; font-weight:600; letter-spacing:-.6px; margin:2px 0 0; line-height:1.15; }
main.private[data-mode="renew"][data-step="7"] .tier span,main.private[data-mode="renew"][data-step="7"] .tier small { display:block; font-size:12px; line-height:1.4; }
main.private[data-mode="renew"][data-step="7"] .tier hr { border:0; border-top:1px solid #51483c; margin:7px 0; }
main.private[data-mode="renew"][data-step="7"] .tier small { color:#d2c5b1; font-size:11px; }
main.private[data-mode="renew"][data-step="7"] .renewal-terms { margin:12px 0; padding:0 0 0 16px; color:#d4c7ad; font-size:12px; line-height:1.55; }
main.private[data-mode="renew"][data-step="7"] .renewal-terms li { padding:0 0 4px 2px; }
main.private[data-mode="renew"][data-step="7"] .renewal-terms li::marker { color:#cdb786; }
main.private[data-mode="renew"][data-step="7"] #signup-plans button { font-size:14px !important; }`;
  const guide = `<div class="rule-label">ยอดใช้บริการที่ยืนยันแล้ว · ย้อนหลัง 365 วัน</div><div class="tier-grid"><div class="tier"><div class="tier-name">STANDARD</div><strong>฿1,000</strong><span>ต่ออายุ 1 ปี</span><hr><small>ยอดสะสม ฿10,000 ขึ้นไป</small></div><div class="tier"><div class="tier-name">PREMIUM</div><strong>฿2,500</strong><span>ต่ออายุ 1 ปี</span><hr><small>ยอดสะสม ฿20,000 ขึ้นไป</small></div></div><ul class="renewal-terms"><li>ตรวจยอดบริการ Public + Private รวมกัน</li><li>ต่อก่อนหมดอายุได้ เริ่มนับต่อจากวันหมดอายุเดิม</li><li>หมดอายุไม่เกิน 90 วัน ตรวจสิทธิ์ได้ · เกิน 90 วันตรวจรายบุคคล</li><li>หากตรวจยอดครบแล้วไม่ถึงเกณฑ์ ใช้เงื่อนไขสมัครใหม่</li></ul>`;
  const portrait = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b360d9c8365e748ad8533e9_Hito-SIGIL-Smile.webp';
  function once(text, from, to) {
    if (text.split(from).length !== 2) throw Error('Unexpected Renew22 source');
    return text.replace(from, () => to);
  }
  const marker = 'var LIFF_SIGNUP22_CLIENT = ';
  if (source.split(marker).length !== 2) throw Error('Unexpected Renew22 client');
  const start = source.indexOf(marker) + marker.length;
  const end = source.indexOf(';\n', start);
  const client = JSON.parse(source.slice(start, end));
  const a = client.indexOf('function page(');
  const b = client.indexOf('const termText', a);
  if (a < 0 || b < a) throw Error('Missing page');
  let page = client.slice(a,b);
  const clear = '  art.replaceChildren(); plans.replaceChildren();';
  page = once(page, clear, clear + "\n  main.querySelector('.renewal-guide')?.remove();");
  const selector = "  const selected = HEROES[String(i).padStart(2, '0') + '-' + world];";
  page = once(page, selector,
    "  const portrait = i === 7 && !pub && MODE === 'renew' && " + JSON.stringify(portrait) + ";\n" +
    selector.replace('= HEROES', '= portrait || HEROES'));
  const fallback = '    const originalClass = hero.className;';
  page = once(page, fallback, fallback + "\n    if (portrait) hero.classList.add('hito-renewal');");
  page = once(page, ' main.scrollTop = 0;', `
  if (portrait) {
    const guide = document.createElement('section');
    guide.className = 'renewal-guide';
    guide.innerHTML = ${JSON.stringify(guide)};
    if (message === 'รายการต่ออายุนี้ต้องตรวจสอบก่อนครับ') {
      status.textContent = 'สมาชิกเดิมต่ออายุในราคาพิเศษ เมื่อยอดใช้บริการถึงเกณฑ์';
    }
    status.after(guide);
  }
  main.scrollTop = 0;`);
  const next = client.slice(0,a) + page + client.slice(b);
  const patched = source.slice(0,start) + JSON.stringify(next) + source.slice(end);
  const head = '<link rel="stylesheet" href="${asset("mobile.css")}"></head><body><main class="phone-screen" data-mmd-app="2027"';
  return once(patched, head, head.replace('</head>', '${config.mode === "renew" ? ' + JSON.stringify('<style>'+css+'</style>') + ' : ""}</head>'));
}
