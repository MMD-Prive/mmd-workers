'use strict';
/*
 * MY MMD runtime layer over the Next LV design package (unchanged design files).
 *
 * - Loads after next-lv.js and only wraps content/bind/render.
 * - Reads ONLY through window.MMDBridge (same endpoints + fail-closed normalizers
 *   as the React app). Nothing here writes, submits or grants anything.
 * - Unknown / unauthorized / failed reads render "checking" or "unavailable",
 *   never the preview's sample values.
 * - Screens with no live backend yet render an honest "coming soon" page.
 * - Booking hands off to the real Booking routes (v15 Kenji skin for SĪGIL).
 */
const RT = (() => {
  const B = window.MMDBridge;
  const rt = {
    session: 'checking', // checking | ok | required | error
    failure: null,
    dash: null, membership: null, profile: null,
    points: null, credits: null, coupons: null, history: null, care: null,
    loading: {},
    brand: 'curated',
  };
  // /sigil, /my-mmd/sigil and the canonical-domain QA prefix /my-mmd-next-test/sigil.
  const isSigilPath = /^\/(my-mmd(-next-test)?\/)?sigil(\/|$)/.test(location.pathname);

  // Screens backed by a live read or honest static content.
  const LIVE = new Set(['entry','sigil-entry','loading','line','home','sigil-home','news','article','story',
    'services','menu','membership','red','points','wallet','history','profile','care','coupon','coupon-terms',
    'access','access-pending','about','hiei-y4','network-error','session-expired','booking-denied','booking-error','concierge']);
  const BOOKING = new Set(['booking','booking-assist','schedule','review','receipt','booking-checking','booking-uncertain','team-queue']);

  const mark = () => `<span class="next-brand ${sig() ? 'is-sigil' : 'is-mmd'}"><img src="brand/${sig() ? 'sigil' : 'mmd'}-2027.webp" alt="${sig() ? 'SĪGIL' : 'MMD Privé'}"></span>`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('th-TH') : null);
  const date = (v) => (v && B ? B.formatMemberDate(v, 'th') : null);
  const sig = () => world === 'sigil';
  const brandName = () => (sig() ? 'ทาง SĪGIL' : 'MMD');

  const isIsolatedQa = location.hostname === '127.0.0.1';
  // The canonical host also serves QA paths. Only the customer app can hand off to live services.
  const isCustomerApp = ['https://mmdbkk.com', 'https://www.mmdbkk.com'].includes(location.origin)
    && (location.pathname === '/my-mmd' || location.pathname.startsWith('/my-mmd/'));
  function bookingUrl(w) {
    if (isCustomerApp) return w === 'sigil' ? '/sigil/booking' : '/booking';
    if (isIsolatedQa && w === 'curated') return '/my-mmd/home?view=discovery';
    return w === 'sigil' ? '/my-mmd/sigil/booking' : '/my-mmd/booking';
  }

  async function load(key, fn) {
    if (!B) { rt[key] = { error: 'bridge' }; return; }
    if (rt.loading[key]) return rt.loading[key];
    rt.loading[key] = (async () => {
      try { rt[key] = { data: await fn() }; }
      catch (e) {
        if (B.isSessionRequiredError(e)) { rt.session = 'required'; rt[key] = { error: 'session' }; }
        else rt[key] = { error: B.memberFailureKind(e) || 'error' };
      }
      if (!['dash','membership'].includes(key)) render();
    })();
    return rt.loading[key];
  }

  async function boot() {
    const explicit = new URLSearchParams(location.search).get('view');
    if (!explicit) { world = isSigilPath ? 'sigil' : 'curated'; current = 'loading'; }
    render();
    if (isIsolatedQa) {
      await load('membership', async () => {
        const response = await fetch('/qa/next-lv/home-access', {credentials:'same-origin',cache:'no-store',redirect:'error'});
        if (response.status === 401) {
          location.replace('/member/liff?next=%2Fmy-mmd%2F');
          throw Error('QA session expired');
        }
        if (!response.ok) throw Error('QA Home access unavailable');
        const {audience} = await response.json();
        if (!['public','sigil'].includes(audience)) throw Error('Unresolved QA audience');
        return {resolution:'resolved', brandAudience:audience, access:audience === 'sigil' ? 'granted' : 'checking'};
      });
    } else {
      await Promise.all([
        load('dash', () => B.provider.getDashboard()),
        load('membership', () => B.provider.getMembership()),
      ]);
    }
    const m = rt.membership?.data;
    if (rt.session === 'required') {
      state.access = 'unchecked';
    } else if (rt.membership?.error || !B.isMembershipResolved(m) || !['public', 'sigil'].includes(m?.brandAudience)) {
      rt.session = 'error'; rt.failure = rt.membership?.error || rt.dash?.error || 'unavailable'; state.access = 'unchecked';
    } else {
      rt.session = 'ok';
      rt.brand = m.brandAudience === 'sigil' ? 'sigil' : 'curated';
      world = rt.brand;
      if (world === 'curated' && current === 'sigil-home') current = 'home';
      if (world === 'sigil' && current === 'home') current = 'sigil-home';
      // The skin gates private SĪGIL views on state.access; only the resolver may open it.
      state.access = m?.access === 'granted' ? 'active' : 'unchecked';
    }
    // The skin's own private-view guard runs before the resolver; once access is granted, restore the deep link it parked.
    if (explicit && rt.session === 'ok' && m?.access === 'granted' && current === 'access' && typeof ui !== 'undefined' && ui.accessReturn && ui.accessReturn !== 'access') {
      current = ui.accessReturn; ui.accessReturn = null;
      const u2 = new URL(location.href); u2.searchParams.set('view', current); history.replaceState(history.state, '', u2);
    }
    if (!explicit || current === 'loading') {
      if (rt.session === 'required') { current = isSigilPath ? 'sigil-entry' : 'entry'; world = isSigilPath ? 'sigil' : 'curated'; }
      else if (rt.session === 'error') { current = 'network-error'; world = isSigilPath ? 'sigil' : 'curated'; }
      else { world = rt.brand; current = world === 'sigil' ? 'sigil-home' : 'home'; }
      const url = new URL(location.href);
      url.searchParams.set('view', current); url.searchParams.set('world', world);
      history.replaceState(history.state, '', url);
    }
    render();
  }

  // ---------- value helpers (fail closed) ----------
  const LEVEL = { public_member:'MMD Member', standard:'Standard', premium:'Premium', elite:'Elite', red_card:'Red Card',
    vip:'VIP', black_card:'Black Card', trial_7d:'Trial', guest:'ยังไม่เป็นสมาชิก' };
  const STATUS = { active:'สมาชิกปัจจุบัน', grace:'อยู่ในช่วงผ่อนผัน', expired:'หมดอายุแล้ว', pending_review:'อยู่ระหว่างตรวจสอบ',
    suspended:'พักการใช้งาน', blocked:'พักการใช้งาน', revoked:'พักการใช้งาน', checking:'กำลังตรวจสอบ' };

  function memberInfo() {
    const m = rt.membership?.data;
    if (!m) return rt.membership?.error ? { state:'unavailable' } : { state:'checking' };
    if (!B.isMembershipResolved(m)) return { state:'checking' };
    const level = m.packageLabel || (m.level === 'svip' ? 'Private member' : LEVEL[m.level]) || null;
    return {
      state:'ready',
      level: m.levelVerified || m.displayOnly ? level : null,
      status: STATUS[m.status] || null,
      expires: date(m.expiresAt || m.renewalDueAt),
      displayOnly: m.displayOnly === true,
      ref: rt.dash?.data?.identity?.memberRef || null,
      next: m.nextAction && m.nextAction.url && m.nextAction.label ? m.nextAction : null,
    };
  }
  function pointsInfo() {
    const p = rt.points?.data;
    if (p) {
      const ok = B.isPointsResolved(p);
      return { state: ok ? 'ready' : 'checking', balance: B.pointsBalanceForDisplay(p.summary, ok), ledger: ok ? p.ledger : [],
        expiring: ok ? p.summary.expiringPoints : null, nearest: ok ? date(p.summary.nearestExpiry) : null };
    }
    if (rt.points?.error) return { state:'unavailable', balance:null, ledger:[] };
    return { state:'checking', balance:null, ledger:[] };
  }
  const checking = (what) => note(`กำลังตรวจ${what}จากระบบ · ยังไม่แสดงตัวเลขจนกว่าจะยืนยันแล้ว`, 'clock');
  const unavailable = (what) => note(`ยังโหลด${what}ไม่ได้ในตอนนี้ · ข้อมูลของคุณไม่ได้หายไป ลองใหม่อีกครั้งได้ครับ`, 'shield');
  const sessionNeeded = () => `${head('MEMBER ACCESS','ยืนยันผ่าน LINE ก่อน','เพื่อดูข้อมูลที่เป็นของคุณ')}${liffButton()}${btn('กลับหน้าเปิด', sig() ? 'sigil-entry' : 'entry', true)}`;
  const liffButton = () => `<a class="primary" href="${esc(B?.LIFF_SESSION_URL || '#')}" rel="noopener">ยืนยันผ่าน LINE${icon('arrow')}</a>`;
  const comingSoon = (title) => `${head(sig() ? 'SĪGIL · COMING SOON' : 'MY MMD · COMING SOON', esc(title), 'ส่วนนี้กำลังเชื่อมกับระบบจริง')}<div class="loading-symbol">${icon('clock')}</div>${note(`ยังไม่เปิดใช้งานในเวอร์ชันนี้ · ${brandName()} จะแจ้งเมื่อพร้อมครับ`)}${btn(sig() ? 'กลับ SĪGIL NOW' : 'กลับ MMD NOW', sig() ? 'sigil-home' : 'home', true)}`;

  // ---------- screens ----------
  function nextAccess(priv, inner) {
    return `<section class="next-access"><div class="next-access-photo"><img src="${priv ? 'booking-art/checking-access.webp' : 'assets/boss-per-welcome.webp'}" alt="${priv ? 'Kenji' : 'Boss Per'}"><span>${priv ? 'KENJI / PRIVATE CONCIERGE' : 'PER / A PERSONAL WELCOME'}</span></div><div class="next-access-copy"><span class="eyebrow">${priv ? 'SĪGIL · PRIVATE ACCESS' : 'YOUR WORLD, PERSONALLY'}</span><h1>${priv ? 'พื้นที่ส่วนตัวของคุณ' : 'เข้าสู่ MY MMD'}</h1>${inner}</div></section>`;
  }
  function line() {
    return nextAccess(sig(), `<p>เรื่องราว สิทธิ์สมาชิก และทุกนัดหมายของคุณ</p>${liffButton()}<p class="muted">ระบบจะเปิด LINE เพื่อยืนยันตัวตน · ข้อมูลสมาชิกแสดงหลังยืนยันแล้วเท่านั้น</p>${row('ยังไม่เป็นสมาชิก','ดู Red Card','red')}${row('เข้าไม่ได้ / ต้องการความช่วยเหลือ','Kenji · Member Concierge','concierge')}`);
  }
  function loading() {
    return `<div class="loading-preview">${sig() ? mark() : '<img class="next-brand-light" src="brand/mmd-2027-gold-black.webp" alt="MMD Privé">'}<div class="loading-orbit">${icon('star')}</div><h1>กำลังเตรียมพื้นที่ของคุณ</h1><p>เรื่องดี ๆ กำลังรออยู่</p><div class="static-progress"><span></span></div><small>กำลังตรวจสถานะสมาชิก</small></div>`;
  }
  function membership() {
    if (rt.session === 'required') return sessionNeeded();
    const i = memberInfo();
    let card = `<div class="member-card"><small>${sig() ? 'SĪGIL SYSTEM' : 'MMD PRIVÉ'} · MEMBER</small><h2>${esc(i.level || (i.state === 'ready' ? 'สมาชิก' : 'กำลังตรวจสอบ'))}</h2><p>${esc(i.ref || '')}</p></div>`;
    if (i.state === 'checking') return `${head('YOUR MEMBERSHIP','สมาชิกของคุณ','พื้นที่สำหรับสิทธิ์ที่เป็นของคุณ')}${card}${checking('สถานะสมาชิก')}`;
    if (i.state === 'unavailable') return `${head('YOUR MEMBERSHIP','สมาชิกของคุณ')}${card}${unavailable('สถานะสมาชิก')}`;
    const renew = i.next && i.next.url ? `<a class="secondary" href="${esc(i.next.url)}">${esc(i.next.label)}${icon('arrow')}</a>` : '';
    return `${head('YOUR MEMBERSHIP','สมาชิกของคุณ','พื้นที่สำหรับสิทธิ์ที่เป็นของคุณ')}${card}<div class="quiet-meta"><span>สถานะ</span><strong>${esc(i.status || 'กำลังตรวจสอบ')}</strong></div>${i.expires ? `<div class="quiet-meta"><span>ใช้ได้ถึง</span><strong>${esc(i.expires)}</strong></div>` : ''}${i.displayOnly ? note('ข้อมูลจากประวัติเดิม · ใช้แสดงผลเท่านั้น') : ''}${renew}${row('Points','ยอดแต้มและประวัติ','points','star')}${row('Wallet','ยอดคงเหลือและรายการ','wallet','wallet')}${row('Care Back และคูปอง','คำอวยพรและสิทธิ์พิเศษ','care','gift')}`;
  }
  function points() {
    if (rt.session === 'required') return sessionNeeded();
    load('points', () => B.provider.getPoints());
    const p = pointsInfo();
    const bal = p.balance == null ? '—' : num(p.balance);
    const rows = p.ledger.map((e) => `<div class="entry-row"><span>${esc(e.label)}<small>${esc(date(e.occurredAt) || '')}${e.state === 'pending' ? ' · รอยืนยัน' : ''}</small></span><b>${e.delta == null ? '—' : (e.delta > 0 ? '+ ' : '− ') + num(Math.abs(e.delta))}</b></div>`).join('');
    return `${head('YOUR MEMBERSHIP','Points','ทุกความสัมพันธ์มีคุณค่า')}<div class="balance"><div class="eyebrow">AVAILABLE POINTS</div><strong>${bal}<span class="muted"> pts</span></strong></div>${p.expiring ? `<div class="quiet-meta"><span>แต้มใกล้หมดอายุ${p.nearest ? ' · ' + esc(p.nearest) : ''}</span><strong>${num(p.expiring)} pts</strong></div>` : ''}${p.state === 'checking' ? checking(' Points') : p.state === 'unavailable' ? unavailable(' Points') : ''}${rows ? section('ประวัติ Points') + rows : (p.state === 'ready' ? note('ยังไม่มีรายการ Points') : '')}${btn('กลับสมาชิก','membership',true)}`;
  }
  function wallet() {
    if (rt.session === 'required') return sessionNeeded();
    load('credits', () => B.fetchCredits());
    const c = rt.credits;
    if (!c) return `${head('YOUR WALLET','Wallet','ยอดคงเหลือและรายการของคุณ')}<div class="balance"><div class="eyebrow">AVAILABLE BALANCE</div><strong>—</strong></div>${checking('ยอด Wallet')}`;
    if (c.error) return `${head('YOUR WALLET','Wallet')}<div class="balance"><div class="eyebrow">AVAILABLE BALANCE</div><strong>—</strong></div>${unavailable('ยอด Wallet')}`;
    const w = B.selectWallet(c.data);
    const total = w.resolved ? (w.summary?.totalAvailableThb ?? c.data.available) : null;
    const tx = w.resolved ? w.transactions.map((t) => `<div class="entry-row"><span>${esc(t.label || 'รายการ')}<small>${esc(date(t.occurredAt) || '')}</small></span><b>${t.amountThb == null ? '—' : '฿ ' + num(t.amountThb)}</b></div>`).join('') : '';
    return `${head('YOUR WALLET','Wallet','ยอดคงเหลือและรายการของคุณ')}<div class="balance"><div class="eyebrow">AVAILABLE BALANCE</div><strong>${total == null ? '—' : '฿ ' + num(total)}</strong></div>${!w.resolved ? checking('ยอด Wallet') : ''}${tx ? section('รายการล่าสุด') + tx : (w.resolved ? note('ยังไม่มีรายการใน Wallet') : '')}${row('คูปองที่ใช้ได้','Care Back และสิทธิ์ของคุณ','coupon','gift')}${btn('กลับสมาชิก','membership',true)}`;
  }
  function historyView() {
    if (rt.session === 'required') return sessionNeeded();
    load('history', () => B.provider.getHistory());
    const h = rt.history;
    const top = `${head('YOUR APPOINTMENTS','งานของฉัน','ดูทุกขั้นตอนในที่เดียว')}`;
    const start = `<a class="primary" href="${bookingUrl(world)}">เริ่มคำขอใหม่${icon('arrow')}</a>`;
    if (!h) return top + checking('ประวัติงาน') + start;
    if (h.error) return top + unavailable('ประวัติงาน') + start;
    const ok = B.isHistoryResolved(h.data, true);
    // Unverified items (resolved: false) are never listed; the page waits for the resolver.
    if (!ok) return top + checking('ประวัติงาน') + start;
    const items = h.data.items.map((e) => `<div class="panel"><span class="badge">${esc(e.statusLabel || 'รอตรวจ')}</span><h2>${esc(e.title)}</h2><p>${esc([e.timeSummary || date(e.occurredAt), e.modelReviewPending ? 'รอยืนยัน Model' : e.modelDisplay, e.locationText].filter(Boolean).join(' · '))}</p></div>`).join('');
    return top + (items || note('ยังไม่มีงานในประวัติ')) + start;
  }
  function profile() {
    if (rt.session === 'required') return sessionNeeded();
    load('profile', () => B.provider.getProfile());
    const p = rt.profile;
    const top = head('YOUR ACCOUNT','โปรไฟล์ของคุณ','ข้อมูลที่ระบบยืนยันแล้ว');
    if (!p) return top + checking('ข้อมูลบัญชี');
    if (p.error) return top + unavailable('ข้อมูลบัญชี');
    const d = p.data;
    const name = d.displayName || d.lineDisplayName || 'สมาชิก';
    return `${top}<div class="profile-head"><div class="avatar">${icon('user')}</div><div><h1>${esc(name)}</h1><p>${d.lineIdentityStatus === 'verified' ? 'เชื่อมผ่าน LINE แล้ว' : 'กำลังตรวจการเชื่อม LINE'}</p></div></div>${d.memberSince ? `<div class="quiet-meta"><span>สมาชิกตั้งแต่</span><strong>${esc(date(d.memberSince))}</strong></div>` : ''}${d.emailSafeToDisplay && d.emailMasked ? `<div class="quiet-meta"><span>อีเมล</span><strong>${esc(d.emailMasked)}</strong></div>` : ''}${d.phoneSafeToDisplay && d.phoneMasked ? `<div class="quiet-meta"><span>เบอร์โทร</span><strong>${esc(d.phoneMasked)}</strong></div>` : ''}${note('แก้ไขข้อมูลบัญชีได้ผ่าน Kenji · Member Concierge')}${btn('กลับเมนู','menu',true)}`;
  }
  function coupons() {
    if (rt.session === 'required') return sessionNeeded();
    load('coupons', () => B.provider.getCoupons());
    const c = rt.coupons;
    const top = head('CARE BACK · YOUR COUPON','สิ่งดี ๆ สำหรับคุณ','เก็บคูปองไว้ใช้ในโอกาสที่เหมาะกับคุณ');
    if (!c) return top + checking('คูปอง');
    if (c.error) return top + unavailable('คูปอง');
    const ok = B.isCouponsResolved(c.data, true);
    // Unverified coupons (resolved: false) never show "พร้อมใช้" or a use button.
    if (!ok) return top + checking('คูปอง') + btn('กลับ Care Back','care',true);
    const list = c.data.items.map((k) => `<div class="coupon-ticket"><span class="badge gold">${esc({available:'พร้อมใช้',reserved:'จองไว้แล้ว',used:'ใช้แล้ว',expired:'หมดอายุ',review_required:'รอตรวจสอบ'}[k.state] || 'กำลังตรวจสอบ')}</span><div class="kicker-line"></div><h2>${esc(k.title)}</h2>${k.valueLabel ? `<p>${esc(k.valueLabel)}</p>` : ''}${k.scopeLabel ? `<p>${esc(k.scopeLabel)}</p>` : ''}${k.terms.length ? `<details><summary>เงื่อนไข</summary>${k.terms.map((t) => `<p>${esc(t)}</p>`).join('')}</details>` : ''}${k.cta && k.state === 'available' ? `<a class="primary" href="${esc(k.cta.url)}">${esc(k.cta.label || 'ใช้คูปอง')}${icon('arrow')}</a>` : ''}</div>`).join('');
    return top + (list || note('ยังไม่มีคูปองในตอนนี้')) + btn('กลับ Care Back','care',true);
  }
  function care() {
    return `${head('A LITTLE CARE, BACK TO YOU','Care Back','คำอวยพรเล็ก ๆ ที่มีความหมายกับเรา')}<div class="wish-art"><span class="giant">“</span><small>FROM YOU, WITH CARE</small><p>เรื่องดี ๆ ของเรา<br>มีคุณอยู่ด้วยเสมอ</p></div>${section('พื้นที่ของคุณ')}${row('คูปองของคุณ','ดูสิทธิ์และสถานะในที่เดียว','coupon','gift')}${note(`การฝากคำอวยพรใน ${sig() ? 'SĪGIL' : 'MY MMD'} กำลังเชื่อมกับระบบจริง · เปิดใช้เร็ว ๆ นี้`)}`;
  }
  function access() {
    if (rt.session === 'required') return nextAccess(true, `<p>ยืนยันผ่าน LINE เพื่อให้ผมตรวจสิทธิ์ครับ</p>${liffButton()}`);
    const m = rt.membership?.data;
    if (!m) return nextAccess(true, `<p>กำลังตรวจสิทธิ์จากระบบ</p>${checking('สิทธิ์')}`);
    if (m.access === 'granted') return nextAccess(true, `<p>ยืนยันสิทธิ์แล้วครับ</p>${btn('เข้า SĪGIL NOW','sigil-home',false,'sigil')}`);
    if (m.access === 'restricted') return nextAccess(true, `<p>สิทธิ์ SĪGIL เปิดตามแพ็กเกจที่ใช้งานได้ ทาง SĪGIL ช่วยตรวจและแนะนำให้ได้ครับ</p>${btn('ดูสถานะสมาชิก','membership',true)}${btn('คุยกับ Kenji','concierge',true)}`);
    return nextAccess(true, `<p>กำลังตรวจสิทธิ์ SĪGIL</p>${checking('สิทธิ์ SĪGIL')}`);
  }
  function concierge() {
    const qaPath = location.pathname;
    const onQa = location.hostname === 'mmdbkk.com'
      && (qaPath === '/my-mmd-next-test' || qaPath.startsWith('/my-mmd-next-test/'));
    const chatEntry = onQa
      ? `<a class="primary" href="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-chat/${sig() ? 'private' : 'public'}">พิมพ์ถาม Kenji · ${sig() ? 'Private' : 'Public'}</a><button type="button" data-kenji-sample="${sig() ? 'member_area' : 'concierge'}">${sig() ? 'ถาม Kenji · SĪGIL คืออะไร' : 'ถาม Kenji · Kenji ช่วยอะไรได้บ้าง'}</button><p data-kenji-result role="status" aria-live="polite"></p>`
      : isCustomerApp ? `<a class="primary" href="/member/kenji">${({th:'พิมพ์ถาม Kenji',en:'Ask Kenji',zh:'询问 Kenji'})[rtLang()]}</a>` : note(`แชตกับ Kenji ใน ${sig() ? 'SĪGIL' : 'MY MMD'} จะเปิดเร็ว ๆ นี้ · ตอนนี้คุยกับผมได้ทาง LINE ครับ`);
    return `${head('KENJI · MEMBER CONCIERGE','วันนี้ให้ช่วยอะไร','เลือกเรื่องที่คุณอยากให้ผมดูแล')} ${photo('kenji')}<div class="message">ผมช่วยพาคุณไปยังขั้นตอนที่ต้องการได้ครับ เริ่มจอง ดูคำขอ หรือดูเรื่องสมาชิก</div><div class="quick-grid">${quick('calendar','เริ่มจอง','booking',true)}${quick('clock','งานของฉัน','history')}</div>${row('สมาชิก / ต่ออายุ','ไปยังข้อมูลสมาชิก','membership')}${row('Care Back / คูปอง','ดูสิทธิ์ของคุณ','care')}${chatEntry}`;
  }
  function networkError() {
    return `${head('CONNECTION','ยังเชื่อมต่อไม่ได้','ข้อมูลของคุณไม่ได้หายไป')}<div class="loading-symbol">${icon('shield')}</div><p class="muted center">ลองเชื่อมต่ออีกครั้ง หรือเปิดจาก LINE ใหม่ได้ครับ</p><button type="button" class="primary" data-rt="reload">ลองอีกครั้ง${icon('arrow')}</button>${liffButton()}`;
  }
  function couponTerms() {
    return `${head('CARE BACK','เงื่อนไขคูปอง','แสดงตามคูปองที่คุณได้รับ')}<div class="panel"><p>ประเภทบริการ วันหมดอายุ มูลค่าสิทธิ์ และข้อกำหนด จะแสดงในคูปองแต่ละใบตามข้อมูลที่ระบบยืนยันแล้ว</p></div>${btn('ดูคูปองของฉัน','coupon',true)}`;
  }
  function red() {
    if (rt.session === 'ok') return membership();
    return null; // signed out: the skin's Red Card product page (scrubbed in bind)
  }
  const PAGES = { line, loading, membership, points, wallet, history: historyView, profile, coupon: coupons, care, access, concierge,
    'network-error': networkError, 'session-expired': sessionNeeded, 'booking-denied': access, 'booking-error': networkError,
    'coupon-terms': couponTerms, red };

  return { rt, isIsolatedQa, isCustomerApp, LIVE, BOOKING, PAGES, boot, memberInfo, pointsInfo, bookingUrl, comingSoon, num, load };
})();

// ---------- hooks into the skin renderer ----------
const rtPriorContent = content;
content = function () {
  const R = RT;
  if (R.rt.session === 'error') return R.PAGES['network-error']();
  if (R.rt.session === 'required') return R.PAGES['session-expired']();
  if (R.rt.session === 'checking' && !['entry','sigil-entry','line','loading'].includes(current)) return R.PAGES.loading();
  if (R.PAGES[current]) { const html = R.PAGES[current](); if (html != null) return html; }
  if (!['companions', 'companion-saved', 'promotion', 'renew', 'request', 'notifications', 'wish', 'wish-pending', 'black-card', 'recovery', 'recovery-received', 'contact', 'settings', 'privacy', 'feedback', 'feedback-sent'].includes(current) && !R.LIVE.has(current) && !R.BOOKING.has(current)) {
    const label = (screenList.find((s) => s[0] === current && s[1] === world) || screenList.find((s) => s[0] === current) || [0,0,'ส่วนนี้'])[2];
    return R.comingSoon(label.replace(/^(Curated|Private|SĪGIL|MY MODEL) · /, '').replace(/\s*(จำลอง|ตัวอย่าง)/g, ''));
  }
  return rtPriorContent();
};

const rtPriorBind = bind;
bind = function () {
  rtPriorBind();
  const sampleButton = app.querySelector('[data-kenji-sample]');
  if (sampleButton) sampleButton.onclick = async () => {
    const output = app.querySelector('[data-kenji-result]');
    sampleButton.disabled = true;
    output.textContent = 'กำลังถาม Kenji…';
    try {
      const response = await fetch('/my-mmd-next-test/api/member/kenji/chat', {
        method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sample: sampleButton.dataset.kenjiSample }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok || data.qa_mode !== 'synthetic' || !data.receipt || !data.reply) throw Error();
      output.textContent = data.reply + ' · QA ' + data.receipt;
    } catch {
      output.textContent = 'ยังอ่านคำตอบทดสอบไม่ได้ครับ กรุณาลองอีกครั้ง';
    } finally {
      sampleButton.disabled = false;
    }
  };
  const R = RT;
  // Booking always opens the real Booking app (SĪGIL = v15 Kenji skin).
  app.querySelectorAll('[data-go]').forEach((el) => {
    const next = el.dataset.go;
    if (R.isIsolatedQa && R.rt.session === 'ok') {
      const targets = {
        'qa-payments': '/qa/kenji-cta/resume/member/payments',
        'qa-public-models': R.rt.brand === 'curated' && 'https://drive.google.com/drive/folders/1pr8X4sk7A_5vPZxG5syp5fmgEs9fZF77',
        'black-card': R.rt.brand === 'sigil' && '/qa/kenji-cta/blackcard'
      };
      if (Object.hasOwn(targets, next) && targets[next]) {
        el.onclick = event => { event.preventDefault(); location.assign(targets[next]); };
        return;
      }
    }
    if (false && R.BOOKING.has(next)) el.onclick = (e) => { e.preventDefault(); location.href = R.bookingUrl(el.dataset.world || world); };
  });
  // Preview-only wording never reaches a member.
  app.querySelectorAll('.preview-note, .interface-footer, .entry-fine, .booking-preview-label, .ui-demo-controls, .next-preview-label, .next-demo-select').forEach((el) => el.remove());
  
  app.querySelectorAll('[data-rt="reload"]').forEach((el) => { el.onclick = () => location.reload(); });
  const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.nodeValue;
    if (!/ตัวอย่าง|จำลอง|DEMO/.test(v)) continue;
    n.nodeValue = v.replace('ภาพตัวอย่างพื้นที่แคมเปญ', 'MMD NOW · CAMPAIGN').replace(/DEMO MEMBER · 0001|DEMO/g, '').replace(/\s*·?\s*(ข้อมูล)?(ตัวอย่าง|จำลอง)\S*/g, '').trim();
  }
  // Home member strip: real tier + Points or a neutral dash.
  const strip = app.querySelector('.next-member-strip');
  if (strip && R.rt.session === 'ok') {
    const i = R.memberInfo();
    R.load('points', () => window.MMDBridge.provider.getPoints());
    const p = R.pointsInfo();
    const small = strip.querySelector('small'); const strong = strip.querySelector('strong');
    if (small) small.textContent = world === 'sigil' ? 'SĪGIL · สมาชิก' : 'พื้นที่สมาชิก';
    if (strong) strong.textContent = `${i.state === 'ready' ? (i.level || 'สมาชิก') : 'กำลังตรวจ'} · ${p.balance == null ? '—' : R.num(p.balance) + ' pts'}`;
  }
};

// ---------- features that are not live yet are labelled on the button itself ----------
// The companion chooser has no live backend in this runtime (content() renders "coming soon"),
// so every entry point says so before the tap instead of after it.
const RT_SOON = new Set();
const rtSoonBind = bind;
bind = function () {
  rtSoonBind();
  const soon = rtEnActive() ? 'Coming soon' : 'เร็ว ๆ นี้';
  RT_SOON.forEach((view) => {
    app.querySelectorAll(`[data-go="${view}"]`).forEach((el) => {
      el.dataset.rtSoon = '1';
      if (el.classList.contains('row')) {
        const small = el.querySelector('small');
        if (small) small.textContent = soon;
      } else if (el.closest('.companion-card')) {
        el.textContent = soon;
        const p = el.closest('.companion-card').querySelector('p');
        if (p) p.textContent = rtEnActive() ? 'Choosing a main companion opens soon' : 'เปิดให้เลือกผู้ช่วยหลักเร็ว ๆ นี้';
      } else if (el.closest('.next-cast') && !el.querySelector('.next-soon')) {
        el.insertAdjacentHTML('beforeend', `<span class="next-soon">${soon}</span>`);
        el.setAttribute('aria-label', `${el.getAttribute('aria-label') || ''} · ${soon}`);
      }
    });
  });
  app.querySelectorAll('p, small, span').forEach((el) => {
    if (RT_SOON.has('companions') && el.childElementCount === 0 && el.textContent.trim() === 'เลือกผู้ช่วยหลักได้ เปลี่ยนเมื่อไรก็ได้') el.textContent = 'การเลือกผู้ช่วยหลักจะเปิดเร็ว ๆ นี้';
  });
  rtTranslate();
};

// Legacy English entry copy. Authenticated Home and menu use the three-language copy below.
function rtLang() {
  try { const language = new URLSearchParams(location.search).get('lang'); return ['en', 'zh'].includes(language) ? language : 'th'; } catch (e) { return 'th'; }
}
// network-error is where the Public entry lands when the member API fails.
const RT_EN_VIEWS = new Set(['entry', 'home', 'companions', 'network-error']);
// English applies only to Public screens in scope; SĪGIL and everything else stay Thai even if ?lang=en is in the URL.
function rtEnActive() { return rtLang() === 'en' && world === 'curated' && RT_EN_VIEWS.has(current); }
const RT_EN = new Map(Object.entries({
  "ยังเชื่อมต่อไม่ได้": "Can't connect yet",
  "ข้อมูลของคุณไม่ได้หายไป": "Your information is safe",
  "ลองเชื่อมต่ออีกครั้ง หรือเปิดจาก LINE ใหม่ได้ครับ": "Try connecting again, or reopen from LINE",
  "ลองอีกครั้ง": "Try again",
  "ยืนยันผ่าน LINE": "Verify with LINE",
  "Care Back และคูปอง": "Care Back and coupons",
  "TMIB · เรื่องราวปีสี่": "TMIB · Year Four story",
  "กลับ MMD NOW": "Back to MMD NOW",
  "กลับหน้าหลัก": "Back to Home",
  "กลับหน้าเปิด": "Back to start",
  "การตั้งค่า": "Settings",
  "การแจ้งเตือนและความเป็นส่วนตัว": "Notifications and privacy",
  "ข้อมูลบัญชี": "Account details",
  "คนที่เข้ากับคุณ": "Your kind of company",
  "ความร่วมมือที่ดี": "good partnerships",
  "คำขอและประวัติ": "Requests and history",
  "ค้นหาและจอง": "Search and book",
  "งานของฉัน": "My bookings",
  "งานและการชำระเงิน": "Bookings and payments",
  "จอง": "Book",
  "ดูสถานะสมาชิก": "View membership",
  "ทุกนัดหมาย ในที่เดียว": "Every appointment in one place",
  "ทุกวัน มีเรื่องดี ๆ": "Good things,",
  "ให้พบกัน": "every day",
  "บัญชี": "Account",
  "ผู้ช่วยสมาชิก": "Member concierge",
  "ผู้ช่วยหลัก": "Main companion",
  "ผู้ช่วยหลัก · เลือกหรือเปลี่ยน": "Main companion · choose or change",
  "พื้นที่สมาชิก": "Member space",
  "ภาษา": "Language",
  "ยอดและประวัติการชำระเงิน": "Payment balance and history",
  "ระดับ วันหมดอายุ และการต่ออายุ": "Level, expiry and renewal",
  "รู้จักฝ่าย Partner": "Meet the Partner team",
  "วัน เวลา และสถานะงาน": "Date, time and booking status",
  "วันนี้ ให้ดูแลเรื่องไหน": "What can we take care of today?",
  "สมาชิก": "Member",
  "สมาชิกและสิทธิประโยชน์": "Membership and benefits",
  "สมาชิกและสิทธิ์": "Membership and benefits",
  "สิทธิ์ที่ใช้ได้ตอนนี้": "Benefits you can use now",
  "สี่หนุ่ม · MMD NOW": "HITO, HIMA, HIRO and HIEI · MMD NOW",
  "ส่วนนี้กำลังเชื่อมกับระบบจริง": "This part is being connected to the live system",
  "หน้าหลัก": "Home",
  "อีกด้านของช่วงเวลาคุณ": "The other side of your moments",
  "เข้าสู่ MY MMD": "Enter MY MMD",
  "เข้าใช้งานไม่ได้ / ให้ช่วยดูแล": "Can't sign in / get help",
  "เบื้องหลัง": "Behind",
  "เบื้องหลังช่วงเวลาของคุณ": "Behind your moments",
  "เปิดเรื่องราว": "Open the story",
  "เมนู": "Menu",
  "เมนูของคุณ": "Your menu",
  "เมนูทั้งหมด": "All menus",
  "เมนูหลัก": "Main menu",
  "เริ่มจากคนที่คุณสนใจ": "Start with who you like",
  "เริ่มจากสิ่งที่อยากทำ": "Start with what you want to do",
  "เรื่องราว ผู้คน และช่วงเวลาที่เป็นคุณ": "Stories, people and moments that are yours",
  "เรื่องราวและผู้ช่วย": "Stories and companions",
  "เร็ว ๆ นี้": "Coming soon",
  "เลือกบริการ": "Choose a service",
  "เลือกผู้ช่วย HIEI · เร็ว ๆ นี้": "Choose HIEI · Coming soon",
  "เลือกผู้ช่วย HIMA · เร็ว ๆ นี้": "Choose HIMA · Coming soon",
  "เลือกผู้ช่วย HIRO · เร็ว ๆ นี้": "Choose HIRO · Coming soon",
  "เลือกผู้ช่วย HITO · เร็ว ๆ นี้": "Choose HITO · Coming soon",
  "การเลือกผู้ช่วยหลักจะเปิดเร็ว ๆ นี้": "Choosing a main companion opens soon",
  "เปิดให้เลือกผู้ช่วยหลักเร็ว ๆ นี้": "Choosing a main companion opens soon",
  "แตะเพื่อพับหรือขยาย ไม่ต้องเปลี่ยนหน้า": "Tap to fold or expand, no page change",
  "โปรไฟล์": "Profile",
  "ยังไม่เป็นสมาชิก": "Not a member yet",
  "กำลังตรวจ": "Checking"
  }));
const RT_EN_PATTERNS = [
  [/^กำลังตรวจ(.+)จากระบบ · ยังไม่แสดงตัวเลขจนกว่าจะยืนยันแล้ว$/, 'Checking with the system · numbers appear once verified'],
  [/^ยังโหลด(.+)ไม่ได้ในตอนนี้ · ข้อมูลของคุณไม่ได้หายไป ลองใหม่อีกครั้งได้ครับ$/, 'This cannot load right now · your data is safe, please try again'],
  [/^ยังไม่เปิดใช้งานในเวอร์ชันนี้ · .+ จะแจ้งเมื่อพร้อมครับ$/, 'Not open in this version yet · MMD will let you know when it is ready'],
  [/^เลือกผู้ช่วย ([A-Z]+) · Coming soon$/, 'Choose $1 · Coming soon'],
  [/^กำลังตรวจ · /, 'Checking · '],
  [/^สมาชิก · /, 'Member · '],
];
function rtTranslateText(v) {
  const t = v.trim();
  if (!t || !/[฀-๿]/.test(t)) return v;
  if (RT_EN.has(t)) return v.replace(t, RT_EN.get(t));
  for (const [re, en] of RT_EN_PATTERNS) if (re.test(t)) return v.replace(t, t.replace(re, en));
  return v;
}
const RT_HOME_COPY = new Map(Object.entries({
  "ทุกวัน มีเรื่องดี ๆ": ["Good things,", "每天都有美好"],
  "ให้พบกัน": ["every day", "等你遇见"],
  "เปิดเรื่องราว": ["Open the story", "阅读故事"],
  "พื้นที่สมาชิก": ["Member space", "会员专区"],
  "ดูสถานะสมาชิก": ["View membership", "查看会员状态"],
  "วันนี้ ให้ดูแลเรื่องไหน": ["What can we take care of today?", "今天需要什么帮助？"],
  "เริ่มจากคนที่คุณสนใจ": ["Start with who you like", "从你感兴趣的人开始"],
  "ทุกนัดหมาย ในที่เดียว": ["Every appointment in one place", "在这里查看所有预约"],
  "เมนูของคุณ": ["Your menu", "你的菜单"],
  "แตะเพื่อพับหรือขยาย ไม่ต้องเปลี่ยนหน้า": ["Tap to fold or expand, no page change", "轻触即可展开或收起，无需离开本页"],
  "คำขอและประวัติ": ["Requests and history", "申请与历史记录"],
  "วัน เวลา และสถานะงาน": ["Date, time and booking status", "预约日期、时间与状态"],
  "ยอดและประวัติการชำระเงิน": ["Payment balance and history", "余额与付款记录"],
  "เลือกบริการ": ["Choose a service", "选择服务"],
  "เริ่มจากสิ่งที่อยากทำ": ["Start with what you want to do", "从你想做的事开始"],
  "สมาชิกและสิทธิ์": ["Membership and benefits", "会员与权益"],
  "ระดับ วันหมดอายุ และการต่ออายุ": ["Level, expiry and renewal", "等级、到期日与续费"],
  "Care Back และคูปอง": ["Care Back and coupons", "Care Back 与优惠券"],
  "สิทธิ์ที่ใช้ได้ตอนนี้": ["Benefits you can use now", "当前可用权益"],
  "ผู้ช่วยหลัก": ["Main companion", "主要助理"],
  "เร็ว ๆ นี้": ["Coming soon", "即将开放"],
  "ผู้ช่วยสมาชิก": ["Member concierge", "会员助理"],
  "TMIB · เรื่องราวปีสี่": ["TMIB · Year Four story", "TMIB · 第四年的故事"],
  "เบื้องหลังช่วงเวลาของคุณ": ["Behind your moments", "美好时刻的幕后故事"],
  "ข้อมูลบัญชี": ["Account details", "账户资料"],
  "เข้าใช้งานไม่ได้ / ให้ช่วยดูแล": ["Can't sign in / get help", "无法登录或需要帮助"],
  "การตั้งค่า": ["Settings", "设置"],
  "การแจ้งเตือนและความเป็นส่วนตัว": ["Notifications and privacy", "通知与隐私"],
  "กลับหน้าเปิด": ["Back to start", "返回起始页"],
  "คนที่เข้ากับคุณ": ["Your kind of company", "与你合拍的人"],
  "การเลือกผู้ช่วยหลักจะเปิดเร็ว ๆ นี้": ["Choosing a main companion opens soon", "即将开放主要助理选择"],
  "เบื้องหลัง": ["Behind", "幕后故事"],
  "ความร่วมมือที่ดี": ["good partnerships", "携手合作"],
  "รู้จักฝ่าย Partner": ["Meet the Partner team", "认识合作伙伴团队"],
  "อีกด้านของช่วงเวลาคุณ": ["The other side of your moments", "探索时光的另一面"],
  "หน้าหลัก": ["Home", "首页"],
  "จอง": ["Book", "预约"],
  "สมาชิก": ["Member", "会员"],
  "กลับหน้าหลัก": ["Back to Home", "返回首页"],
  "ภาษา": ["Language", "语言"],
  "สี่หนุ่ม · MMD NOW": ["HITO, HIMA, HIRO and HIEI · MMD NOW", "四位男士 · MMD NOW"],
  "เมนูทั้งหมด": ["All menus", "全部菜单"],
  "เมนูหลัก": ["Main menu", "主菜单"],
  "กำลังตรวจ": ["Checking", "核验中"],
  "ยังไม่เป็นสมาชิก": ["Not a member yet", "尚未加入会员"],
  "เปิดให้เลือกผู้ช่วยหลักเร็ว ๆ นี้": ["Choosing a main companion opens soon", "即将开放主要助理选择"],
  "ทุกเรื่องของคุณอยู่ที่นี่": ["Everything you need is here", "你的服务都在这里"],
  "ข่าวสารสำหรับสมาชิก": ["Member news", "会员资讯"],
  "เวลาของคุณ": ["Your time.", "你的时间，"],
  "ให้ผมดูแล": ["Let me take care of it.", "让我为你安排。"],
  "ให้ Kenji ดูแล": ["Ask Kenji", "请 Kenji 协助"],
  "SĪGIL · สมาชิก": ["SĪGIL · Member", "SĪGIL · 会员"],
  "พื้นที่ SĪGIL": ["SĪGIL member space", "SĪGIL 会员专区"],
  "ตรวจสิทธิ์สมาชิก": ["Check membership access", "查看会员权限"],
  "บัตรและช่องทางดูแลสมาชิก": ["Your card and member support", "会员卡与专属服务"],
  "TMIB · เรื่องราวอีกด้าน": ["TMIB · The other side of the story", "TMIB · 故事的另一面"],
  "หลังปีสี่ · SĪGIL": ["After Year Four · SĪGIL", "第四年之后 · SĪGIL"],
  "ดูบัตรและสิทธิ์": ["View card and benefits", "查看会员卡与权益"],
  "กลับ Curated": ["Back to Curated", "返回 Curated"],
  "Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL": ["Kenji welcomes you to the SĪGIL lounge", "Kenji 在 SĪGIL 会客厅迎接你"],
  "ประตูวงกลม SĪGIL ชั้นใต้ดิน": ["The round door to the SĪGIL lounge", "通往 SĪGIL 地下会客厅的圆门"],
  "Kenji · SĪGIL NOW": ["Kenji · SĪGIL NOW", "Kenji · SĪGIL NOW"],
  "เลือกหรือเปลี่ยน ประวัติยังอยู่ครบ": ["Choose or change your assistant and keep your history", "选择或更换助理，历史记录将保留"],
  "MMD NOW": ["MMD NOW", "MMD NOW"],
  "SĪGIL NOW": ["SĪGIL NOW", "SĪGIL NOW"],
  "เมนู": ["Menu", "菜单"],
  "ศูนย์การชำระเงิน": ["Payment Center", "支付中心"],
  "แคตตาล็อกนายแบบ": ["Public Models", "公开模特目录"],
  "งานและการชำระเงิน": ["Bookings and payments", "预约与付款"],
  "สมาชิกและสิทธิประโยชน์": ["Membership and benefits", "会员与权益"],
  "เรื่องราวและผู้ช่วย": ["Stories and assistants", "品牌故事与助手"],
  "บัญชี": ["Account", "账户"],
  "Points & Wallet": ["Points & Wallet", "积分与钱包"],
  "โปรไฟล์": ["Profile", "个人资料"],
  "งานของฉัน": ["My bookings", "我的预约"],
  "ค้นหาและจอง": ["Find and book", "查找与预约"],
  "THE CURATED EDIT": ["THE CURATED EDIT", "精选专辑"],
  "01 / NOW": ["01 / NOW", "01 / 此刻"],
  "YOUR NEXT MOMENT": ["YOUR NEXT MOMENT", "你的下一刻"],
  "YOUR SPACE": ["YOUR SPACE", "你的空间"],
  "BY YOUR SIDE": ["BY YOUR SIDE", "伴你左右"],
  "THE PEOPLE / YUKI": ["THE PEOPLE / YUKI", "人物 / YUKI"],
  "THE PRIVATE EDITION": ["THE PRIVATE EDITION", "私人专辑"],
  "THE PEOPLE BEHIND YOUR MOMENTS": ["THE PEOPLE BEHIND YOUR MOMENTS", "陪你创造回忆的人"],
  "Every story": ["Every story", "每个故事"],
  "has a beginning.": ["has a beginning.", "都有一个开始。"],
  "Discreet by desire.": ["Discreet by desire.", "珍视私密。"],
  "Elegance by choice.": ["Elegance by choice.", "选择优雅。"],
  "YOUR PRIVATE HOME": ["YOUR PRIVATE HOME", "你的私人空间"],
  "01 / PRIVATE": ["01 / PRIVATE", "01 / 私人"],
  "DISCRETION / PERSONAL ATTENTION / YOUR OWN PACE": ["DISCRETION / PERSONAL ATTENTION / YOUR OWN PACE", "私密 / 专属关怀 / 自在步调"],
  "AGENCY / CASTING / PRODUCTION HOUSE / BANGKOK": ["AGENCY / CASTING / PRODUCTION HOUSE / BANGKOK", "经纪 / 选角 / 制作 / 曼谷"],
  "Kenji · Member Concierge": ["Kenji · Member Concierge", "Kenji · 会员礼宾"],
  "About / End Credits": ["About / End Credits", "关于我们 / 幕后名单"],
  "Recovery": ["Recovery", "恢复账户"],
  "SĪGIL MEMBERSHIP": ["SĪGIL MEMBERSHIP", "SĪGIL 会员"],
  "A private world.": ["A private world.", "专属天地，"],
  "Yours to discover.": ["Yours to discover.", "等你探索。"],
  "SĪGIL News": ["SĪGIL News", "SĪGIL 资讯"],
  "CURATED": ["CURATED", "精选"],
  "PRIVATE": ["PRIVATE", "私人"],
}));

function rtMemberLocaleView() {
  return RT.rt.session === 'ok' && ['home', 'sigil-home', 'menu'].includes(current);
}
function rtMemberText(value, lang) {
  const text = value.trim();
  if (!text || lang === 'th') return value;
  const column = lang === 'zh' ? 1 : 0;
  const translated = RT_HOME_COPY.get(text)?.[column];
  if (translated) return value.replace(text, () => translated);
  const choose = /^เลือกผู้ช่วย (HITO|HIMA|HIRO|HIEI) · (?:เร็ว ๆ นี้|Coming soon)$/.exec(text);
  if (choose) return lang === 'zh' ? `选择 ${choose[1]} · 即将开放` : `Choose ${choose[1]} · Coming soon`;
  if (lang === 'en') return rtTranslateText(value);
  return value.replace(/^(กำลังตรวจ|สมาชิก|ยังไม่เป็นสมาชิก)(?= · )/, term => RT_HOME_COPY.get(term)[1]);
}
function rtTranslate() {
  const memberView = rtMemberLocaleView();
  const lang = memberView ? rtLang() : rtEnActive() ? 'en' : 'th';
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  rtLangSwitch(lang, memberView);
  if (lang === 'th') return;
  const translate = memberView ? value => rtMemberText(value, lang) : rtTranslateText;
  const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) n.nodeValue = translate(n.nodeValue);
  app.querySelectorAll('[aria-label],[alt]').forEach(el => {
    for (const attr of ['aria-label', 'alt']) if (el.hasAttribute(attr)) el.setAttribute(attr, translate(el.getAttribute(attr)));
  });
}
function rtLangSwitch(lang, memberView) {
  app.querySelector('.rt-lang')?.remove();
  if (!memberView && (world !== 'curated' || !RT_EN_VIEWS.has(current))) return;
  const nav = document.createElement('nav');
  nav.className = 'rt-lang';
  nav.setAttribute('aria-label', {th: 'ภาษา', en: 'Language', zh: '语言'}[lang]);
  for (const code of memberView ? ['th', 'en', 'zh'] : ['th', 'en']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.rtLang = code;
    button.textContent = code.toUpperCase();
    button.setAttribute('aria-pressed', String(code === lang));
    button.onclick = () => {
      if (code === lang) return;
      const folds = new Map(Array.from(app.querySelectorAll('details[data-fold]'), d => [d.dataset.fold, d.open]));
      const url = new URL(location.href);
      if (code === 'th') url.searchParams.delete('lang'); else url.searchParams.set('lang', code);
      history.replaceState(history.state, '', url);
      render();
      for (const d of app.querySelectorAll('details[data-fold]')) if (folds.has(d.dataset.fold)) d.open = folds.get(d.dataset.fold);
      app.querySelector(`[data-rt-lang="${code}"]`)?.focus({preventScroll: true});
    };
    nav.append(button);
  }
  const mast = app.querySelector('header');
  if (mast) mast.after(nav); else app.prepend(nav);
}

const rtPriorRender = render;
render = function () {
  const R = RT.rt;
  if (R.session === 'ok') {
    world = R.brand;
    if (world === 'curated' && current === 'sigil-home') current = 'home';
    if (world === 'sigil' && current === 'home') current = 'sigil-home';
  }
  if (false && RT.BOOKING.has(current) && R.session === 'ok') { location.href = RT.bookingUrl(world); return; }
  // While reads are in flight the skin must not reroute a deep link; the loading page is shown instead.
  if (R.session === 'checking') state.access = 'active';
  // SĪGIL home is private: only the resolver's access=granted opens it.
  if (R.session === 'ok' && current === 'sigil-home' && R.membership?.data?.access !== 'granted') current = 'access';
  rtPriorRender();
  rtTranslate(); // the masthead is drawn outside bind()
  document.title = world === 'sigil' ? 'SĪGIL' : 'MY MMD';
  document.documentElement.dataset.mmdApp = '2027';
  if (R.session === 'ok') document.documentElement.dataset.mmdWorld = world === 'sigil' ? 'sigil' : 'public';
  else delete document.documentElement.dataset.mmdWorld;
};

try { window.MMDBootDiagnostic?.enter(); } catch {}
RT.boot();
