// This module serves only the coupon view of the pinned, static V Final release.
// Neither the origin nor a URL parameter is an identity provider.
export const release = '1c35f9f9e4643ea71d18303e940460eaae40a8973775893cdfeb2c5b4f501331';
const mount = '/my-mmd/_vfinal/' + release + '/';
const hosts = new Set(['https://mmdbkk.com', 'https://www.mmdbkk.com']);
const homes = new Set(['/my-mmd', '/my-mmd/', '/my-mmd/entry', '/my-mmd/home']);
const views = new Set(['coupon', 'coupons']);
const aliases = new Set(['/my-mmd/coupons', '/my-mmd/coupons/']);
const cookie = /(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/;
const empty = (status, headers = {}) => new Response(null, {
  status, headers: {'cache-control':'private, no-store', 'referrer-policy':'no-referrer', ...headers}
});
const redirect = location => empty(303, {location});

export function enabled(env) {
  return env.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === 'true' &&
    env.MY_MMD_CARE_BACK_LIFF_ENABLED === 'true' && env.QA_ENABLED !== 'true' &&
    typeof env.MY_MMD_CARE_BACK_ORIGIN?.fetch === 'function' &&
    typeof env.MEMBER_PAGES_WORKER?.fetch === 'function';
}

function fromCouponApp(request, url) {
  // Presentation selection only. Member Pages authenticates every read independently.
  try {
    const source = new URL(request.headers.get('referer'));
    return source.origin === url.origin && source.pathname === mount + '_home';
  } catch { return false; }
}

async function shell(request, env, proxy) {
  const response = await proxy(request, {MY_MMD_VFINAL_PREVIEW_ORIGIN:env.MY_MMD_CARE_BACK_ORIGIN},
    '/', true, release);
  const safe = new Response(response.body, response);
  safe.headers.set('referrer-policy', 'same-origin');
  return safe;
}

export function routeCareBack(request, env, proxy) {
  const url = new URL(request.url);
  if (!hosts.has(url.origin) || !enabled(env)) return null;
  const {pathname:path, searchParams:q} = url;
  if (path === '/api/member/app/coupons') {
    if (!q.has('status') && !fromCouponApp(request, url)) return null;
    if (request.method !== 'GET') return empty(405, {allow:'GET'});
    const headers = new Headers(request.headers);
    headers.delete('referer');
    headers.set('x-mmd-coupon-view', 'care-back-v1');
    return env.MEMBER_PAGES_WORKER.fetch(new Request(request, {headers, redirect:'error'}));
  }

  const pinned = path.startsWith(mount);
  const direct = aliases.has(path) || (homes.has(path) && views.has(q.get('view')));
  if (!pinned && !direct) return null;
  if (!pinned && (q.has('session_id') ||
      /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get('cookie') || ''))) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return empty(405, {allow:'GET, HEAD'});
  if (pinned && path !== mount + '_home') {
    const file = path.slice(mount.length);
    if (!/^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/.test(file) ||
        (url.search && (q.size !== 1 || !/^[a-zA-Z0-9_.-]{1,80}$/.test(q.get('v') || '')))) return empty(404);
    return proxy(request, {MY_MMD_VFINAL_PREVIEW_ORIGIN:env.MY_MMD_CARE_BACK_ORIGIN}, '/' + file, false, release);
  }
  if (Array.from(q.keys()).some(k => !['view','world','ref','lang'].includes(k) || q.getAll(k).length !== 1) ||
      (q.has('lang') && !['th','en','zh'].includes(q.get('lang'))) ||
      (q.has('world') && !['sigil','private','public','curated'].includes(q.get('world'))) ||
      (q.has('ref') && !/^cb90-[a-f0-9]{64}$/.test(q.get('ref')))) return empty(400);
  // Reloading a different view after SPA navigation must return to the existing Home release.
  if (pinned && !views.has(q.get('view'))) {
    const view = q.get('view') || 'home';
    return /^[a-z-]{1,48}$/.test(view) ? redirect('/my-mmd/?view=' + view) : empty(400);
  }
  if (q.has('view') && !views.has(q.get('view'))) return empty(400);
  if (!cookie.test(request.headers.get('cookie') || '')) return redirect('/member/liff?intent=status&view=coupons');
  if (pinned && q.get('view') === 'coupon') return shell(request, env, proxy);
  // The authenticated profile determines the brand. Never copy identity hints or arbitrary query params.
  return redirect(mount + '_home?view=coupon' + (q.has('ref') ? '&ref=' + q.get('ref') : '') +
    (q.has('lang') ? '&lang=' + q.get('lang') : ''));
}
