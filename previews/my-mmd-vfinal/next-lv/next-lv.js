'use strict';
// Presentation rebuild. The recovered in-memory journey remains isolated from live services.
(() => {
  const previousContent = content;
  const previousRender = render;
  const previousBind = bind;
  if (!screenList.some(([id]) => id === 'hiei-y4')) screenList.push(['hiei-y4', 'curated', 'TMIB · HIEI Y4']);
  const people = ['HITO', 'HIEI', 'HIRO', 'HIMA'];
  const home = () => world === 'sigil' ? 'sigil-home' : world === 'model' ? 'model-home' : 'home';
  const brand = (privateMode = world === 'sigil') => `<span class="next-brand ${privateMode ? 'is-sigil' : 'is-mmd'}"><img src="brand/${privateMode ? 'sigil' : 'mmd'}-2027.webp" alt="${privateMode ? 'SĪGIL System 2027' : 'MMD Privé 2027'}"></span>`;
  // Approved Public A + E artwork; SĪGIL keeps its independent masters.
  const curatedCompanions = Object.freeze({
    HITO: 'E01-HITO-portrait-4x5.webp',
    HIMA: 'E02-HIMA-portrait-4x5.webp',
    HIRO: 'E03-HIRO-portrait-4x5.webp',
    HIEI: 'E04-HIEI-portrait-4x5.webp',
  });
  const portrait = (name, privateMode) => privateMode
    ? `lv15/sigil/${name.toLowerCase()}.webp`
    : `approved-ae-20261119/${curatedCompanions[name]}`;
  const publicHeroMedia = window.matchMedia('(max-width: 640px)');
  // SĪGIL Home hero is Kenji (MY-MMD-2027-LOCK: "SĪGIL Home: Kenji"). The private hero band is ~16:9 at every
  // width, so the 16:9 art keeps Kenji's face in frame on 390px too (the 4:5 cut crops to his torso).
  const sigilHeroFile = () => 'lv15/sigil/kenji-sigil-home-desktop-v1.webp';
  const publicHeroFile = () => `approved-ae-20261119/${publicHeroMedia.matches
    ? 'A02-Mobile-Four-Friends-4x5.webp'
    : 'A01-Desktop-Four-Friends-16x9.webp'}`;
  const image = (file, alt, extra = '') => `<img src="${file}" alt="${alt}" ${extra}>`;
  const title = (small, big, subtitle = '') => `<div class="next-heading"><p class="eyebrow">${small}</p><h2>${big}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>`;
  const footer = () => `<button class="next-ending" data-go="about"><span class="eyebrow">THE PEOPLE BEHIND YOUR MOMENTS</span><strong>Every story<br>has a beginning.</strong><span>About / End Credits ${icon('arrow')}</span></button><p class="next-signature">Discreet by desire.<br><em>Elegance by choice.</em></p>`;
  const cast = privateMode => `<div class="next-cast">${people.map((name, index) => `<button data-go="companions" aria-label="เลือกผู้ช่วย ${name}">${image(portrait(name, privateMode), name, 'loading="lazy"')}<span class="next-cast-number">0${index + 1}</span><strong>${name}</strong></button>`).join('')}</div>`;
  const banner = (file, kicker, heading, text, view, cls = '') => `<button class="next-story ${cls}" data-go="${view}">${image(file, '', 'loading="lazy"')}<span class="next-story-copy"><small>${kicker}</small><strong>${heading}</strong><span>${text} ${icon('arrow')}</span></span></button>`;

  // Fold-in-place menu (same method as the v137 board: native <details>, no JS state, several groups can stay open).
  const chevron = '<svg class="chev" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
  const fold = (id, heading, rows, open) => `<details class="next-fold" data-fold="${id}"${open ? ' open' : ''}><summary><span>${heading}</span>${chevron}</summary><div class="next-fold-body">${rows.join('')}</div></details>`;
  const menuGroups = privateMode => [
    ['work', 'งานและการชำระเงิน', [
      row('ค้นหาและจอง', 'เริ่มจากคนที่คุณสนใจ', 'booking', 'search'),
      row('คำขอและประวัติ', 'วัน เวลา และสถานะงาน', 'history', 'calendar'),
      ...(typeof RT !== 'undefined' && RT.isCustomerApp && RT.rt.session === 'ok'
        ? [`<a class="row" href="/member/payments"><span>ศูนย์การชำระเงิน</span>${icon('card')}</a>`] : []),
      ...(typeof RT !== 'undefined' && RT.isIsolatedQa && RT.rt.session === 'ok' ? [
        row('ศูนย์การชำระเงิน', '', 'qa-payments', 'card'),
        privateMode ? '' : row('แคตตาล็อกนายแบบ', '', 'qa-public-models', 'search')
      ] : []),
      row('Points & Wallet', 'ยอดและประวัติการชำระเงิน', 'wallet', 'wallet'),
      privateMode ? '' : row('เลือกบริการ', 'เริ่มจากสิ่งที่อยากทำ', 'services', 'search', 'curated')
    ]],
    ['member', 'สมาชิกและสิทธิประโยชน์', [
      privateMode ? row('พื้นที่ SĪGIL', 'ตรวจสิทธิ์สมาชิก', 'access', 'lock', 'sigil') : '',
      row('สมาชิกและสิทธิ์', 'ระดับ วันหมดอายุ และการต่ออายุ', 'membership', 'card'),
      privateMode ? row('Black Card', 'บัตรและช่องทางดูแลสมาชิก', 'black-card', 'card') : row('Red Card', 'สมาชิกและสิทธิ์', 'red', 'card'),
      row('Care Back และคูปอง', 'สิทธิ์ที่ใช้ได้ตอนนี้', 'care', 'gift')
    ]],
    ['story', 'เรื่องราวและผู้ช่วย', [
      row('ผู้ช่วยหลัก', 'เลือกหรือเปลี่ยน ประวัติยังอยู่ครบ', 'companions', 'user'),
      row('ผู้ช่วยสมาชิก', 'Kenji · Member Concierge', 'concierge', 'chat'),
      row(privateMode ? 'TMIB · เรื่องราวอีกด้าน' : 'TMIB · เรื่องราวปีสี่', privateMode ? 'หลังปีสี่ · SĪGIL' : 'HIEI Y4', 'story', 'book'),
      row('About / End Credits', 'เบื้องหลังช่วงเวลาของคุณ', 'about', 'book')
    ]],
    ['account', 'บัญชี', [
      row('โปรไฟล์', 'ข้อมูลบัญชี', 'profile', 'user'),
      row('Recovery', 'เข้าใช้งานไม่ได้ / ให้ช่วยดูแล', 'recovery', 'shield'),
      row('การตั้งค่า', 'การแจ้งเตือนและความเป็นส่วนตัว', 'settings'),
      row('เขียนรีวิวตัวอย่าง', 'ทดลองแบบฟอร์ม ไม่มีการส่งจริง', 'feedback', 'star'),
      row('กลับหน้าเปิด', '', 'entry', 'back', 'curated')
    ]]
  ].map(([id, heading, rows]) => [id, heading, rows.filter(Boolean)]);
  const folds = (privateMode, openFirst) => `<section class="next-folds" aria-label="เมนูทั้งหมด">${menuGroups(privateMode).map(([id, heading, rows], index) => fold(id, heading, rows, openFirst && index === 0)).join('')}</section>`;

  opening = function(type) {
    const privateMode = type === 'sigil', modelMode = type === 'model';
    return `<div class="next-opening"><header class="next-mast">${brand(privateMode)}<span class="next-location">BANGKOK<br>THAILAND</span></header>
      <section class="next-cover ${privateMode ? 'private-cover' : ''}" data-ad-slot="entry-editorial">
        ${image(privateMode ? 'cinema/sigil-underground-door.webp' : modelMode ? 'assets/tart-public.webp' : publicHeroFile(), privateMode ? 'ทางเข้าสู่ SĪGIL' : modelMode ? 'TarT · MY MODEL' : 'HITO HIEI HIRO HIMA', 'fetchpriority="high"')}
        <div class="next-cover-caption"><span class="eyebrow">${privateMode ? 'THE PRIVATE EDITION' : modelMode ? 'YOUR NEXT CHAPTER' : 'A WORLD OF GOOD COMPANY'}</span><h1>${privateMode ? 'Your world.<br><i>Privately.</i>' : modelMode ? 'Your talent.<br><i>Next chapter.</i>' : 'Good company.<br><i>Great stories.</i>'}</h1><p>${privateMode ? 'พื้นที่ส่วนตัว สำหรับช่วงเวลาของคุณ' : modelMode ? 'พื้นที่ของคุณ และโอกาสครั้งต่อไป' : 'เรื่องราว ผู้คน และช่วงเวลาที่เป็นคุณ'}</p></div>
      </section>
      <section class="next-entry-actions">${btn(privateMode ? 'เข้าสู่ SĪGIL' : modelMode ? 'เข้าสู่ MY MODEL' : 'เข้าสู่ MY MMD', privateMode ? 'access' : modelMode ? 'model-home' : 'line', false, type)}
        <div class="next-worlds"><button data-go="entry" data-world="curated">CURATED</button><span>/</span><button data-go="sigil-entry" data-world="sigil">SĪGIL</button><span>/</span><button data-go="model-entry" data-world="model">MY MODEL</button></div>
        <p class="next-preview-label">DESIGN PREVIEW · ข้อมูลจำลอง</p></section></div>`;
  };

  homePage = function(privateMode) {
    const allowed = !privateMode || state.access === 'active';
    const headline = privateMode ? 'เวลาของคุณ<br><em>ให้ผมดูแล</em>' : 'ทุกวัน มีเรื่องดี ๆ<br><em>ให้พบกัน</em>';
    return `<section class="next-home-hero ${privateMode ? 'next-private-hero' : ''}">
      ${image(privateMode ? sigilHeroFile() : publicHeroFile(), privateMode ? 'Kenji · SĪGIL NOW' : 'สี่หนุ่ม · MMD NOW', 'fetchpriority="high"')}
      <div class="next-hero-top"><span>${privateMode ? 'YOUR PRIVATE HOME' : 'THE CURATED EDIT'}</span><span>01 / ${privateMode ? 'PRIVATE' : 'NOW'}</span></div>
      <div class="next-hero-copy"><span class="eyebrow">${privateMode ? 'SĪGIL NOW' : 'MMD NOW'}</span><h1>${headline}</h1><button class="next-hero-link" data-go="${privateMode ? 'concierge' : 'news'}">${privateMode ? 'ให้ Kenji ดูแล' : 'เปิดเรื่องราว'} ${icon('arrow')}</button></div>
    </section>
    <div class="next-ticker" aria-hidden="true"><span>${privateMode ? 'DISCRETION / PERSONAL ATTENTION / YOUR OWN PACE' : 'AGENCY / CASTING / PRODUCTION HOUSE / BANGKOK'}</span></div>
    <section class="next-member-strip"><div><small>พื้นที่สมาชิก</small><strong>${allowed ? 'บัญชีตัวอย่าง' : 'รอตรวจสิทธิ์'}</strong></div><button data-go="${allowed ? 'membership' : 'access'}">${allowed ? 'ดูสถานะสมาชิก' : 'ตรวจสิทธิ์'} ${icon('arrow')}</button></section>
    ${title('YOUR NEXT MOMENT', 'วันนี้ ให้ดูแลเรื่องไหน')}
    <div class="next-actions"><button class="next-action-primary" data-go="booking">${icon('search')}<strong>ค้นหาและจอง</strong><small>เริ่มจากคนที่คุณสนใจ</small>${icon('arrow')}</button><button data-go="history">${icon('calendar')}<strong>งานของฉัน</strong><small>ทุกนัดหมาย ในที่เดียว</small>${icon('arrow')}</button></div>
    ${title('YOUR SPACE', 'เมนูของคุณ', 'แตะเพื่อพับหรือขยาย ไม่ต้องเปลี่ยนหน้า')}${folds(privateMode, false)}
    ${title('BY YOUR SIDE', 'คนที่เข้ากับคุณ', 'เลือกผู้ช่วยหลักได้ เปลี่ยนเมื่อไรก็ได้')}${cast(privateMode)}
    ${privateMode ? banner('cinema/sigil-underground-door.webp', 'SĪGIL MEMBERSHIP', 'A private world.<br>Yours to discover.', 'ดูบัตรและสิทธิ์', 'black-card', 'next-membership-teaser') : banner('assets/yuki-building.webp', 'THE PEOPLE / YUKI', 'เบื้องหลัง<br>ความร่วมมือที่ดี', 'รู้จักฝ่าย Partner', 'article', 'next-yuki')}
    <button class="next-world-door" data-go="${privateMode ? 'home' : 'sigil-entry'}" data-world="${privateMode ? 'curated' : 'sigil'}"><span>${privateMode ? 'THE CURATED EDIT' : 'THE PRIVATE EDITION'}</span><strong>${privateMode ? 'กลับ Curated' : 'อีกด้านของช่วงเวลาคุณ'} ${icon('arrow')}</strong></button>
    ${footer()}`;
  };

  const previousMenuPage = menuPage;
  menuPage = function() {
    if (world === 'model') return previousMenuPage();
    const privateMode = world === 'sigil';
    const memberMenu = `${head('YOUR SPACE', 'เมนูทั้งหมด', 'ทุกเรื่องของคุณอยู่ที่นี่')}${row(privateMode ? 'SĪGIL News' : 'MMD Now', 'ข่าวสารสำหรับสมาชิก', privateMode ? 'sigil-home' : 'home', 'home', world)}${folds(privateMode, true)}`;
    if (typeof RT !== 'undefined' && RT.rt.session === 'ok') return memberMenu;
    return `${memberMenu}${section('MY MODEL')}${lvAction('เปิดพื้นที่ Model จำลอง', 'model', true)}<p class="feedback-copy">สลับบทบาทเพื่อดูขั้นตอนในแท็บนี้ ไม่มีบัญชีหรือคิวงานจริง</p>`;
  };

  carePage = function() {
    return `<section class="next-care-hero">${image('legacy/care-mobile.webp', 'สี่หนุ่ม · Six Years Care Back')}<div><span class="eyebrow">SIX YEARS · WITH YOU</span><h1>Care<br><em>Back.</em></h1><p>เรื่องดี ๆ ของเรา<br>มีคุณอยู่ด้วยเสมอ</p></div></section>
      <div class="next-care-intro"><span class="next-small-index">01 / WITH CARE</span><h2>คำอวยพรเล็ก ๆ<br>ที่มีความหมาย</h2><p>ฝากข้อความในแบบของคุณ แล้วดูข้อเสนอ<br>และสิทธิ์ที่ตรวจสอบแล้วในพื้นที่สมาชิก</p></div>
      ${btn('เริ่มเขียนคำอวยพร', 'wish')}${row('คูปองของคุณ', 'ตรวจเงื่อนไขจากสิทธิ์ของคุณ', 'coupon', 'gift')}
      <section class="next-memories" aria-label="ภาพเดิมจาก Six Years Care Back">${['one', 'four'].map((chapter, index) => `<figure>${image(`legacy/care-year-${chapter}.webp`, ['Care Back · ปีหนึ่ง', 'Care Back · ปีสี่'][index], 'loading="lazy"')}<figcaption>${['YEAR ONE', 'YEAR FOUR'][index]}</figcaption></figure>`).join('')}</section>
      ${note('พรีวิวหน้าตา · ไม่ออกคูปองหรือเปลี่ยนสิทธิ์จริง')}${btn('กลับหน้าหลัก', 'home', true, 'curated')}`;
  };

  modelHome = function() {
    const jobs = lvModelRequests();
    return `<section class="next-home-hero next-model-hero">${image('assets/tart-public.webp', 'TarT · MY MODEL')}<div class="next-hero-top"><span>MY MODEL</span><span>YOUR WORKSPACE</span></div><div class="next-hero-copy"><span class="eyebrow">WITH TART</span><h1>งานที่ใช่<br><em>เริ่มจากคุณ</em></h1><p>โอกาส ความพร้อม และทุกนัดหมาย</p></div></section>
      <section class="next-member-strip"><div><small>WHITE · บัญชีจำลอง</small><strong>${jobs.length} คำขอในแท็บนี้</strong></div><button data-go="model-availability">แจ้งความพร้อม ${icon('arrow')}</button></section>
      ${title('YOUR NEXT CHAPTER', 'พร้อมสำหรับงานต่อไป')}
      <div class="next-actions"><button data-go="model-jobs">${icon('calendar')}<strong>งานของฉัน</strong><small>คำขอและรายละเอียดงาน</small>${icon('arrow')}</button><button data-go="model-profile">${icon('user')}<strong>โปรไฟล์</strong><small>ข้อมูลและผลงานของคุณ</small>${icon('arrow')}</button></div>
      ${row('ความพร้อมของคุณ', 'วันเวลาและรายละเอียดที่ควรรู้', 'model-availability', 'clock')}${row('Recovery', 'ขอความช่วยเหลือ', 'recovery', 'shield')}${lvAction('กลับฝั่งลูกค้า', 'customer', true)}${footer()}`;
  };

  function accessPage(privateMode) {
    return `<section class="next-access"><div class="next-access-photo">${image(privateMode ? 'booking-art/checking-access.webp' : 'assets/boss-per-welcome.webp', privateMode ? 'Kenji' : 'Boss Per')}<span>${privateMode ? 'KENJI / PRIVATE CONCIERGE' : 'PER / A PERSONAL WELCOME'}</span></div><div class="next-access-copy"><span class="eyebrow">${privateMode ? 'SĪGIL · PRIVATE ACCESS' : 'YOUR WORLD, PERSONALLY'}</span><h1>${privateMode ? 'พื้นที่ส่วนตัวของคุณ' : 'เข้าสู่ MY MMD'}</h1><p>${privateMode ? 'เริ่มจากตรวจสิทธิ์ แล้วผมจะดูแลคุณต่อครับ' : 'เรื่องราว สิทธิ์สมาชิก และทุกนัดหมายของคุณ'}</p>
      ${privateMode ? `<label class="field next-demo-select"><span>บัญชีสำหรับทดสอบหน้าตา</span><select id="access-scenario"><option value="active">มีสิทธิ์ · จำลอง</option><option value="denied">ไม่มีสิทธิ์ · จำลอง</option><option value="error">ตรวจไม่สำเร็จ · จำลอง</option><option value="pending">รอผลตรวจ · จำลอง</option></select></label>${uiButton('ตรวจสิทธิ์จำลอง', 'check-access')}` : `<button class="primary" data-next="demo-login">ทดลองเข้าใช้งาน ${icon('arrow')}</button>`}
      <p class="next-preview-label">พรีวิวขั้นตอน · ไม่ใช่การยืนยัน LINE จริง</p></div></section>`;
  }

  const chapter = (number, label) => `<p class="next-chapter"><span>${number}</span>${label}</p>`;

  // About: the same spine in both worlds (Per -> Kenji -> four Companions), then each world's own chapter.
  // Curated closes on the partners and Year Four; SĪGIL goes underground. Year Four and SĪGIL-after-Year-Four stay separate stories.
  function credits() {
    const privateMode = world === 'sigil';
    const handoff = `<section class="next-people-story">${chapter('01', 'THE PEOPLE')}<h2>เริ่มจากเปอร์<br>ดูแลต่อโดย Kenji</h2><div class="next-people-pair${privateMode ? ' is-solo' : ''}">${privateMode ? '' : `<figure>${image('assets/boss-per-welcome.webp', 'เปอร์ · ผู้ก่อตั้ง MMD Privé', 'loading="lazy"')}<figcaption>BOSS PER</figcaption></figure>`}<figure>${image(privateMode ? 'booking-art/checking-access.webp' : 'assets/kenji-mmd-prive-suit-v2.webp', privateMode ? 'Kenji ในชุดดำที่โต๊ะทำงาน SĪGIL' : 'Kenji ในสูทกรมเข้ม', `loading="lazy"${privateMode ? ' class="is-wide"' : ''}`)}<figcaption>KENJI</figcaption></figure></div><p>${privateMode ? 'ผมจะดูแลรายละเอียดและประสานคำขอ ส่วน Companion ที่คุณเลือกจะมาร่วมช่วงเวลาของคุณในวันงาน' : 'เปอร์ส่งต่อให้ Kenji ดูแลรายละเอียดและประสานคำขอ ส่วน Companion ที่คุณเลือกจะมาร่วมช่วงเวลาของคุณในวันงาน'}</p></section>`;
    const companions = `<section class="next-people-story">${chapter('02', 'BY YOUR SIDE')}<h2>คนที่อยู่ข้างคุณ</h2>${cast(privateMode)}</section>`;
    const ownChapters = privateMode
      ? `<section class="next-people-story">${chapter('03', 'THE HIDDEN LAYER')}<h2>ลึกลงไป<br>ในโลกของ SĪGIL</h2>${image('legacy/sigil-access-scene.webp', 'โต๊ะหินดำและโคมไฟในห้องใต้ดิน SĪGIL', 'loading="lazy"')}<p>พื้นที่ส่วนตัวของเรื่องราว และการดูแลที่อยู่ใกล้คุณขึ้น</p>${banner('assets/sigil-space.webp', 'TMIB · หลังปีสี่', 'เรื่องราวหลังประตูลิฟท์', 'เปิดหน้าเรื่องราว', 'story', 'next-sigil-story')}</section>`
      : `<section class="next-people-story">${chapter('03', 'THE OTHER SIDE')}<h2>อีกด้านของการร่วมงาน</h2><div class="next-people-pair"><figure>${image('assets/yuki-building.webp', 'Yuki · Partner', 'loading="lazy"')}<figcaption>YUKI · PARTNER</figcaption></figure><figure>${image('assets/tart-public.webp', 'TarT · MY MODEL', 'loading="lazy"')}<figcaption>TART · MY MODEL</figcaption></figure></div></section><section class="next-people-story">${chapter('04', 'YEAR FOUR')}<h2>เรื่องราวปีสี่</h2>${banner('story/hiei-y4-card.webp', 'TMIB · YEAR FOUR', 'HIEI', 'เปิดหน้าเรื่องราว', 'story', 'next-hiei-story')}</section>`;
    return `<section class="next-credits"><div class="next-credits-scene">${image(privateMode ? 'cinema/sigil-underground-door.webp' : 'cinema/mmd-interior.webp', '')}<span>${privateMode ? 'THE PRIVATE WORLD' : 'AGENCY · CASTING · PRODUCTION HOUSE'}</span></div>
      <div class="next-credit-body"><span class="eyebrow">ABOUT</span><h1>Behind<br><em>your moments.</em></h1><p>ทุกช่วงเวลา มีเรื่องราวอยู่เบื้องหลัง</p>
      ${handoff}${companions}${ownChapters}
      <div class="next-credit-list">${['Original Concept', 'Story Writer', 'Character Design', 'Worldbuilding', 'Art Direction', 'Visual Development', 'Creative Direction'].map(x => `<p>${x}<span>Per</span></p>`).join('')}</div><p class="next-credit-slogan">Discreet by desire,<br><em>Elegance by choice.</em></p><strong class="next-by-per">By Per</strong>${btn(privateMode ? 'กลับหน้าหลัก' : 'กลับ MY MMD', home(), true)}</div></section>`;
  }

  // SĪGIL after Year Four: lift -> first down -> the four. Only what the author has confirmed; no invented order for the other three.
  function sigilStory() {
    return `${head('TMIB · หลังปีสี่', 'เรื่องราวหลังประตูลิฟท์', 'SĪGIL · HITO · HIEI · HIRO · HIMA')}
      <section class="next-chapter-block">${chapter('01', 'THE LIFT')}<figure class="next-episode">${image('assets/sigil-space.webp', 'ประตูลิฟท์ดำและปุ่มเรียก', 'loading="lazy"')}<figcaption>ทางลงสู่พื้นที่ SĪGIL</figcaption></figure><p>แตะการ์ด แล้วลงไปยังที่ปลอดภัยใต้ดิน ลิฟต์มีปุ่มลง แต่ไม่มีชั้นให้เลือก</p></section>
      <section class="next-chapter-block">${chapter('02', 'FIRST DOWN')}<h2>HIEI เป็นคนแรก<br>ที่ลงมา</h2><figure class="next-episode">${image('assets/hiei.webp', 'HIEI หลังปีสี่ · SĪGIL', 'loading="lazy"')}<figcaption>HIEI · หลังปี 4 · SĪGIL</figcaption></figure><figure class="next-episode">${image('legacy/sigil-private-invitation.webp', 'จดหมายลับสีดำบนโต๊ะไม้', 'loading="lazy"')}<figcaption>จดหมายลับ · pin · Black Card</figcaption></figure></section>
      <section class="next-chapter-block">${chapter('03', 'THE FOUR')}<h2>ทั้งสี่คนใน SĪGIL</h2><div class="next-trio">${['hito', 'hiro', 'hima'].map(n => `<figure>${image(`lv15/sigil/${n}.webp`, `${n.toUpperCase()} หลังปี 4 · SĪGIL`, 'loading="lazy"')}<figcaption>${n.toUpperCase()}</figcaption></figure>`).join('')}</div><details class="next-alt"><summary>HITO · ภาพ Final อีกมุม</summary>${image('assets/hito-alt.webp', 'HITO Final 4', 'loading="lazy"')}</details></section>
      <p class="next-note">ส่วนนี้เป็นพื้นที่ Editorial แยกจากรายชื่อนายแบบที่จองได้</p>${btn('กลับหน้าหลัก', home(), true)}`;
  }

  const bookingArtwork = {
    schedule: 'kenji-booking/private-concierge.webp',
    review: 'booking-art/request-received.webp',
    request: 'booking-art/request-received.webp'
  };

  function bookingCover() {
    const privateMode = world === 'sigil';
    return `<section class="kenji-booking-cover ${privateMode ? 'is-private' : 'is-curated'}">
      <div class="kenji-booking-photo"><picture>${privateMode ? '' : '<source media="(min-width: 760px)" srcset="kenji-booking/curated-desktop.webp">'}${image(privateMode ? 'booking-art/checking-access.webp' : 'kenji-booking/curated-mobile.webp', privateMode ? 'Kenji ตรวจรายละเอียดที่โต๊ะทำงาน SĪGIL' : 'Kenji ในชุดสูทสีน้ำเงินที่ MMD', 'fetchpriority="high"')}</picture><span class="kenji-scene-label">KENJI <span>YOUR PERSONAL CONCIERGE</span></span><span class="kenji-scene-number">01 — 04</span></div>
      <div class="kenji-booking-copy"><span class="eyebrow">${privateMode ? 'SĪGIL / PRIVATE BOOKING' : 'MY MMD / CURATED BOOKING'}</span><h1>คนที่ใช่<br><em>ในเวลาของคุณ</em></h1><p>เลือกคนที่คุณสนใจ แล้วผมจะช่วย<br>ดูแลรายละเอียดต่อให้ครับ</p><a class="primary" href="#booking-workspace">เริ่มเลือก Model ${icon('arrow')}</a><span class="kenji-booking-fine">เลือกคนก่อน · ระบุรายละเอียดและงบในขั้นถัดไป</span></div>
    </section>`;
  }

  bookingWelcome = function() {
    const src = world === 'sigil' ? 'kenji-booking/private-concierge.webp' : 'assets/kenji-mmd-prive-suit-v2.webp';
    return `<aside class="booking-welcome"><div class="booking-kenji-photo">${image(src, 'Kenji · ผู้ดูแลคำขอ')}</div><div><div class="eyebrow">BOOK WITH KENJI</div><p>เลือกคนที่สนใจก่อนได้ครับ<br>รายละเอียดและงบค่อยคุยต่อ</p></div></aside>`;
  };

  content = function() {
    if (current === 'line') return accessPage(false);
    if (current === 'access') return accessPage(true);
    if (current === 'about') return credits();
    if (current === 'story' && world === 'sigil') return sigilStory();
    if (current === 'story' && world !== 'sigil') return `${head('TMIB · YEAR FOUR', 'เรื่องราวปีสี่', 'HITO · HIEI · HIRO · HIMA')}${banner('story/hiei-y4-card.webp', 'YEAR FOUR / HIEI', 'HIEI', 'เปิดหน้าตอน', 'hiei-y4', 'next-hiei-story')}${btn('กลับหน้าหลัก', home(), true)}`;
    if (current === 'hiei-y4') return `${head('TMIB · YEAR FOUR', 'HIEI')}<figure class="next-episode">${image('story/hiei-y4-hero.webp', 'HIEI เดินผ่านหน้าต่างในทางเดินหิน')}<figcaption>HIEI / YEAR FOUR</figcaption></figure><figure class="next-episode">${image('story/hiei-y4-scene.webp', 'HIEI เดินพ้นซุ้มประตูหิน', 'loading="lazy"')}<figcaption>ทางเดินปีสี่</figcaption></figure>${btn('กลับหน้ารวมเรื่องราว', 'story', true)}`;
    const page = previousContent();
    if (current === 'booking' || current === 'booking-assist') {
      return `${bookingCover()}<div id="booking-workspace" class="kenji-booking-workspace">${page}</div>`;
    }
    if (world !== 'sigil') return page;
    if (bookingArtwork[current]) return `<figure class="kenji-step-scene">${image(bookingArtwork[current], 'Kenji · ผู้ดูแลรายละเอียดคำขอของคุณ')}<figcaption>KENJI / AT YOUR SERVICE</figcaption></figure>${page}`;
    return page;
  };
  bookingHeader = function() {
    return `<header class="next-mast next-booking-mast"><button class="icon-btn" data-go="${home()}" aria-label="กลับหน้าหลัก">${icon('back')}</button>${brand()}<span class="next-section-tag">BOOKING</span></header>`;
  };
  bind = function() {
    previousBind();
    app.querySelector('[data-next="demo-login"]')?.addEventListener('click', () => go('home', 'curated'));
  };
  render = function() {
    previousRender();
    app.classList.add('next-lv');
    app.classList.toggle('kenji-booking-flow', ['booking','booking-assist','schedule','review','receipt','request','history','booking-checking','booking-denied','booking-error','booking-uncertain'].includes(current));
    app.querySelectorAll('.loading-preview > img, .private-card-art > img').forEach(logo => {
      // Light Curated surfaces take the approved gold-black 2027 lockup; the white wordmark disappears on cream.
      logo.outerHTML = world === 'curated' && logo.parentElement.classList.contains('loading-preview')
        ? '<img class="next-brand-light" src="brand/mmd-2027-gold-black.webp" alt="MMD Privé">'
        : brand();
    });
    const mast = app.querySelector('.mast:not(.next-mast)');
    if (mast) {
      mast.className = 'next-mast';
      mast.innerHTML = `<button class="next-home-mark" aria-label="กลับหน้าหลัก">${brand()}</button><div class="next-mast-right"><span>${world === 'sigil' ? 'PRIVATE' : world === 'model' ? 'MY MODEL' : 'CURATED'}</span><button class="icon-btn next-menu" aria-label="เมนู">${icon('menu')}</button></div>`;
      mast.querySelector('.next-home-mark').onclick = () => go(home());
      mast.querySelector('.next-menu').onclick = () => go('menu');
    }
    // The review flag remains visible; no preview entitlement is accepted by a server.
    app.querySelectorAll('.preview-note').forEach(el => el.remove());
    if (world === 'sigil') {
      const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement.closest('script,style')) continue;
        node.textContent = node.textContent.replace(/กลับ MY MMD/g, 'กลับหน้าหลัก').replace(/MMD NOW/g, 'SĪGIL NEWS').replace(/MMD PRIVÉ/g, 'SĪGIL').replace(/MY MMD/g, 'SĪGIL').replace(/รอ MMD ตรวจสอบ/g, 'รอผมตรวจรายละเอียด').replace(/ทีมงาน/g, 'ผม');
      }
    }
    document.title = `${world === 'sigil' ? 'SĪGIL' : world === 'model' ? 'MY MODEL' : 'MY MMD'} · Next LV · Design Preview`;
    document.querySelectorAll('main > section, .next-heading, .next-story').forEach(el => el.classList.add('next-reveal'));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    requestAnimationFrame(() => app.classList.add('next-ready'));
  };
  // Keep art-directed mobile/desktop sources in sync on orientation changes.
  publicHeroMedia.addEventListener?.('change', () => {
    app.querySelectorAll('.next-cover > img, .next-home-hero > img').forEach(img => {
      if (img.getAttribute('src')?.startsWith('approved-ae-20261119/A0')) {
        img.setAttribute('src', publicHeroFile());
      }
    });
  });
  render();
})();
