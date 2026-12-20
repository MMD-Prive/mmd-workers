// QA-only adapter for the LIFF 2027 RC presentation on mmd-isolated-qa-staging.
// The RC client stays byte-identical to the Production RC. This adapter answers
// the client's read calls from the existing QA quote (simulation, QA storage,
// production_write:false) and passes LINE start to the existing QA gateway.
// No Production endpoint, no real member data, no payment, no grant.
(() => {
  const C = window.__SIGNUP22__ || {};
  const realFetch = window.fetch.bind(window);
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  document.addEventListener('DOMContentLoaded', () => {
    if (!window.liff) return;
    const init = window.liff.init.bind(window.liff), login = window.liff.login.bind(window.liff);
    let started;
    window.liff.init = (options) => started ||= init(options);
    // Keep any LINE login return on this QA origin (the RC client targets the Production host).
    window.liff.login = (options = {}) => {
      if (options.redirectUri) { const u = new URL(options.redirectUri); u.protocol = location.protocol; u.host = location.host; options = { ...options, redirectUri: u.href }; }
      return login(options);
    };
  });
  // QA quotes require LINE even before the first public plan can be shown.
  // Use LINE Login on external browsers. Never send the QA LIFF ID to Mini App.
  let catalogLoginRequired = false;
  const plans = document.querySelector('#signup-plans');
  new MutationObserver(() => {
    const step = document.querySelector('main').dataset.step;
    const button = plans.querySelector('button.cta');
    if (!button || !window.liff || !['6', '22'].includes(step) || window.liff.isInClient()) return;
    if (step === '22' && catalogLoginRequired) {
      catalogLoginRequired = false;
      document.querySelector('#heading').textContent = 'ยืนยันบัญชี LINE';
      document.querySelector('#art .hero')?.remove();
      document.querySelector('#signup-status').textContent = 'เข้าสู่ระบบ LINE เพื่อดูแพ็กเกจสมาชิกครับ';
    } else if (step !== '6' || button.textContent !== 'เปิดใน LINE') return;
    button.textContent = 'เข้าสู่ระบบ LINE';
    button.onclick = () => {
      const back = new URL('/member/liff', location.origin);
      back.searchParams.set('intent', C.mode);
      back.searchParams.set('view', C.entryView);
      window.liff.login({ redirectUri: back.href });
    };
  }).observe(plans, { childList: true });
  async function quote(world) {
    await window.liff.init({ liffId: C.liffId });
    if (!window.liff.isLoggedIn()) throw Error('LOGIN');
    const id_token = window.liff.getIDToken();
    if (!id_token) throw Error('LOGIN');
    const r = await realFetch(C.qa.quote, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(world === 'public' ? { id_token, world: 'public' } : { id_token }) });
    const j = await r.json().catch(() => null);
    if (r.status === 403 && j?.stage === 'QA_TOKEN_EXPIRED') throw Error('LOGIN');
    if (!r.ok || j?.simulation !== true || j.production_write !== false || !Array.isArray(j.plans)) throw Error('QUOTE');
    return j.plans;
  }
  const years = (p) => Number.isInteger(p?.total_years) && p.total_years > 0 ? p.total_years : null;
  const priced = (p) => p && Number.isSafeInteger(p.amount_thb) && p.amount_thb > 0 && years(p);
  const live = (g) => g?.count >= 1 && Date.parse(g.start) <= Date.now() && Date.now() < Date.parse(g.end);
  // Simulation only. Use the QA quote's account-bound evidence, never signup price,
  // request parameters, client storage or chat. No evidence means manual review.
  const publicRates = {
    mmd_member: [5000, 590, 490, 1],
    elite: [20000, 4490, 3990, 2],
    red_card: [50000, 10499, 9499, 1],
  };
  function renewalAmount({ tier, plan, grant }) {
    if (!Object.hasOwn(publicRates, tier)) return priced(plan) ? plan.amount_thb : null;
    const [threshold, regular, special, term] = publicRates[tier];
    const history = (plan.sample ?? plan).qa_renewal;
    const spend = history?.verified_service_thb_365d;
    if (grant.count !== 1 || years(plan) !== term || history?.account_verified !== true ||
        history.history_complete !== true || !Number.isFinite(spend) || spend < 0 ||
        spend > Number.MAX_SAFE_INTEGER) return null;
    return spend >= threshold ? special : regular;
  }
  async function topGrant() {
    const plans = [...await quote('private'), ...await quote('public')];
    for (const tier of ['premium', 'standard', 'red_card', 'elite', 'mmd_member']) {
      const plan = plans.find((p) => p?.package_code === tier);
      const record = plan?.sample ?? plan;
      if (live(record?.grant)) return { tier, plan, grant: record.grant };
    }
    return null;
  }
  window.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url, location.href);
    const method = String(init.method || 'GET').toUpperCase();
    if (u.origin !== location.origin) return realFetch(input, init);
    try {
      if (u.pathname === C.startEndpoint && method === 'POST') {
        const r = await realFetch(input, init);
        const j = await r.clone().json().catch(() => null);
        return r.ok && j?.ok === true ? reply({ ok: true, data: { member_resolved: false } }) : r;
      }
      if (method !== 'GET') return realFetch(input, init);
      if (u.pathname === C.catalogEndpoint) {
        const p = (await quote('public')).find((x) => x?.package_code === 'mmd_member');
        return priced(p) ? reply({ ok: true, packages: [{ package_code: 'mmd_member', amount_thb: p.amount_thb, duration_days: years(p) * 365 }] }) : reply({ ok: false }, 503);
      }
      if (u.pathname === C.privateCatalogEndpoint) {
        const plans = await quote('private');
        const rows = ['standard', 'premium'].map((t) => plans.find((x) => x?.package_code === t)).filter(priced);
        return rows.length === 2 ? reply({ ok: true, packages: rows.map((p) => ({ package_code: p.package_code, amount_thb: p.amount_thb, duration_days: years(p) * 365 })) }) : reply({ ok: false }, 503);
      }
      if (u.pathname === C.membershipEndpoint) {
        const top = await topGrant();
        return reply(top ? { ok: true, data: { level: top.tier === 'mmd_member' ? 'public_member' : top.tier, levelVerified: true, status: 'active', expiresAt: top.grant.end } } : { ok: true, data: { levelVerified: false } });
      }
      if (u.pathname === C.renewalOfferEndpoint) {
        const top = await topGrant();
        const amount = top && renewalAmount(top);
        return reply(amount
          ? { ok: true, status: 'ready', payment_available: false, package_code: top.tier, amount_thb: amount, membership_years: years(top.plan), renewal_starts_at: top.grant.end, current_expires_at: top.grant.end }
          : { ok: true, status: 'review_required' });
      }
    } catch (e) {
      catalogLoginRequired = u.pathname === C.catalogEndpoint && e?.message === 'LOGIN';
      return reply({ ok: false }, e?.message === 'LOGIN' ? 401 : 503);
    }
    return realFetch(input, init);
  };
})();
