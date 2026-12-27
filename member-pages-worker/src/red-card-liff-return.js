const RED_CARD = '/pay/membership?package=red_card';
const ANCHOR = 'profileReady = true;';

function readEntryHint(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (!['/member/liff', '/member/liff/'].includes(url.pathname)) return null;
  const direct = url.searchParams;
  const states = [...direct.getAll('liff.state'), ...direct.getAll('liff_state')];
  if (states.length > 1) return null;
  const raw = states[0] || '';
  const nested = new URLSearchParams(raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw);
  const read = key => {
    const a = direct.getAll(key), b = nested.getAll(key);
    if (a.length > 1 || b.length > 1 || (a.length && b.length && a[0] !== b[0])) return null;
    return a[0] ?? b[0] ?? '';
  };
  // Exact navigation hint only, never entitlement or payment authority.
  if (!['campaign', 'album', 'liff_intent'].every(key => read(key) === '')) return null;
  if (read('intent') === 'signup' && read('view') === 'signup' && read('world') === 'private' && read('return_to') === '') {
    return 'private-signup';
  }
  const target = read('return_to');
  if (read('intent') === 'status' && read('view') === '' && [RED_CARD, '/booking', '/sigil/booking'].includes(target)) return target;
  return null;
}

export function isRedCardLiffReturn(request) {
  return readEntryHint(request) === RED_CARD;
}

export async function applyLiffEntryHint(request, response) {
  const target = readEntryHint(request);
  if (!target || response.status !== 200 ||
      !response.headers.get('content-type')?.includes('text/html')) return response;
  const html = await response.clone().text();
  let updated;
  let loginQuery;
  if (target === 'private-signup') {
    // Present the Private catalog inside the existing signup flow. All
    // eligibility checks and package actions remain in the original handlers.
    updated = html.replace('id="signup-heading">Public Membership', 'id="signup-heading">Private Membership')
      .replace('id="signup-packages" class="stack"', 'id="signup-packages" class="stack hidden"')
      .replace('async function readSignupCatalog() {', `async function readSignupCatalog() {
    if (signupPackages.classList.contains("hidden")) {
      if (profileReady) renderPrivateSignupPackages();
      return;
    }`)
      .replace('/?intent=signup&amp;view=signup">', '/?intent=signup&amp;view=signup&amp;world=private">');
    loginQuery = new URLSearchParams({intent: 'signup', view: 'signup', world: 'private'});
  } else {
    if (html.split(ANCHOR).length !== 2 || !html.includes('currentMemberRef = /^[a-f0-9]{64}$/')) return response;
    const injected = `${ANCHOR}\n    if (/^[a-f0-9]{64}$/.test(currentMemberRef)) { window.location.replace(${JSON.stringify(target)}); return; }`;
    updated = html.replace(ANCHOR, injected);
    if (target !== RED_CARD) loginQuery = new URLSearchParams({intent: 'status', return_to: target});
  }
  // LIFF initialization can normalize the address bar. Use the validated
  // intent captured on entry when starting an interactive login.
  if (loginQuery) {
    const callback = 'https://mmdbkk.com/member/liff?' + loginQuery;
    updated = updated.replace('window.liff.login({ redirectUri: window.location.href });',
      'window.liff.login({ redirectUri: ' + JSON.stringify(callback) + ' });');
  }
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('cache-control', 'no-store, private');
  return new Response(updated, { status: response.status, headers });
}
