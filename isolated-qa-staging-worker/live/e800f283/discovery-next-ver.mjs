import {curatedFlushGalleryScript,renderCuratedFlushGrid} from './curated-flush-gallery.mjs';
const assets = '/my-mmd-next-lv/';
const home = '/my-mmd/home';
const locales = [
  ['th', 'th', 'ไทย', 'TH'],
  ['en', 'en', 'English', 'EN'],
  ['zh', 'zh-Hans', '简体中文', 'ZH']
];

const copy = new Map([
  ['ค้นพบคนที่คุณอยากพบ', 'Find someone you’d like to meet', '找到你想见的人'],
  ['เลือกดูโปรไฟล์ หรือให้ Kenji ช่วยค้นหา', 'Browse profiles or ask Kenji to help.', '浏览模特资料，或请 Kenji 帮你寻找。'],
  ['ภาษา', 'Language', '语言'],
  ['สมาชิก Curated', 'Curated member', 'Curated 会员'],
  ['สมาชิก Private', 'Private member', 'Private 会员'],
  ['นายแบบใหม่', 'New models', '新加入的模特'],
  ['ดูทั้งหมด ↗', 'View all ↗', '查看全部 ↗'],
  ['ดูนายแบบทั้งหมด', 'Browse all models', '浏览所有模特'],
  ['ให้ Kenji หาตามสเปก', 'Ask Kenji to find a match', '请 Kenji 寻找合适的人选'],
  ['เมนูของคุณ', 'Your menu', '你的菜单'],
  ['งานและการชำระเงิน', 'Bookings and payments', '预约与付款'],
  ['ค้นหาและจอง', 'Find and book', '查找并预约'],
  ['เริ่มจากคนที่คุณสนใจ', 'Start with someone you’re interested in', '从你感兴趣的人选开始'],
  ['คำขอและประวัติ', 'Requests and history', '申请与记录'],
  ['วัน เวลา และสถานะงาน', 'Date, time and booking status', '日期、时间及预约状态'],
  ['ยอดและประวัติการชำระเงิน', 'Amounts and payment history', '金额与付款记录'],
  ['เลือกบริการ', 'Choose a service', '选择服务'],
  ['เริ่มจากสิ่งที่อยากทำ', 'Start with what you’d like to do', '从你想做的事开始'],
  ['สมาชิกและสิทธิประโยชน์', 'Membership and benefits', '会员与权益'],
  ['สมาชิกและสิทธิ์', 'Membership and access', '会员与访问权限'],
  ['ระดับ วันหมดอายุ และการต่ออายุ', 'Tier, expiry and renewal', '等级、到期日与续订'],
  ['Care Back และคูปอง', 'Care Back and coupons', 'Care Back 与优惠券'],
  ['สิทธิ์ที่ใช้ได้ตอนนี้', 'Benefits available now', '当前可用权益'],
  ['เรื่องราวและผู้ช่วย', 'Stories and assistants', '故事与助手'],
  ['ผู้ช่วยหลัก', 'Lead assistant', '首席助手'],
  ['เร็ว ๆ นี้', 'Coming soon', '即将推出'],
  ['ผู้ช่วยสมาชิก', 'Member assistants', '会员助手'],
  ['TMIB · เรื่องราวปีสี่', 'TMIB · Year four', 'TMIB · 第四年的故事'],
  ['เบื้องหลังช่วงเวลาของคุณ', 'Behind the scenes', '幕后故事'],
  ['บัญชี', 'Account', '账户'],
  ['โปรไฟล์', 'Profile', '个人资料'],
  ['ข้อมูลบัญชี', 'Account details', '账户资料'],
  ['เข้าใช้งานไม่ได้ / ให้ช่วยดูแล', 'Get help with access', '获取访问帮助'],
  ['การตั้งค่า', 'Settings', '设置'],
  ['การแจ้งเตือนและความเป็นส่วนตัว', 'Notifications and privacy', '通知与隐私'],
  ['กลับหน้าเปิด', 'Back to entry', '返回入口'],
  ['‹ กลับหน้าหลัก', '‹ Back to Home', '‹ 返回首页'],
  ['นายแบบใหม่ทั้งหมด', 'All new models', '所有新加入的模特'],
  ['ลุคสบาย ๆ · สไตล์แคชชวล', 'Relaxed · Casual style', '松弛自然 · 休闲风格'],
  ['ลุคอบอุ่น · สไตล์ลินิน', 'Warm · Linen style', '温暖亲和 · 亚麻风格'],
  ['ลุคคมเข้ม · สไตล์มินิมอล', 'Sharp · Minimal style', '轮廓分明 · 极简风格'],
  ['ลุคสุขุม · สไตล์เทเลอริง', 'Composed · Tailored style', '沉稳内敛 · 剪裁风格'],
  ['โปรไฟล์ตัวอย่างสำหรับ Preview', 'Sample profile', '示例资料'],
  ['ต้องการให้ช่วยแบบไหน', 'How can Kenji help?', 'Kenji 可以怎么帮你？'],
  ['ตามหาคนที่ระบุชื่อ', 'Find someone by name', '按姓名查找'],
  ['หาโมเดลใหม่ตามสเปก', 'Find a new match', '寻找符合偏好的人选'],
  ['สเปกที่อยากได้', 'Your preferences', '你的偏好'],
  ['งบประมาณรวม (บาท)', 'Total budget (THB)', '总预算（泰铢）'],
  ['วันที่ต้องการ', 'Preferred date', '希望的日期'],
  ['เวลาเริ่ม (เวลาไทย)', 'Start time (Thailand time)', '开始时间（泰国时间）'],
  ['ย่าน / สถานที่โดยประมาณ', 'Area or approximate location', '区域或大概地点'],
  ['ผมจะตรวจสอบความพร้อม แล้วส่งตัวเลือกให้คุณพิจารณาครับ', 'I’ll check availability and share options with you.', '我会确认档期，再把合适的人选发给你。'],
  ['ชื่อนายแบบ', 'Model name', '模特姓名'],
  ['ลิงก์โซเชียล (ได้สูงสุด 3 ลิงก์)', 'Social links (up to 3)', '社交链接（最多 3 条）'],
  ['สนใจงานแบบไหน', 'What type of booking?', '你想预约哪类服务？'],
  ['งานทั่วไป (Public)', 'Public booking', '公开预约'],
  ['งาน Private', 'Private booking', '私人预约'],
  ['ทำไมถึงสนใจคนนี้', 'Why are you interested in this person?', '你为什么对这位人选感兴趣？'],
  ['รูปอ้างอิง (ไม่บังคับ)', 'Reference photo (optional)', '参考照片（选填）'],
  ['ส่งคำขอ · ปิดใน Preview', 'Send request · Disabled in preview', '发送申请 · 预览中不可用'],
  ['หน้าหลัก', 'Home', '首页'],
  ['นายแบบ', 'Models', '模特'],
  ['สมาชิก', 'Membership', '会员'],
  ['เมนู', 'Menu', '菜单'],
  ['ดูนายแบบใหม่ทั้งหมด', 'View all new models', '查看所有新加入的模特'],
  ['เมนูทั้งหมด', 'All menu items', '全部菜单'],
  ['เช่น ขาว ตี๋ สูง หรือสไตล์ที่คุณชอบ', 'For example, height or a style you like', '例如身高或你喜欢的风格'],
  ['เมนูหลัก', 'Main navigation', '主导航'],
  ['สิทธิประโยชน์', 'Benefits', '权益'],
  ['เรื่องราว', 'Stories', '故事'],
  ['ผู้ช่วย', 'Assistants', '助手'],
  ['ยังไม่มีนายแบบใหม่ที่ยืนยันวันเปิดโปรไฟล์', 'No new profiles have a confirmed release date yet.', '暂无已确认发布日期的新资料。'],
  ['ยังอ่านรายชื่อนายแบบใหม่ไม่ได้', 'New profiles are temporarily unavailable.', '暂时无法读取新模特资料。'],
  ['ยังไม่มีวันที่ยืนยันการเปิดโปรไฟล์', 'Profile release date unconfirmed', '资料发布日期尚未确认'],
  ['อ่านคะแนนไม่ได้', 'Points unavailable', '暂时无法读取积分'],
  ['ยังไม่มีรายการคะแนนของบัญชีทดสอบนี้', 'No points on this test account yet', '此测试账户暂无积分记录'],
  ['ย้อนกลับ', 'Back', '返回'],
  ['จอง', 'Book', '预约'],
  ['เพิ่ม', 'Added', '加入于'],
  ['เปิดโปรไฟล์', 'Profile published', '资料发布于']
].map(([th, en, zh]) => [th, [th, en, zh]]));

const names = new Map([['ไนน์','NINE'],['วิน','WIN'],['กรณ์','KORN'],['เหนือ','NUEA']]);
const months = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const shortMonths = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

const css = `<style>
@font-face{font-family:"Noto Sans Thai";src:url(${assets}lv15/fonts/noto-sans-thai-regular.woff2) format("woff2");font-display:swap}
@font-face{font-family:"Playfair Display";src:url(${assets}lv15/fonts/playfair-display-regular.woff2) format("woff2");font-display:swap}
@font-face{font-family:Outfit;src:url(${assets}lv15/fonts/outfit-regular.woff2) format("woff2");font-display:swap}
html[data-mmd-app="2027"]:lang(th) body{font-family:var(--mmd-font-th,"LINE Seed Sans TH"),"Noto Sans Thai",sans-serif}
html[data-mmd-app="2027"]:lang(th) :is(h1,h2,h3){font-family:var(--mmd-font-th-heading,"Noto Sans Thai"),sans-serif;font-weight:400;line-height:1.32}
html[data-mmd-app="2027"][data-mmd-world="public"]:lang(en) .discovery-hero h2{font-family:var(--mmd-public-display,Canela),"Playfair Display",Georgia,serif}
html[data-mmd-app="2027"]:lang(en) :is(h1,h2,h3){font-family:"Playfair Display",Georgia,serif}
html[data-mmd-app="2027"][data-mmd-world="sigil"]:lang(en) body{font-family:Inter,system-ui,sans-serif}
html[data-mmd-app="2027"][data-mmd-world="sigil"]:lang(en) :is(button,summary,nav,[data-mmd-role="eyebrow"]){font-family:Outfit,system-ui,sans-serif}
html[data-mmd-app="2027"]:lang(zh) :is(body,h1,h2,h3,button,input,select,textarea,summary,nav){font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;line-height:1.5}
#surface{overflow-wrap:anywhere;padding-bottom:calc(92px + env(safe-area-inset-bottom,0px))}
/* Header and bottom bar follow the Next LV (Kenji) page: same lockup crop, mast and four tabs. */
.mmd-mast{height:54px;box-sizing:border-box;padding:8px 24px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:#0d1111;border-bottom:1px solid #4d4736;color:#f6f0df}
.mmd-mast .next-brand{position:relative;display:block;flex-shrink:0;overflow:hidden;width:66px;height:26px;margin:0}
.mmd-mast .next-brand img{position:absolute;display:block;object-fit:contain;max-width:none!important;height:auto!important;width:70px;left:-2px;top:-10px}
.mmd-mast .next-brand.is-sigil{width:56px;height:34px}
.mmd-mast .next-brand.is-sigil img{width:112px;left:-30px;top:-11px}
.mmd-mast-right{display:flex;align-items:center;gap:13px}
.mmd-mast-right>span{font:9px/1.2 Outfit,system-ui,sans-serif;letter-spacing:.14em;color:#d1c9b4}
.mmd-mast .burger{display:grid;place-items:center;min-width:44px;min-height:44px;margin-right:-4px;color:inherit}
.discovery-icon{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.45;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
.discovery-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 16px;background:var(--base);color:var(--ink)}
.discovery-back{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding-right:10px;color:inherit;text-decoration:none;font:500 13px/1 Outfit,"Noto Sans Thai",system-ui,sans-serif}
.discovery-back .discovery-icon{width:18px;height:18px}
body:has(#surface .subview:not([hidden])) .discovery-back{visibility:hidden}
.discovery-nav{--nav-bg:#f9f6ef;--nav-line:#d2c8b8;--nav-muted:#746a5f;--nav-accent:#762638;position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:8;box-sizing:border-box;width:min(calc(100% - 24px),446px);min-height:78px;display:flex;align-items:center;gap:4px;padding:7px 12px max(8px,env(safe-area-inset-bottom,0px));background:var(--nav-bg);border:1px solid var(--nav-line);border-bottom:0}
[data-mmd-world="sigil"] .discovery-nav{--nav-bg:#131718;--nav-line:#343631;--nav-muted:#b3af9d;--nav-accent:#cfbb8e}
.discovery-nav a{position:relative;flex:1;min-width:0;min-height:54px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:var(--nav-muted);text-decoration:none;font:500 10px/1.2 Outfit,"Noto Sans Thai",system-ui,sans-serif}
.discovery-nav a[aria-current]{color:var(--nav-accent)}
.discovery-nav a[aria-current]::before{content:"";position:absolute;top:-8px;width:22px;height:2px;background:currentColor}
.mmd-mast a:focus-visible,.discovery-back:focus-visible,.discovery-nav a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.discovery-languages{display:flex;justify-content:flex-end;gap:4px;color:var(--ink)}
/* The member strip keeps one line at 360–390px; a long balance grows the strip instead of overlapping the hero. */
.membership{height:auto;min-height:40px;gap:12px}.membership strong{white-space:nowrap}.membership a{min-width:0;text-align:right}
html[data-mmd-app="2027"]:lang(zh) :is(.discovery-nav a,.discovery-back){font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.discovery-languages a{display:grid;place-items:center;min-width:44px;min-height:44px;border-radius:99px;color:inherit;text-decoration:none;font:500 13px/1 Outfit,system-ui,sans-serif}
.discovery-languages a[aria-current]{background:#e8d3ac;color:#18120c}
.discovery-hero{position:relative;isolation:isolate;min-height:clamp(300px,86vw,390px);display:grid;align-items:end;background:#17120e;color:#fff8eb;overflow:hidden}
.discovery-hero img,.discovery-hero::after{position:absolute;inset:0;width:100%;height:100%}
.discovery-hero img{object-fit:cover;object-position:center top;z-index:-2}
[data-mmd-world="sigil"] .discovery-hero img{object-position:62% 20%}
.discovery-hero::after{content:"";background:linear-gradient(0deg,rgba(11,8,6,.98),rgba(11,8,6,.85) 20%,rgba(11,8,6,.48) 46%,transparent 76%);z-index:-1}
.discovery-hero-copy{padding:32px 22px 25px;max-width:390px}
.discovery-hero-copy span{display:block;color:#ead1a2;font-size:11px;letter-spacing:.18em}
.discovery-hero-copy h2{color:inherit;font-size:clamp(25px,6.8vw,35px);line-height:1.13;margin:8px 0}
.discovery-hero-copy .hero-subheadline{font-weight:650;margin-bottom:4px}
.discovery-hero-copy p{font-size:14px;line-height:1.55;margin:0;color:#fff3e2}
.discovery-languages a:focus-visible,.discovery-hero a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
</style>`;

function label(value, index) {
  const normalized = value
    .replace('เปอร์จะตรวจคนใหม่และความพร้อม แล้วส่งตัวเลือกให้คุณพิจารณาครับ', 'ผมจะตรวจสอบความพร้อม แล้วส่งตัวเลือกให้คุณพิจารณาครับ')
    .replace('ทำไมอยากให้ MMD ตามหา', 'ทำไมถึงสนใจคนนี้');
  if (index === 0) return normalized;
  // The member strip renders "<points summary> ›" as one text node.
  const arrow = normalized.match(/^(.*\S)\s+›$/s);
  if (arrow) return label(arrow[1], index) + ' ›';
  if (copy.has(normalized)) return copy.get(normalized)[index];
  // Recorded QA points summary from the wallet reader (points.mjs → dashboard summary).
  const points = normalized.match(/^ใช้ได้ (\S+) · รอยืนยัน (\S+) · หมดอายุ (\S+) คะแนน$/);
  if (points) {
    const [, available, pending, expired] = points;
    return index === 1 ? `${available} pts · ${pending} pending · ${expired} expired`
      : `可用 ${available} · 待确认 ${pending} · 已过期 ${expired} 积分`;
  }
  for (const [thai, roman] of names) {
    if (normalized === thai || normalized === roman + ' · ' + thai) return roman;
    if (normalized === 'เปิดโปรไฟล์' + thai) return index === 1 ? 'Open ' + roman + '’s profile' : '查看 ' + roman + ' 的资料';
    if (normalized === 'นายแบบตัวอย่าง ' + thai) return roman;
  }
  const date = normalized.match(/^(เพิ่ม|เปิดโปรไฟล์)\s+(\d{1,2})\s+(\S+)\s+(\d{2}|\d{4})$/);
  if (!date) return normalized;
  const [, prefix, day, monthName, buddhistYear] = date;
  const month = Math.max(months.indexOf(monthName), shortMonths.indexOf(monthName));
  if (month === -1) return normalized;
  const year = Number(buddhistYear) + (buddhistYear.length === 2 ? 2500 : 0) - 543;
  const formatter = new Intl.DateTimeFormat(locales[index][1], {dateStyle:'medium',timeZone:'UTC'});
  return copy.get(prefix)[index] + ' ' + formatter.format(new Date(Date.UTC(year, month, Number(day))));
}

// Next LV icon paths (app.js `paths`), drawn with the same stroke as the Kenji page.
const iconPaths = {
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  calendar: 'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',
  card: 'M3 4h18v16H3zM3 9h18M6 15h4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  back: 'M20 12H4m6-6-6 6 6 6'
};
const icon = name => `<svg class="discovery-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${iconPaths[name]}"></path></svg>`;
// Bottom-bar labels as the Next LV runtime shows them (next-runtime.js three-language copy).
const tabLabels = {
  home: ['หน้าหลัก', 'Home', '首页'],
  booking: ['จอง', 'Book', '预约'],
  membership: ['สมาชิก', 'Member', '会员'],
  menu: ['เมนู', 'Menu', '菜单']
};
const worldTag = {sigil: ['PRIVATE', 'PRIVATE', '私人'], public: ['CURATED', 'CURATED', '精选']};

// Back always opens a fixed Next LV page in the language shown on Discovery: Kenji for SĪGIL, Home for Curated.
// It does not use history: the entry before Discovery can be the Next LV `view=booking` entry (bottom-bar Book),
// which reloads (pages are no-store) and redirects straight back to Discovery; history also restores the language
// of the page the member left, not the one chosen here. location.replace keeps Discovery out of the back stack.
// Language switches replace the history entry too, so the device Back never lands on Discovery in another language.
const discoveryScript = `<script>(function(){
  function plain(event){return !(event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)}
  var back=document.querySelector('[data-discovery-back]');
  if(back)back.addEventListener('click',function(event){
    if(!plain(event))return;
    event.preventDefault();location.replace(back.href);
  });
  document.querySelectorAll('.discovery-languages a').forEach(function(link){
    link.addEventListener('click',function(event){
      if(!plain(event))return;
      event.preventDefault();location.replace(link.href);
    });
  });
})();</script>`;

export function discoveryNextVer(html, url, privateMember, curatedPhotos = [], release) {
  if (!html.includes('<section data-page="home">')) return html;
  const selected = url.searchParams.get('lang');
  const index = Math.max(0, locales.findIndex(([id]) => id === selected));
  const [locale, language] = locales[index];
  const brand = privateMember ? 'SĪGIL PRIVATE' : 'MMD CURATED';
  const logo = privateMember ? 'brand/sigil-2027.webp' : 'brand/mmd-2027.webp';
  const world = privateMember ? 'sigil' : 'public';
  const verifiedHome = !privateMember && /^[a-f0-9]{64}$/.test(release || '') ? `/my-mmd/_vfinal/${release}/_home?view=home&amp;world=curated&amp;lang=${locale}` : null;
  const nextLv = view => view === 'home' && verifiedHome ? verifiedHome : `${home}?view=${view}&amp;lang=${locale}`;
  const homeView = privateMember ? 'sigil-home' : 'home';
  // SĪGIL books through Kenji, so Discovery's Back returns to him; Curated has no Kenji page and returns Home.
  const backView = privateMember ? 'concierge' : homeView;
  const masthead = `<header class="mmd-mast">
  <a class="next-brand ${privateMember ? 'is-sigil' : 'is-mmd'}" href="${nextLv(homeView)}" aria-label="${tabLabels.home[index]}"><img src="${assets + logo}" alt="${privateMember ? 'SĪGIL System 2027' : 'MMD Privé 2027'}"></a>
  <div class="mmd-mast-right"><span>${worldTag[world][index]}</span><a class="burger" href="${nextLv('menu')}" aria-label="${tabLabels.menu[index]}">${icon('menu')}</a></div>
</header>`;
  const tabs = [
    ['home', nextLv(homeView), 'home', false],
    ['booking', `${home}?view=discovery&amp;lang=${locale}`, 'calendar', true],
    ['membership', nextLv('membership'), 'card', false],
    ['menu', nextLv('menu'), 'menu', false]
  ].map(([tab, href, glyph, current]) =>
    `<a href="${href}"${current ? ' aria-current="page"' : ''}>${icon(glyph)}${tabLabels[tab][index]}</a>`).join('');
  const bottomBar = `<nav class="discovery-nav" aria-label="${label('เมนูหลัก', index)}">${tabs}</nav>`;
  const hero = privateMember ? 'hero-review/03-Booking-cover.webp'
    : 'approved-ae-20261119/A02-Mobile-Four-Friends-4x5.webp';
  const localize = value => value.replace(/^(\s*)(.*?)(\s*)$/s, (_, start, content, end) => start + label(content, index) + end);
  const switcher = locales.map(([id, lang, name, short]) => {
    const params = new URLSearchParams(url.search);
    params.set('lang',id);
    const href = home + '?' + params.toString().replaceAll('&','&amp;');
    return `<a href="${href}" lang="${lang}" aria-label="${name}"${id===locale?' aria-current="true"':''}>${short}</a>`;
  }).join('');
  const heroMarkup = `<div class="discovery-hero">
  <img src="${assets + hero}" alt="" fetchpriority="high" decoding="async">
  <div class="discovery-hero-copy">
    <span data-mmd-role="eyebrow">${brand}</span>
    <h2 data-i18n="my_mmd_2027.discovery.hero_title">${label('ค้นพบคนที่คุณอยากพบ',index)}</h2>
    <p class="hero-subheadline">${['โปรไฟล์และการจอง', 'Profiles and booking', '资料与预约'][index]}</p>
    <p data-i18n="my_mmd_2027.discovery.hero_description">${label('เลือกดูโปรไฟล์ หรือให้ Kenji ช่วยค้นหา',index)}</p>
  </div>
</div>`;
  const grid = privateMember ? '' : renderCuratedFlushGrid(curatedPhotos);
  if (grid) {
    const text = [
      ['กลับ','Back','返回'],
      ['กำลังเปิดรูป…','Opening photo…','正在打开图片…'],
      ['เปิดรูปไม่ได้','Photo unavailable','图片无法打开'],
      ['ภาพหลัก','Main photo','主图']
    ];
    const copy = text.map(line=>line[index]);
    const popup = '<dialog data-curated-flush-dialog><button type="button">'+copy[0]+'</button>' +
      '<span role="status" data-loading="'+copy[1]+'" data-unavailable="'+copy[2]+'"></span>' +
      '<img alt="'+copy[3]+'"></dialog>';
    html = html
      .replace(/(<section class="discovery"><div class="title-line">[\s\S]*?<\/div>)(?:<p role="status">[^<]*<\/p>)?/, (_, heading)=>heading+grid)
      .replace(/(<section class="subview" data-page="newest">[\s\S]*?<\/h1>)(?:<p role="status">[^<]*<\/p>)?/, (_, heading)=>heading+grid)
      .replace('</body>',()=>popup+'<script>('+curatedFlushGalleryScript.toString()+')();</script></body>');
  }

  return html
    .split(/(<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>)/gi)
    .map((part, position) => position % 2 ? part : part
      .replace(/>([^<>]+)(?=<)/g, (_,value) => '>' + localize(value))
      .replace(/((?:aria-label|alt|placeholder)=")([^"]*)"/g, (_,attribute,value) => attribute + localize(value) + '"'))
    .join('')
    .replace('<html lang="th">', `<html lang="${language}" data-mmd-app="2027" data-mmd-world="${privateMember?'sigil':'public'}">`)
    .replace(/<header class="mmd-mast">[\s\S]*?<\/header>/, () => masthead +
      `<div class="discovery-bar"><a class="discovery-back" href="${nextLv(backView)}" data-discovery-back>${icon('back')}<span>${label('ย้อนกลับ',index)}</span></a>` +
      `<nav class="discovery-languages" aria-label="${label('ภาษา',index)}">${switcher}</nav></div>`)
    .replace(/<div class="banner"><img[^>]*><div><span>[^<]*<\/span><\/div><\/div>/, heroMarkup)
    .replace(/<nav class="discovery-foot"[\s\S]*?<\/nav>/, () => bottomBar)
    .replace('</body>', () => discoveryScript + '</body>')
    .replaceAll('href="/my-mmd/home?action=kenji"', `href="${home}?view=discovery&amp;lang=${locale}&amp;action=kenji"`)
    .replace(/href="\?model=([a-z0-9-]+)"/g, `href="?view=discovery&amp;lang=${locale}&amp;model=$1"`)
    .replace(/href="\/my-mmd\/home\?view=discovery#/g,`href="${home}?view=discovery&amp;lang=${locale}#`)
    .replace('</head>', css + (grid ? `<style>
@font-face{font-family:"Noto Sans Thai";src:url(${assets}lv15/fonts/noto-sans-thai-semibold.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:Outfit;src:url(${assets}lv15/fonts/outfit-medium.woff2) format("woff2");font-weight:500;font-display:swap}
:is(.discovery,.subview):has(.curated-flush-grid) h1{font-size:clamp(23px,6vw,32px);line-height:1.25}
html:lang(th) :is(.discovery,.subview):has(.curated-flush-grid) h1{font-family:"Noto Sans Thai",sans-serif;font-weight:600}
.discovery:has(.curated-flush-grid) .title-line{align-items:baseline;gap:12px}
.discovery:has(.curated-flush-grid) .title-line a{font-family:Outfit,"Noto Sans Thai",system-ui,sans-serif;font-size:13px;font-weight:500;white-space:nowrap}
.curated-flush-grid{
  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(6px,2.5vw,12px);margin:12px 0 20px;
}
.curated-flush-grid>button{
  --frame:#9d713e;--motif:#d5af79;
  -webkit-appearance:none;appearance:none;position:relative;display:grid;place-items:center;isolation:isolate;
  min-width:0;min-height:clamp(78px,22vw,104px);padding:13px clamp(5px,2vw,11px);
  border:1px solid var(--frame);border-radius:12px;
  background:linear-gradient(145deg,#fffcf5 0%,#f6eee1 100%);
  box-shadow:0 1px 2px #2f1d1210;
  color:#32231b;text-align:center;overflow-wrap:anywhere;
  font:500 clamp(13px,3.8vw,16px)/1.35 Outfit,"Noto Sans Thai",system-ui,sans-serif;
}
html:lang(th) .curated-flush-grid>button{font-weight:600}
html:lang(zh) .curated-flush-grid>button{font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.curated-flush-grid>button::after{
  content:"";position:absolute;inset:5px;border-radius:7px;pointer-events:none;z-index:-1;
  background:
    linear-gradient(var(--motif),var(--motif)) left top/11px 1px no-repeat,
    linear-gradient(var(--motif),var(--motif)) left top/1px 11px no-repeat,
    linear-gradient(var(--motif),var(--motif)) right bottom/11px 1px no-repeat,
    linear-gradient(var(--motif),var(--motif)) right bottom/1px 11px no-repeat;
}
.curated-flush-grid>button.is-viewed{--frame:transparent;--motif:transparent;background:#f7f2e9;box-shadow:none}
.curated-flush-grid>button:focus-visible{outline:2px solid #762638;outline-offset:2px}
@media(hover:hover){.curated-flush-grid>button:hover{background:#f0e4d0}}
.curated-flush-grid>button:active{background:#eee1cb}
[data-curated-flush-dialog]{
  box-sizing:border-box;width:100vw;height:100dvh;max-width:none;max-height:none;
  margin:0;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);border:0;background:#111;color:#fff8ed;
}
[data-curated-flush-dialog] button{
  display:block;min-height:48px;min-width:68px;background:#111;color:inherit;border:0;padding:0 16px;
  font:500 15px/1.2 Outfit,"Noto Sans Thai",system-ui,sans-serif;
}
[data-curated-flush-dialog] button::before{content:"";display:inline-block;width:6px;height:6px;margin-right:9px;border-left:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);vertical-align:2px}
[data-curated-flush-dialog] button:focus-visible{outline:2px solid #fff8ed;outline-offset:-4px}
[data-curated-flush-dialog] [role="status"]{position:absolute;top:50%;left:16px;right:16px;text-align:center}
[data-curated-flush-dialog] img{display:block;width:100%;height:calc(100% - 48px);object-fit:contain}
[data-curated-flush-dialog] img:not([src]){display:none}
</style>` : '') + '</head>');
}
