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
 * - The primary companion is read and saved through the live member endpoint.
 */
(() => {
  if (typeof RT === 'undefined' || typeof content !== 'function' || typeof bind !== 'function') return;
  const R = RT;
  const CARE_BACK_WISH_URL = '/promotion/6-years-care-back';
  const PERSONAL_MAIN = '/api/member/app/personal-main';
  const RETARGET = { 'black-card': 'membership', recovery: 'concierge' };
  const ok = () => R.rt.session === 'ok';
  const names = typeof companionNames !== 'undefined' ? companionNames : ['HIEI', 'HIRO', 'HITO', 'HIMA'];
  const arrow = () => (typeof icon === 'function' ? icon('arrow') : '');

  // The member's own choice comes only from the server, never from this browser.
  if (typeof ui !== 'undefined' && ui.companions) { ui.companions.curated = ''; ui.companions.sigil = ''; }

  const invitation = () => `<section class="next-access"><div class="next-access-photo"><img src="booking-art/checking-access.webp" alt="Kenji"></div><div class="next-access-copy"><span class="eyebrow">SĪGIL · BY INVITATION</span><h1>พื้นที่ส่วนตัว</h1><p>SĪGIL เปิดเฉพาะสมาชิกที่ได้รับเชิญครับ ถ้าสนใจ ให้ Kenji ช่วยดูให้ได้เลย</p>${btn('คุยกับ Kenji', 'concierge')}${btn('กลับ MMD NOW', 'home', true, 'curated')}</div></section>`;

  // Views a member must not land on are swapped before the skin picks its layout.
  const priorRender = render;
  render = function () {
    if (ok()) {
      const sigilMember = R.rt.brand === 'sigil';
      if (/^model-/.test(current)) current = sigilMember ? 'sigil-home' : 'home';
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

  let companionRead = null;
  function readCompanion() {
    if (companionRead || !ok()) return;
    companionRead = (async () => {
      try {
        const res = await fetch(PERSONAL_MAIN, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json' } });
        const body = res.ok ? await res.json() : null;
        const name = typeof body?.selected?.id === 'string' ? body.selected.id.toUpperCase() : '';
        if (body?.ok === true && names.includes(name) && typeof ui !== 'undefined') {
          ui.companions.curated = name; ui.companions.sigil = name;
          if (['home', 'sigil-home', 'companions', 'companion-saved', 'black-card', 'membership'].includes(current)) render();
        }
      } catch { /* the card keeps "choose" until the next visit */ }
    })();
  }

  function saveCompanion(el) {
    el.onclick = async () => {
      const name = ui.selectedCompanion || ui.companions[world];
      if (!names.includes(name)) { toast('เลือกผู้ช่วย 1 คนก่อนครับ'); return; }
      el.disabled = true;
      try {
        const res = await fetch(PERSONAL_MAIN, {
          method: 'PUT', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ id: name.toLowerCase() }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || body?.ok !== true || String(body?.selected?.id || '').toUpperCase() !== name) throw Error('not saved');
        ui.companions.curated = name; ui.companions.sigil = name;
        go('companion-saved', world);
      } catch {
        el.disabled = false;
        toast('ยังบันทึกผู้ช่วยหลักไม่ได้ในตอนนี้ ลองอีกครั้งได้ครับ');
      }
    };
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
      if (!live || target === 'entry' || /^model-/.test(target)) el.remove();
    });
    if (sig) sigilCopy();
    if (current === 'care') careBackWish();
    app.querySelectorAll('[data-ui="save-companion"]').forEach(saveCompanion);
    readCompanion();
  };

  if (R.rt.session !== 'checking') render();
})();
