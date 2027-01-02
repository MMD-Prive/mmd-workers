// Public editorial only. Never derive links from customer fields or query strings.
export function socialClub() {
  'use strict';
  if (!/^https:\/\/(www\.)?mmdbkk\.com$/.test(location.origin) ||
      !/^\/my-mmd\/_vfinal\/[a-f0-9]{64}\/_(home|membership)$/.test(location.pathname) ||
      typeof RT === 'undefined' || typeof render !== 'function' || render.socialInstalled ||
      RT.isCustomerApp !== true || RT.isIsolatedQa === true) return;
  const covers = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
  const stories = [
    ['HIMA','ชื่อบนแผ่นที่สอง','A name on the second sheet','第二张纸上的名字','hima','6b306ef3a08744133a581987_hima-y4-student-door'],
    ['HIRO','วันนั้น ฮิโระเป็นคนชวน','The day Hiro asked','那天，是他先开口','hiro','6b27a1b1611af0a040a1ad4a_tmib-hiro-lv11-opening'],
    ['TMIB','อ่านตอนที่ 5','Read episode 5','阅读第 5 集','act-001#ep05-public-reader','6b2c9d4c8a6ddb6ab92ce860_hp-festive-tmib-desktop']
  ];
  function sync() {
    const root = document.getElementById('app');
    if (!root) return;
    root.querySelectorAll('[data-social-club]').forEach(node => node.remove());
    const html = document.documentElement, state = RT.rt;
    if (state?.session !== 'ok' || state.brand !== 'curated' || html.dataset.mmdWorld !== 'public' ||
        html.dataset.mmdApp !== '2027' || !root.classList.contains('next-lv')) return;
    const view = root.dataset.view;
    const home = view === 'home', status = view === 'membership';
    const welcome = view === 'signup-success' && state.membership?.data?.access === 'granted';
    if (!home && !status && !welcome) return;
    const anchor = root.querySelector(home ? '[data-member-flush-nav]' : status ? 'main .member-card' : 'main [data-signup-success]');
    if (!anchor) return;
    const lang = html.lang.startsWith('zh') ? 3 : html.lang.startsWith('en') ? 2 : 1;
    const tr = (...a) => a[lang-1];
    const host = document.createElement('section');
    host.dataset.socialClub = view;
    host.setAttribute('aria-label','MMD Social Club');
    const box = host.attachShadow({mode:'open'});
    const el = (tag, parent, text) => {
      const n = document.createElement(tag);
      if (text) n.textContent = text;
      parent.append(n);
      return n;
    };
    el('style',box,`
      :host{display:block;margin:18px 0;min-width:0;max-width:100%;font:inherit}
      article{background:#0b1028;color:#f7f4ef;border-radius:22px;padding:20px;overflow:hidden}
      small{display:block;letter-spacing:.14em;color:#d7b477;font-size:11px}
      h2{font:400 27px/1.15 Georgia,serif;margin:10px 0}
      p{margin:8px 0 14px;font-size:14px}
      a{color:inherit;text-decoration:none;display:flex;align-items:center;gap:12px;min-height:44px;font-size:14px}
      a:focus-visible{outline:2px solid #d7b477;outline-offset:-2px}
      .story{background:#191d32;border-radius:15px;margin:10px 0;overflow:hidden;padding-right:10px}
      img{width:29%;aspect-ratio:1;object-fit:cover;object-position:50% 30%;flex:none}
      .story:first-child{display:block;padding:0 0 14px}
      .story:first-child img{width:100%;aspect-ratio:5/4;margin-bottom:10px}
      .story:first-child span{display:block;padding:0 15px}
      nav{display:flex;gap:16px;flex-wrap:wrap;color:#d7b477}
      @media(prefers-reduced-motion:no-preference){
        img{transition:transform .65s cubic-bezier(.22,.8,.28,1)}
        a:is(:hover,:focus-visible) img{transform:scale(1.035)}
        @supports(animation-timeline:view()){
          .story{animation:arrive linear both;animation-timeline:view();animation-range:entry 0% entry 40%}
          @keyframes arrive{from{opacity:.4;transform:translateY(14px)}to{opacity:1;transform:none}}
        }
      }`);
    const panel = el('article',box);
    function link(parent,url,key) {
      const a = el('a',parent);
      a.href = url;
      a.referrerPolicy = 'no-referrer';
      a.rel = 'noopener noreferrer';
      a.addEventListener('click', () => host.dispatchEvent(new CustomEvent('mmd:social-click',
        {bubbles:true,detail:{placement:view,content:key}})));
      return a;
    }
    el('small',panel,'MMD SOCIAL CLUB');
    if (home) {
      el('h2',panel,'The Other Side of MMD');
      el('p',panel,tr('เพราะบางมุม ต้องค่อย ๆ รู้จัก','Some things unfold slowly.','有些故事，值得慢慢了解。'));
      const list = el('div',panel);
      for (const row of stories) {
        const a = link(list,'https://www.mmdbkk.com/tmib/'+row[4],row[0]);
        a.className = 'story';
        const img = el('img',a);
        img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.onerror = () => img.remove();
        img.src = covers + row[5] + '.webp';
        const span = el('span',a);
        el('small',span,row[0]);
        span.append(row[lang]+' ↗');
      }
    } else if (welcome) {
      el('p',panel,tr('ยินดีต้อนรับครับ 🤍','Welcome 🤍','欢迎加入 🤍'));
      link(panel,'https://www.mmdbkk.com/tmib/act-001#ep05-public-reader','preview').textContent =
        tr('เปิด MMD Preview','Open MMD Preview','查看 MMD 预览')+' ↗';
    } else {
      el('p',panel,tr('ระหว่างที่รอใครบางคน…','While you wait…','在等待的时光里…'));
    }
    const nav = el('nav',panel);
    link(nav,'https://www.facebook.com/mmdprive.bkk','facebook').textContent = 'Facebook ↗';
    link(nav,'https://t.me/per_mmd','telegram').textContent = tr('คุยทาง Telegram','Contact on Telegram','通过 Telegram 联系')+' ↗';
    anchor.after(host);
  }
  const original = render;
  function enhanced(...args) {
    const result = original.apply(this,args);
    try { sync(); } catch { /* Presentation must never block membership actions. */ }
    return result;
  }
  Object.assign(enhanced,original);
  Object.defineProperty(enhanced,'socialInstalled',{value:true});
  if (original.memberFlushHomeLinkInstalled) Object.defineProperty(enhanced,'memberFlushHomeLinkInstalled',{value:true});
  render = enhanced;
  sync();
}

// Only approved public post permalinks belong here. No lookup by display name.
const approved = new Map();
export function profileSocial(html,id,lang) {
  const posts = approved.get(id);
  if (!posts?.length) return html;
  const links = posts.filter(p => p.approved === true && /^(?:https:\/\/www\.instagram\.com\/p\/[\w-]+\/?|https:\/\/x\.com\/\w+\/status\/\d+|https:\/\/t\.me\/\w+\/\d+)$/.test(p.url))
    .map(p => '<a rel="noopener noreferrer" referrerpolicy="no-referrer" href="'+p.url+'">'+
      ({'www.instagram.com':'Instagram','x.com':'X','t.me':'Telegram'})[new URL(p.url).hostname]+' ↗</a>');
  if (!links.length) return html;
  const title = lang === 'en' ? 'Get to know him' : lang === 'zh' ? '进一步了解他' : 'อยากรู้จักเขาอีกสักนิดไหมครับ';
  return html.replace('<details class="fold kenji">','<section class="fold"><h2>'+title+'</h2>'+links.join(' · ')+'</section>$&');
}
