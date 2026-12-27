import assert from 'node:assert/strict';

// Keep the approved skin and renderer. Exclude the design tool's local account,
// coupon, calendar, model and submission simulators from the customer bundle.
// Match named boundaries exactly once. A changed upstream must be reviewed.
export function customerRuntime(name, bytes) {
  if (!['app.js', 'interface-complete.js', 'lv15-system.js', 'lv15-cinema.js', 'next-lv.js', 'next-intro.js', 'index.live.html'].includes(name))
    return bytes;
  let text = bytes.toString('utf8');
  function cut(start, end, replacement = '') {
    const from = text.indexOf(start);
    const to = end ? text.indexOf(end, from + start.length) : text.length;
    assert.ok(from >= 0 && from === text.lastIndexOf(start) && to > from &&
      (!end || to === text.lastIndexOf(end)), name + ' changed at ' + start);
    text = text.slice(0, from) + replacement + text.slice(to);
  }
  if (name === 'app.js') {
    cut('const previewMemory=', 'const previewAssets=');
    cut('const demo=', 'let current=');
    cut('const fixture=', 'const sigilBookingViews=', `const state={access:'unchecked',booking:{},messages:[],profile:'คุณสมาชิก'};
let error='';
`);
    cut('const previewAccessKey=', 'const go=');
    cut('  const continuing=w===world', 'const btn=', `  current=view;world=w;error='';
  const url=new URL(location.href);
  url.searchParams.set('view',view);url.searchParams.set('world',w);
  url.searchParams.delete('ref');
  history.pushState({view,w},'',url);render();window.scrollTo(0,0)};
`);
    cut('function bookingPage(', 'function kenjiHub(', 'function carePage(){return ""}\n');
    cut('function conciergePage(', 'function menuPage(');
    cut('function modelHome(', 'function content()');
    cut('function promotionPage()', 'function loadingPage()');
    text = text.replace("case 'promotion':return promotionPage();",'')
      .replace('ภาพตัวอย่างพื้นที่แคมเปญ','MMD NOW · CAMPAIGN')
      .replace('<small>ตัวอย่างหน้ารอ · ไม่มีการตรวจบัญชีจริง</small>', '');
    cut(" case 'team-queue':", " case 'loading':");
    cut(" case 'line':", " case 'home':");
    cut(" case 'access':", " case 'story':", " case 'care':return carePage();case 'menu':return menuPage();\n");
    cut(" case 'model-home':", " default:return homePage");
    cut('function saveFields(', 'function servicePage(', `function bind(){
  app.querySelectorAll('[data-go]').forEach(el=>el.onclick=()=>go(el.dataset.go,el.dataset.world||world));
  app.querySelectorAll('[data-action="back"]').forEach(el=>el.onclick=()=>go(world==='sigil'?'sigil-home':'home'));
}
`);
    cut("window.addEventListener('pagehide'", null, `window.addEventListener('popstate',()=>{
  current=new URLSearchParams(location.search).get('view')||'entry';render();
});
`);
    text = text.replace('  persistPreviewState();','').replace('applyModelFilters();updateReviewNav();','')
      .replace(/<p class="preview-note">[^<]*<\/p>/g,'');
  }
  if (name === 'interface-complete.js') {
    cut('const uiMockFooter=', 'const extraScreens=');
    text = text.replaceAll('ยืนยันเบอร์จำลอง','ยืนยันเบอร์').replaceAll('เขียนรีวิวจำลอง','เขียนรีวิว');
    cut('const priorContent=content;', 'function uiCompanionCard()');
    cut('homePage=function(privateMode)', null);
  }
  if (name === 'lv15-system.js') {
    cut('const lv =', 'const lvPersonImage', 'const lvBaseRender=render;\n');
    cut('const lvSelectedRequest=', 'uiCompanionCard=function()');
    cut('uiCompanionsPage=function()', 'render=function()');
    cut(' document.title=', null, '};\n');
  }
  if (name === 'lv15-cinema.js') text = text.replace(/\n  render\(\);\n}\)\(\);/, '\n})();');
  if (name === 'next-lv.js') {
    cut("    if (typeof RT !== 'undefined' && RT.rt.session === 'ok') return memberMenu;", '  carePage = function()', '    return memberMenu;\n  };\n');
    cut('  modelHome = function()', '  function accessPage(');
    cut('      ${privateMode ? `<label class="field next-demo-select"', '  const chapter =', '      </div></section>`;\n  }\n');
    text = text.replace(/^.*(?:data-next="demo-login"|เขียนรีวิวตัวอย่าง).*$/gm,'')
      .replace('บัญชีตัวอย่าง','ยืนยันบัญชีแล้ว').replace('DESIGN PREVIEW · ข้อมูลจำลอง','');
  }
  if (name === 'next-intro.js') text = text.replace("(q.get('demo') === '1' || seen)", 'seen');
  if (name === 'index.live.html') text = text.replace(/\?v=mock-persistence-\d+/g,'');
  // Start rendering only once the authenticated runtime has installed its guards.
  if (name === 'next-lv.js') text = text.replace(/\n  render\(\);\n}\)\(\);/, '\n})();');
  return Buffer.from(text);
}
