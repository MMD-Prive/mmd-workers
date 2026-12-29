'use strict';
/*
 * MY MMD V Final: Production overlay for signed-in members.
 * Loads after next-runtime.js and wraps content/bind once more. It changes only what
 * members see on the customer app; the staging design files stay unchanged.
 *
 * - SĪGIL never shows MMD, Per or Curated wording.
 * - A Curated member who opens SĪGIL gets an invitation page, not "access granted".
 * - Members never see the CURATED / SĪGIL / MY MODEL switch or MY MODEL pages.
 * - Menu items that would open a "coming soon" page are removed (Recovery goes to Kenji,
 *   Black Card goes to the membership card).
 * - Care Back wishes go to the live campaign page.
 * - No primary-companion choice anywhere (owner, 10 Dec: it confused members).
 * - SĪGIL Home is two things: SĪGIL NOW and booking (spec or "find for me").
 *   A member with a current booking sees it first, as a dashboard, read from the
 *   live /api/member/app/session/current and /api/member/app/attention.
 */
(() => {
  if (typeof RT === 'undefined' || typeof content !== 'function' || typeof bind !== 'function') return;
  const R = RT;
  const CARE_BACK_WISH_URL = '/promotion/6-years-care-back';
  const SESSION_CURRENT = '/api/member/app/session/current';
  const ATTENTION = '/api/member/app/attention';
  const COMPANION_VIEWS = new Set(['companions', 'companion-saved']);
  const RETARGET = { 'black-card': 'membership', recovery: 'concierge' };
  const ok = () => R.rt.session === 'ok';
  const arrow = () => (typeof icon === 'function' ? icon('arrow') : '');

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const invitation = () => `<section class="next-access"><div class="next-access-photo"><img src="booking-art/checking-access.webp" alt="Kenji"></div><div class="next-access-copy"><span class="eyebrow">SĪGIL · BY INVITATION</span><h1>พื้นที่ส่วนตัว</h1><p>SĪGIL เปิดเฉพาะสมาชิกที่ได้รับเชิญครับ ถ้าสนใจ ให้ Kenji ช่วยดูให้ได้เลย</p>${btn('คุยกับ Kenji', 'concierge')}${btn('กลับ MMD NOW', 'home', true, 'curated')}</div></section>`;

  // Views a member must not land on are swapped before the skin picks its layout.
  const priorRender = render;
  render = function () {
    if (ok()) {
      const sigilMember = R.rt.brand === 'sigil';
      if (/^model-/.test(current) || COMPANION_VIEWS.has(current)) current = sigilMember ? 'sigil-home' : 'home';
      if (current === 'sigil-entry' && !sigilMember) current = 'access';
      if (current === 'article' && sigilMember) current = 'news';
    }
    return priorRender();
  };

  const priorContent = content;
  content = function () {
    if (ok() && current === 'access' && R.rt.brand !== 'sigil') return invitation();
    return priorContent();
  };

  // SĪGIL copy: the Partner story and Per's welcome belong to MMD.
  function sigilCopy() {
    app.querySelectorAll('[data-go="article"]').forEach((el) => el.remove());
    app.querySelectorAll('[data-go="membership"]').forEach((el) => { if (/BOSS\s*PER|เปอร์/i.test(el.textContent)) el.remove(); });
    app.querySelectorAll('h1, h2').forEach((el) => { if (/เปอร์/.test(el.textContent)) el.innerHTML = 'คนที่ดูแลคุณ<br>คือ Kenji'; });
    const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const v = n.nodeValue;
      const next = v.replace(/CURATED EXPERIENCES/g, 'PRIVATE EXPERIENCES').replace(/\s*ของ MMD/g, '');
      if (next !== v) n.nodeValue = next;
    }
  }

  function careBackWish() {
    app.querySelectorAll('.hint').forEach((el) => { if (/การฝากคำอวยพรใน/.test(el.textContent)) el.remove(); });
    if (app.querySelector('[data-vf-wish]')) return;
    const link = document.createElement('a');
    link.className = 'primary';
    link.dataset.vfWish = '';
    link.href = CARE_BACK_WISH_URL;
    link.innerHTML = `ฝากคำอวยพรปีที่ 6${arrow()}`;
    const anchor = app.querySelector('.wish-art');
    if (anchor) anchor.after(link); else app.querySelector('main')?.prepend(link);
  }

  // ---------- SĪGIL Home: NOW + booking, dashboard when there is a booking ----------
  const STATE_TH = {
    confirmed: 'ยืนยันแล้ว', preparing: 'กำลังเตรียมตัว', en_route: 'กำลังเดินทาง', nearby: 'ใกล้ถึงแล้ว',
    arrived: 'ถึงแล้ว', met_customer: 'พบกันแล้ว', final_payment_pending: 'รอตรวจการชำระเงิน',
    final_payment_confirmed: 'ชำระเงินแล้ว', work_started: 'เริ่มงานแล้ว', in_progress: 'กำลังดูแล',
    work_finished: 'เสร็จงานแล้ว', separated: 'แยกย้ายแล้ว',
  };
  const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const thaiDate = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${Number(m[3])} ${TH_MONTHS[Number(m[2]) - 1]} ${Number(m[1]) + 543}` : '';
  };
  const safeUrl = (v) => {
    try {
      const u = new URL(String(v || ''), location.origin);
      return u.protocol === 'https:' && ['mmdbkk.com', 'www.mmdbkk.com'].includes(u.hostname) && !u.username && !u.password ? u.href : '';
    } catch { return ''; }
  };
  const readJson = async (path) => {
    const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json' } });
    if (res.status === 204) return { none: true };
    const body = res.ok ? await res.json() : null;
    if (!body || typeof body !== 'object') throw Error('unreadable');
    return body;
  };
  let booking = null; // null = not read yet · { session, items } once read
  let bookingRead = null;
  function readBooking() {
    if (bookingRead || !ok()) return;
    bookingRead = (async () => {
      const [session, attention] = await Promise.allSettled([readJson(SESSION_CURRENT), readJson(ATTENTION)]);
      const s = session.status === 'fulfilled' && !session.value.none && typeof session.value.sessionId === 'string' ? session.value : null;
      const items = attention.status === 'fulfilled' && attention.value.ok === true && Array.isArray(attention.value.items) ? attention.value.items : [];
      booking = { session: s, items };
      if (current === 'sigil-home') render();
    })().catch(() => { booking = { session: null, items: [] }; });
  }

  function dashboardCard() {
    const s = booking?.session;
    const items = (booking?.items || []).map((i) => ({ title: String(i.title || ''), label: String(i.label || ''), url: safeUrl(i.url) })).filter((i) => i.title && i.url);
    if (!s && !items.length) return '';
    const state = String(s?.lifecycle || '').trim().toLowerCase();
    const model = s?.model?.displayAllowed === true ? String(s.model.displayName || '').trim() : '';
    const meta = s ? [thaiDate(s.jobDate), String(s.jobTimeLabel || '').trim(), String(s.locationDisplay || '').trim()].filter(Boolean).join(' · ') : '';
    const todo = items.map((i) => `<a class="vf-dash-todo" href="${esc(i.url)}"><span>${esc(i.title)}</span><b>${esc(i.label || 'ดู')}${arrow()}</b></a>`).join('');
    return `<section class="vf-dash" aria-label="การจองของคุณ"><p class="eyebrow">YOUR BOOKING</p>${s ? `<div class="vf-dash-head"><h2>${esc(model || 'การจองของคุณ')}</h2><span class="vf-dash-state">${esc(STATE_TH[state] || 'กำลังดำเนินการ')}</span></div>${meta ? `<p class="vf-dash-meta">${esc(meta)}</p>` : ''}` : '<h2>เรื่องที่รอคุณอยู่</h2>'}${todo}<button type="button" class="vf-dash-more" data-vf-go="history">ดูงานของฉัน${arrow()}</button></section>`;
  }

  function bookingCard() {
    return `<section class="vf-book" aria-label="SĪGIL Booking"><p class="eyebrow">SĪGIL BOOKING</p><h2>จองในแบบของคุณ</h2><p>ระบุสเปคที่มี หรือให้เราค้นหาให้</p><a class="primary" href="${esc(R.bookingUrl('sigil'))}">เริ่มจอง${arrow()}</a></section>`;
  }

  function sigilHome() {
    const heading = (eyebrow) => [...app.querySelectorAll('.next-heading')].filter((el) => el.querySelector('.eyebrow')?.textContent.trim() === eyebrow);
    for (const el of [...heading('YOUR NEXT MOMENT'), ...heading('YOUR SPACE'), ...app.querySelectorAll('.next-actions, .next-folds, .next-membership-teaser')]) el.remove();
    const strip = app.querySelector('.next-member-strip');
    if (strip && !app.querySelector('.vf-book')) strip.insertAdjacentHTML('afterend', bookingCard());
    const dash = booking ? dashboardCard() : '';
    if (dash && !app.querySelector('.vf-dash')) (app.querySelector('.next-home-hero') || strip)?.insertAdjacentHTML('beforebegin', dash);
    app.querySelectorAll('[data-vf-go]').forEach((el) => { el.onclick = () => go(el.dataset.vfGo, world); });
  }

  // No primary-companion choice in either world.
  function noCompanions() {
    app.querySelectorAll('.next-people-story').forEach((el) => { if (el.querySelector('.next-cast')) el.remove(); });
    app.querySelectorAll('.next-heading').forEach((el) => { if (el.querySelector('.eyebrow')?.textContent.trim() === 'BY YOUR SIDE') el.remove(); });
    app.querySelectorAll('.companion-card, .next-cast, .companion-options').forEach((el) => el.remove());
  }

  const priorBind = bind;
  bind = function () {
    priorBind();
    if (!ok()) return;
    const sig = world === 'sigil';
    app.querySelectorAll('.next-worlds').forEach((el) => el.remove());
    if (sig) app.querySelectorAll('.next-world-door').forEach((el) => el.remove());
    app.querySelectorAll('[data-go]').forEach((el) => {
      let target = el.dataset.go;
      if (Object.hasOwn(RETARGET, target)) { target = RETARGET[target]; el.dataset.go = target; }
      // Curated members go straight to the SĪGIL invitation, not the SĪGIL opening page.
      if (!sig && target === 'sigil-entry') { target = 'access'; el.dataset.go = target; }
      const live = R.LIVE.has(target) || R.BOOKING.has(target) || Object.hasOwn(R.PAGES, target);
      if (!live || target === 'entry' || /^model-/.test(target) || COMPANION_VIEWS.has(target)) el.remove();
    });
    noCompanions();
    if (sig) sigilCopy();
    if (current === 'care') careBackWish();
    if (sig && current === 'sigil-home') { sigilHome(); readBooking(); }
  };

  if (R.rt.session !== 'checking') render();
})();
