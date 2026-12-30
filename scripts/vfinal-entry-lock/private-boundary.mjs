// Isolated QA only. The immutable V Final origin is never rebuilt.
export async function guardBooking(request, env, stageAccess, identity) {
  const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
  const headers = {'Cache-Control':'private, no-store', Vary:'Cookie'};
  const deny = () => new Response(null, {status:403, headers});

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const worlds = url.searchParams.getAll('world');
  const shell = path === '/booking-test/server-index.html' || path === '/booking-test';
  const direct = /^\/(?:my-mmd\/)?private-profiles?(?:\/|$)/.test(path) ||
    (path.startsWith('/my-mmd/') && url.searchParams.getAll('view').some(v => ['sigil-booking','private-profile'].includes(v))) ||
    /^\/(?:my-mmd\/)?sigil\/(?:booking|profiles?|private-profile)(?:\/|$)/.test(path);
  const privatePage = /^\/booking-test\/private-(entry|handoff|profile)(?:\/|$)/.test(path);
  const check = path === '/booking-test/api/private-access';
  if (!direct && !privatePage && !shell && !check) return null;
  if (url.origin !== origin || env.QA_ENABLED !== 'true' || env.MY_MMD_VFINAL_STAGING_RELEASE !== release)
    return deny();
  if (shell && (url.pathname !== '/booking-test/server-index.html' || worlds.length !== 1 || !['curated','sigil'].includes(worlds[0]) ||
      url.searchParams.getAll('server').join() !== '1')) return deny();
  if (check && request.method !== 'GET') return deny();
  try {
    if (shell && worlds[0] === 'curated') {
      const home = await stageAccess(request, env);
      return home.status === 200 && home.privateMember === false ? null : deny();
    }
    const [a,b] = await Promise.all([stageAccess(request,env,true), identity(request,env)]);
    if (a?.status !== 200 || a.privateMember !== true || a.standard || typeof a.subject !== 'string' || !a.subject.trim() ||
        a.subject !== a.premiumSubject || b?.privateAllowed !== true) return deny();
    return check ? new Response(null,{status:204,headers}) : null;
  } catch { return deny(); }
}

// No LINE subject, cookie or member details are sent between tabs.
export function notifySwitch(phase) {
  const key = 'qa:viewer-changed';
  const event = (phase === 'pending' ? 'pending:' : 'changed:') + Date.now() + ':' + Math.random();
  try { localStorage.setItem(key, event); } catch {}
  try { const channel = new BroadcastChannel(key); channel.postMessage(event); channel.close(); } catch {}
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('sigil-picker:')) sessionStorage.removeItem(k);
  } catch {}
}

export function protectPage() {
  const key = 'qa:viewer-changed';
  const booking = document.currentScript.dataset.page === 'booking';
  const curated = document.currentScript.dataset.page === 'curated';
  let revoked = false;
  function clearSaved() {
    try {
      for (const k of Object.keys(sessionStorage)) if (k.startsWith('sigil-picker:')) sessionStorage.removeItem(k);
    } catch {}
  }
  function reset(event) {
    const pending = String(event).startsWith('pending:');
    if (revoked) {
      if (!pending) location.replace('/my-mmd/home');
      else document.documentElement.hidden = false;
      return;
    }
    revoked = true;
    document.documentElement.hidden = true;
    window.dispatchEvent(new Event('qa:clear-private'));
    clearSaved();
    document.body?.replaceChildren();
    if (!pending) return location.replace('/my-mmd/home');
    // While LINE is choosing an account, reloading Home would restore the old cookie.
    const link = document.createElement('a');
    link.href = '/my-mmd/home';
    link.textContent = 'กลับหน้าหลักหลังยืนยันบัญชี';
    document.documentElement.replaceChildren(link);
    document.documentElement.hidden = false;
  }
  if (curated) {
    clearSaved();
    const privateControls = [
      '[data-go="sigil-booking"]','[data-go="private-profile"]','[data-private-profile]',
      '[data-world="sigil"][data-go^="booking"]','[data-next="sigil-booking"]',
      '[data-next="private-profile"]','.vf-book'
    ].join(',');
    function filter() {
      for (const el of document.querySelectorAll(privateControls + ",a[href]")) {
        if (el.matches('a[href]') && !el.matches(privateControls)) {
          let u;
          try { u = new URL(el.href); } catch { continue; }
          if (!/\/sigil\/(booking|profiles?|private-profile)|\/booking-test\/(api\/)?private-|\/private-profile/.test(u.pathname) &&
              !u.searchParams.getAll('world').includes('sigil') &&
              !['sigil-booking','private-profile'].includes(u.searchParams.get('view'))) continue;
        }
        el.remove();
      }
    }
    new MutationObserver(filter).observe(document.documentElement,{subtree:true, childList:true,
      attributes:true,attributeFilter:['href','data-go','data-next','data-world','data-private-profile']});
    filter();
  }
  const epoch = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const initial = epoch();
  window.addEventListener('storage', e => { if (e.key === key) reset(e.newValue); });
  try { const channel = new BroadcastChannel(key); channel.onmessage = e => reset(e.data); } catch {}
  let sequence = 0;
  async function restore() {
    if (document.hidden) return;
    if (epoch() !== initial) return reset(epoch());
    if (revoked) return;
    const ticket = ++sequence;
    document.documentElement.hidden = true;
    try {
      const response = await fetch(booking ? '/booking-test/api/private-access' : '/qa/next-lv/home-access',
        {credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      const ok = booking ? response.status === 204 : response.ok && (await response.json()).audience === (curated ? 'public' : 'sigil');
      if (epoch() !== initial) return reset(epoch());
      if (!ok) return reset();
      if (!revoked && ticket === sequence && !document.hidden) document.documentElement.hidden = false;
    } catch { reset(); }
  }
  function cover() { ++sequence; document.documentElement.hidden = true; }
  window.addEventListener('pagehide', cover);
  window.addEventListener('pageshow', e => e.persisted ? restore() : undefined);
  document.addEventListener('visibilitychange', () => document.hidden ? cover() : restore());
}
