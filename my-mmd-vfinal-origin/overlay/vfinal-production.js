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

  // Only the two account-scoped IDs belong to the campaign.
  // Keep the original bridge, failure states and ordinary wallet tickets.
  const premiumId = 'care-back-premium90';
  const pairId = 'care-back-1plus1';
  const bangkok = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric'
  });
  function expiry(value) {
    if (!/^\d{4}-\d\d-\d\d$/.test(value || '')) return '';
    const date = new Date(value);
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? bangkok.format(date) : '';
  }
  const terms = (title, text) => `<details><summary>${title}</summary><p>${text}</p></details>`;
  const receiptRef = /^cb90-[a-f0-9]{64}$/;
  const couponPath = '/my-mmd/home?view=coupon';
  const receiptRefs = () => new URLSearchParams(window.location.search).getAll('ref');

  R.readReceiptStatus = () => {
    const refs = receiptRefs();
    if (!refs.length) return null; // Regular wallet still goes through the bridge.
    if (refs.length !== 1 || !receiptRef.test(refs[0])) return {resolution:'resolved',items:[]};
    return fetch('/api/member/app/coupons?status='+refs[0], {
      method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
    }).then(async response => {
      const body = response.ok && await response.json();
      if (body?.ok !== true || body.data?.resolution !== 'resolved' || !Array.isArray(body.data.coupons))
        throw Error('receipt_unavailable');
      return {resolution:'resolved',items:body.data.coupons};
    });
  };

  // Full navigation re-runs the session and MY STATUS reads. Never use
  // the current membership card (which may cover a different term).
  function receiptStatus(item, requested) {
    const valid = item?.state === 'issued' && receiptRef.test(requested) && item.reference === requested;
    const date = valid && expiry(item.expiresAt);
    const confirmed = valid && Number.isFinite(Date.parse(item.issuedAt)) && bangkok.format(new Date(item.issuedAt));
    return `<section class="vf-coupons">
      <div class="cb-banner"><span>CARE BACK</span><h1>MY STATUS</h1></div>
      ${date && confirmed ? `<article class="cb-card"><div class="cb-inner">
        <div class="cb-top"><span>PREMIUM</span><span class="cb-badge" data-tone="granted">เพิ่มสิทธิ์แล้ว</span></div>
        <h2>โบนัสต่ออายุ Premium</h2>
        <div class="cb-value"><strong>+90</strong> วัน</div>
        <div class="cb-fact"><b>ยืนยันยอดเมื่อ</b><span>${confirmed}</span></div>
        <div class="cb-fact"><b>วันหมดอายุใหม่</b><span>${date}</span></div>
      </div></article>` : '<p role="status">ยืนยันใบรับนี้ไม่ได้ กรุณากลับไปตรวจสอบคูปองของคุณ</p>'}
      <a class="cb-back" href="${couponPath}">กลับคูปองของฉัน${arrow()}</a>
    </section>`;
  }

  function premiumCard(item) {
    const date = item.state === 'issued' ? expiry(item.expiresAt) : '';
    const ready = item.state === 'available' && item.cta?.url === '/member/liff?intent=renew&view=package' && item.scopeLabel;
    const tone = date ? 'granted' : ready ? 'ready' : 'review';
    const badge = date ? 'เพิ่มสิทธิ์แล้ว' : ready ? 'พร้อมยืนยันยอด' : 'กำลังตรวจสอบ';
    const copy = date ? 'เพิ่มโบนัส 90 วันในอายุสมาชิกของคุณแล้ว'
      : ready ? 'รับโบนัสครั้งเดียวต่อบัญชี นับจากวันหมดอายุใหม่'
      : item.state === 'eligible' ? 'ยืนยันยอดแล้ว · มีสิทธิ์รับโบนัส รอเพิ่มวันสมาชิก'
      : item.scopeLabel === 'รอตรวจใบรับ' ? 'พบประวัติรับสิทธิ์แล้ว รอตรวจสอบใบรับ'
      : 'กำลังตรวจสอบหลักฐานและสิทธิ์ของคุณ';
    const fact = date ? ['วันหมดอายุใหม่', date] : ready ? ['ยืนยันยอดภายใน', item.scopeLabel] : null;
    const action = ready
      ? `<a class="cb-action" href="${esc(item.cta.url)}">ไปยืนยันยอด${arrow()}</a>`
      : date ? (receiptRef.test(item.reference)
        ? `<a class="cb-action" href="${couponPath}&amp;ref=${item.reference}" referrerpolicy="no-referrer">ดูสิทธิ์ของฉัน${arrow()}</a>`
        : '<p role="status">ยังเปิดใบรับนี้ไม่ได้</p>')
      : `<button type="button" class="cb-action" data-cb-status>ดูสถานะ${arrow()}</button>`;
    return `<article class="cb-card">
      <div class="cb-inner">
        <div class="cb-top"><span>CARE BACK</span><span class="cb-badge" data-tone="${tone}">${badge}</span></div>
        <h2>โบนัสต่ออายุ Premium</h2>
        <div class="cb-value"><strong>+90</strong> วัน</div>
        <p>${copy}</p>
        ${fact ? `<div class="cb-fact"><b>${fact[0]}</b><span>${esc(fact[1])}</span></div>` : ''}
        ${action}
      </div>
      ${terms('เงื่อนไขสิทธิ์','รับโบนัส Premium 90 วันได้ครั้งเดียวต่อบัญชี โดยนับจากวันหมดอายุใหม่ ต้องยืนยันยอดภายใน 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย')}
    </article>`;
  }

  R.couponView = (data, walletTickets) => {
    const items = data.items;
    const resolved = data.resolution === 'resolved';
    const premium = items.filter(item => item.id === premiumId);
    const refs = receiptRefs();
    if (refs.length) return receiptStatus(resolved && premium.length === 1 ? premium[0] : null,
      refs.length === 1 ? refs[0] : '');
    const pairs = items.filter(item => item.id === pairId);
    const bonus = resolved && premium.length === 1 ? premiumCard(premium[0]) : '';
    const pair = resolved && pairs.length === 1 && pairs[0].state === 'eligible'
      ? `<article class="cb-card cb-pair">
          <div class="cb-inner">
            <div class="cb-top"><h2>CARE BACK <strong>1+1</strong></h2><span class="cb-badge">มีสิทธิ์รับ 1+1</span></div>
            <p>ใช้สิทธิ์ได้ถึง 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย</p>
          </div>
          ${terms('เงื่อนไขสิทธิ์ 1+1','สำหรับผู้สมัครก่อน 30 ก.ย. 2569 ที่มีประวัติยืนยันว่ายังไม่ได้รับสิทธิ์ 1+1 ใช้ได้ครั้งเดียวต่อบัญชี')}
        </article>` : '';
    const other = walletTickets(items.filter(item => item.id !== pairId && item.id !== premiumId));
    return `<section class="vf-coupons">
      <div class="cb-banner"><span>CARE BACK · ${R.rt.brand === 'sigil' ? 'SĪGIL' : 'MY MMD'}</span><h1>คูปองของฉัน</h1></div>
      ${bonus}${pair}${other}
      ${bonus || pair || other ? '' : '<p class="cb-empty">ยังไม่มีคูปองในตอนนี้</p>'}
      <button class="cb-back" data-go="care">กลับ Care Back${arrow()}</button>
    </section>`;
  };

  // A new visit must re-read the owner and receipt, including a return from checkout.
  function clearCoupons() {
    R.rt.coupons = null;
    delete R.rt.loading.coupons;
  }
  window.addEventListener('pageshow', e => {
    if (e.persisted && current === 'coupon' && ok()) { clearCoupons(); render(); }
  });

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

  // Add only to the existing live My Jobs view. The V Final Home, access,
  // Booking and member identity resolution remain untouched.
  function curatedHistory() {
    if (current !== 'history' || !ok() || R.rt.brand !== 'curated') return;
    const main = app.querySelector('main');
    if (!main || main.querySelector('[data-curated-history]')) return;
    const area = document.createElement('section'); area.className = 'panel'; area.dataset.curatedHistory = 'true';
    const title = document.createElement('h2'); title.textContent = 'คัดไว้สำหรับคุณ';
    const status = document.createElement('p'); status.className = 'muted'; status.setAttribute('role','status');
    const rows = document.createElement('div');
    const refresh = document.createElement('button'); refresh.type='button'; refresh.className='secondary'; refresh.textContent='อัปเดตตัวเลือก';
    area.append(title,status,rows,refresh); main.prepend(area);
    async function read() {
      refresh.disabled = true; status.textContent='กำลังตรวจคำขอของคุณ…'; rows.replaceChildren();
      try {
        const res=await fetch('/member/api/liff/customer-requests',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}});
        const data=await res.json().catch(()=>null), result=data?.curated_presentations;
        if(!res.ok||data?.ok!==true||result?.state!=='ready'||!Array.isArray(result.items))throw Error('unavailable');
        if(!area.isConnected||current!=='history'||!ok()||R.rt.brand!=='curated')return;
        status.textContent=result.items.length?'Presentation ตามคำขอของคุณ':'ยังไม่มี Presentation ที่พร้อมให้ดู';
        for(const item of result.items){
          const card=document.createElement('section');card.className='quiet-panel';
          if(item.state==='review_required'){const p=document.createElement('p');p.textContent='กำลังตรวจโปรไฟล์ใหม่';card.append(p);rows.append(card);continue;}
          if(typeof item.presentation_url!=='string'||!/^\/partner\/models\?curated=member#r=req_[A-Za-z0-9_-]{12,80}$/.test(item.presentation_url))continue;
          const link=document.createElement('a');link.className='primary';link.href=item.presentation_url;link.textContent='เปิด Presentation';
          const selected=document.createElement('p');selected.textContent=Array.isArray(item.selected_names)&&item.selected_names.length?'คุณเลือก: '+item.selected_names.join(', '):'ยังไม่ได้เลือก';
          const feedback=document.createElement('p');feedback.className='muted';feedback.textContent='ความคิดเห็นจากเพื่อน '+(Number.isInteger(item.friend_feedback_count)?item.friend_feedback_count:0)+' รายการ';
          card.append(selected,feedback,link);rows.append(card);
        }
      }catch{if(area.isConnected)status.textContent='ยังตรวจ Presentation ไม่ได้ กรุณาลองใหม่';}
      finally{refresh.disabled=false;}
    }
    refresh.onclick=read;read();
  }

  const priorBind = bind;
  bind = function () {
    priorBind();
    if (current === 'coupon' && ok()) {
      app.querySelector('[data-cb-status]')?.addEventListener('click', () => go('membership', R.rt.brand));
    } else if (R.rt.coupons) clearCoupons();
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
    if (!sig && current === 'history') curatedHistory();
    if (sig && current === 'sigil-home') { sigilHome(); readBooking(); }
  };

  if (R.rt.session !== 'checking') render();
})();
