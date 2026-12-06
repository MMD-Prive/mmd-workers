import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {discoveryNextVer} from './discovery-next-ver.mjs';

// Same shape as the live Discovery templates (discovery-home.mjs) after hardlock-home links them.
const fixture = (privateMember, points) => `<!doctype html><html lang="th"><head><style>.x{}</style></head><body class="sample ${privateMember ? 'private' : 'curated'}"><div id="surface"><header class="mmd-mast"><a class="home-brand" href="/my-mmd/home" aria-label="หน้าหลัก"><img src="data:image/webp;base64,AA" alt="${privateMember ? 'SĪGIL PRIVATE' : 'MMD CURATED'}"></a><span>${privateMember ? 'SĪGIL PRIVATE' : 'MMD CURATED'}</span><a href="/my-mmd/home?view=discovery#menu" aria-label="เมนู" class="burger">☰</a></header><main class="new-home"><section data-page="home"><aside class="membership"><strong>สมาชิก ${privateMember ? 'Private' : 'Curated'}</strong><a href="/qa/points">${points} ›</a></aside><div class="banner"><img src="data:image/webp;base64,AA" alt="ประตู SĪGIL"><div><span>SĪGIL NEWS</span></div></div><section class="discovery"><div class="title-line"><h1>นายแบบใหม่</h1></div></section></section><section class="subview" data-page="newest"><a href="/my-mmd/home" class="back">‹ กลับหน้าหลัก</a><h1>นายแบบใหม่ทั้งหมด</h1></section></main><nav class="discovery-foot" aria-label="เมนูหลัก"><a href="/my-mmd/home"><b aria-hidden="true">⌂</b>หน้าหลัก</a><a href="/my-mmd/home?view=discovery#newest"><b aria-hidden="true">⌕</b>นายแบบ</a><a href="https://mmdbkk.com/member/liff?intent=status&amp;view=package"><b aria-hidden="true">◇</b>สมาชิก</a><a href="/my-mmd/home?view=discovery#menu"><b aria-hidden="true">☰</b>เมนู</a></nav></div><script>for(const item of document.querySelectorAll('.discovery-foot a'))item.removeAttribute('aria-current')</script></body></html>`;

const render = (lang, privateMember = true, points = 'ยังไม่มีรายการคะแนนของบัญชีทดสอบนี้') => discoveryNextVer(
  fixture(privateMember, points),
  new URL('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/my-mmd/home?view=discovery' + (lang ? '&lang=' + lang : '')),
  privateMember);
const visibleText = html => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
const part = (html, pattern) => (html.match(pattern) || [''])[0];
const strip = html => part(html, /<aside class="membership">[\s\S]*?<\/aside>/).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('points strip is translated in EN and ZH for every wallet state', () => {
  assert.equal(strip(render('th')), 'สมาชิก Private ยังไม่มีรายการคะแนนของบัญชีทดสอบนี้ ›');
  assert.equal(strip(render('en')), 'Private member No points on this test account yet ›');
  assert.equal(strip(render('zh')), 'Private 会员 此测试账户暂无积分记录 ›');
  const recorded = 'ใช้ได้ 1,250 · รอยืนยัน 40 · หมดอายุ 0 คะแนน';
  assert.equal(strip(render('en', true, recorded)), 'Private member 1,250 pts · 40 pending · 0 expired ›');
  assert.equal(strip(render('zh', true, recorded)), 'Private 会员 可用 1,250 · 待确认 40 · 已过期 0 积分 ›');
  assert.equal(strip(render('en', false, 'อ่านคะแนนไม่ได้')), 'Curated member Points unavailable ›');
  for (const lang of ['en', 'zh']) for (const privateMember of [true, false]) {
    assert.doesNotMatch(visibleText(render(lang, privateMember)), />[^<>]*[฀-๿][^<>]*</, `${lang} ${privateMember}`);
  }
});

test('Discovery has an on-page Back that returns to the opener, else Next LV Home', () => {
  const sigil = render('en');
  const back = part(sigil, /<a class="discovery-back"[^>]*>[\s\S]*?<\/a>/);
  assert.match(back, /href="\/my-mmd\/home\?view=sigil-home&amp;lang=en"/);
  assert.match(back, /data-discovery-back/);
  assert.match(back, /<span>Back<\/span>/);
  assert.match(part(render('zh'), /<a class="discovery-back"[\s\S]*?<\/a>/), /<span>返回<\/span>/);
  assert.match(part(render('th', false), /<a class="discovery-back"[^>]*>/), /view=home&amp;lang=th/);
  assert.match(sigil, /history\.back\(\)/);
  assert.match(sigil, /location\.replace\(link\.href\)/, 'language switch must not add history entries');
  assert.equal(sigil.match(/data-discovery-back/g).length, 2, 'one control + one script hook');
  assert.match(sigil, /body:has\(#surface \.subview:not\(\[hidden\]\)\) \.discovery-back\{visibility:hidden\}/);
});

// Runs the page's Back script against a stub window: staging sends Referrer-Policy: no-referrer.
function pressBack({entries, index = 0, referrer = '', historyLength = 3}) {
  const code = render('en').match(/<script>(\(function\(\)\{\s*var back=[\s\S]*?\}\)\(\);)<\/script>/)[1];
  let onClick, backs = 0, prevented = false;
  const control = {addEventListener: (type, handler) => { onClick = handler; }};
  const page = {
    URL,
    location: {origin: 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev', replace() {}},
    history: {length: historyLength, back() { backs += 1; }},
    document: {referrer, querySelector: selector => selector === '[data-discovery-back]' ? control : null, querySelectorAll: () => []}
  };
  page.window = page;
  if (entries) page.navigation = {currentEntry: {index}, entries: () => entries.map(entry => typeof entry === 'string' ? {url: entry, sameDocument: false} : entry)};
  vm.runInNewContext(code, page);
  onClick({preventDefault() { prevented = true; }});
  return {historyBack: backs === 1 && prevented, followsLink: backs === 0 && !prevented};
}

test('Back goes to the Next LV opener even with no referrer, else follows the Home link', () => {
  const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const discovery = `${origin}/my-mmd/home?view=discovery&lang=en`;
  assert.deepEqual(pressBack({entries: [`${origin}/my-mmd/home?view=concierge`, discovery], index: 1}), {historyBack: true, followsLink: false});
  assert.deepEqual(pressBack({entries: [`${origin}/my-mmd/home?view=sigil-home&lang=zh`, discovery], index: 1}), {historyBack: true, followsLink: false});
  assert.deepEqual(pressBack({entries: [`${origin}/my-mmd/home?view=discovery&lang=th`, discovery], index: 1}).followsLink, true);
  assert.deepEqual(pressBack({entries: [`${origin}/member/liff?next=%2Fmy-mmd%2F`, discovery], index: 1}).followsLink, true);
  // Staging: Referrer-Policy no-referrer hides entry URLs (null) but entries() is still same-origin only.
  assert.deepEqual(pressBack({entries: [{url: null, sameDocument: false}, {url: null, sameDocument: true}], index: 1}).historyBack, true, 'no-referrer opener');
  assert.deepEqual(pressBack({entries: [{url: null, sameDocument: true}, {url: null, sameDocument: true}], index: 1}).followsLink, true, 'previous is a Discovery hash view');
  assert.deepEqual(pressBack({entries: [discovery], index: 0}).followsLink, true, 'opened directly');
  assert.deepEqual(pressBack({}).followsLink, true, 'no Navigation API and no referrer');
  assert.deepEqual(pressBack({referrer: `${origin}/my-mmd/home?view=concierge`}).historyBack, true, 'older WebView with a referrer');
});

test('header uses the Next LV lockup crop and world tag', () => {
  const sigil = part(render('zh'), /<header class="mmd-mast">[\s\S]*?<\/header>/);
  assert.match(sigil, /class="next-brand is-sigil" href="\/my-mmd\/home\?view=sigil-home&amp;lang=zh"/);
  assert.match(sigil, /src="\/my-mmd-next-lv\/brand\/sigil-2027\.webp" alt="SĪGIL System 2027"/);
  assert.match(sigil, /<span>私人<\/span>/);
  assert.doesNotMatch(sigil, /☰|MMD|ทีมงาน|เปอร์/);
  const curated = part(render('en', false), /<header class="mmd-mast">[\s\S]*?<\/header>/);
  assert.match(curated, /class="next-brand is-mmd"[\s\S]*brand\/mmd-2027\.webp/);
  assert.match(curated, /<span>CURATED<\/span>/);
  const css = render('th');
  assert.match(css, /\.mmd-mast \.next-brand\.is-sigil\{width:56px;height:34px\}/);
  assert.match(css, /\.mmd-mast \.next-brand\.is-sigil img\{width:112px;left:-30px;top:-11px\}/);
});

test('bottom bar matches the Kenji page tabs and stays on V Final routes', () => {
  const tabs = html => [...part(html, /<nav class="discovery-nav"[\s\S]*?<\/nav>/).matchAll(/<a href="([^"]+)"( aria-current="page")?>[\s\S]*?<\/svg>([^<]+)<\/a>/g)]
    .map(([, href, current, text]) => [href, Boolean(current), text]);
  assert.deepEqual(tabs(render('th')), [
    ['/my-mmd/home?view=sigil-home&amp;lang=th', false, 'หน้าหลัก'],
    ['/my-mmd/home?view=discovery&amp;lang=th', true, 'จอง'],
    ['/my-mmd/home?view=membership&amp;lang=th', false, 'สมาชิก'],
    ['/my-mmd/home?view=menu&amp;lang=th', false, 'เมนู']
  ]);
  assert.deepEqual(tabs(render('en')).map(([, , text]) => text), ['Home', 'Book', 'Member', 'Menu']);
  assert.deepEqual(tabs(render('zh')).map(([, , text]) => text), ['首页', '预约', '会员', '菜单']);
  assert.equal(tabs(render('en', false))[0][0], '/my-mmd/home?view=home&amp;lang=en');
  const html = render('th');
  assert.doesNotMatch(html, /<nav class="discovery-foot"/);
  assert.doesNotMatch(part(html, /<nav class="discovery-nav"[\s\S]*?<\/nav>/), /mmdbkk\.com|member\/liff/);
  assert.match(html, /\[data-mmd-world="sigil"\] \.discovery-nav\{--nav-bg:#131718;--nav-line:#343631;--nav-muted:#b3af9d;--nav-accent:#cfbb8e\}/);
  assert.equal(html.match(/<\/body>/g).length, 1);
});
