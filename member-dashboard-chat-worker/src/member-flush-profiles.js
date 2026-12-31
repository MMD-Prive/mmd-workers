import { socialClub, profileSocial } from './my-mmd-social-club.mjs';
import { words, style, renderCuratedFlushGrid, curatedFlushGalleryScript, memberFlushItemUrls } from '../../shared/member-flush-gallery.mjs';
import { renderModelProfile } from '../../r5/vfinal/presentation.mjs';
import { memberFlushProfileAssets } from './artifacts/member-flush-profile-assets.mjs';
import { memberFlushHomeLinkScript, memberHomeHeaderStyle, memberHomeHeaderLogo } from './member-flush-home-link.js';

const ROOT = '/my-mmd/profiles';
const API = '/member/api/liff/flush-profiles';
const RECORD = /^rec[A-Za-z0-9]{14,24}$/;
const HOSTS = new Set(['mmdbkk.com', 'www.mmdbkk.com']);
const COOKIE = /(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/;
const LANGUAGES = new Set(['th', 'en', 'zh']);
const HEADERS = Object.freeze({
  'cache-control': 'private, no-store', 'cdn-cache-control': 'no-store',
  'cloudflare-cdn-cache-control': 'no-store', vary: 'Cookie',
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow', 'cross-origin-resource-policy': 'same-origin',
});
const CSP = "default-src 'none'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const empty = (status, extra = {}) => new Response(null, { status, headers: { ...HEADERS, ...extra } });
const redirect = location => empty(303, { location });
const COPY = {
  th: { home: 'กลับหน้าหลัก', denied: 'ยังเปิดรายการนี้ไม่ได้', retry: 'เปิดอีกครั้ง', unavailable: 'ยังเชื่อมต่อไม่ได้ กรุณาลองอีกครั้ง', missing: 'รายการนี้ยังไม่พร้อมแสดง', pending: 'กำลังตรวจสอบการเชื่อมบัญชี' },
  en: { home: 'Back to home', denied: 'These profiles are not available', retry: 'Try again', unavailable: 'Unable to connect. Please try again.', missing: 'This profile is not available', pending: 'Your account connection is being checked' },
  zh: { home: '返回首页', denied: '暂时无法查看这些资料', retry: '重试', unavailable: '暂时无法连接，请重试。', missing: '此资料暂不可用', pending: '正在核对账户关联' },
};

function parameters(params, allowed = ['scope', 'lang']) {
  if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) return null;
  const scope = params.get('scope') || 'public';
  const lang = params.get('lang') || 'th';
  return ['public', 'private'].includes(scope) && LANGUAGES.has(lang) ? { scope, lang } : null;
}

// A finite same-host return path. It conveys navigation only, never identity or grants.
export function memberFlushReturnTarget(value) {
  if (typeof value !== 'string' || !value.startsWith(ROOT) || value.length > 160 || /[#\\\s]/.test(value)) return '';
  let url;
  try { url = new URL(value, 'https://mmdbkk.com'); } catch { return ''; }
  const match = /^\/my-mmd\/profiles(?:\/(rec[A-Za-z0-9]{14,24}))?\/?$/.exec(url.pathname);
  const params = parameters(url.searchParams);
  if (url.origin !== 'https://mmdbkk.com' || !match || !params) return '';
  return ROOT + (match[1] ? '/' + match[1] : '') + '?' + new URLSearchParams(params);
}

function legacyTarget(url) {
  if (!['/my-mmd', '/my-mmd/', '/my-mmd/home'].includes(url.pathname)) return undefined;
  const p = url.searchParams;
  if (p.has('session_id')) return undefined;
  // `view=profile` without a model selector is the member's own account page.
  if (p.get('view') === 'profile' && !['model_profile', 'model', 'new_model_photo'].some(key => p.has(key))) return undefined;
  if (!p.has('model_profile') && !['discovery', 'profile'].includes(p.get('view'))) return undefined;
  const params = parameters(p, ['scope', 'lang', 'view', 'model_profile', 'model', 'new_model_photo', 'variant']);
  if (!params) return '';
  const ids = ['model_profile', 'model', 'new_model_photo'].filter(key => p.has(key));
  if (ids.length > 1 || (ids.length && !RECORD.test(p.get(ids[0]))) || p.has('variant') &&
    (!p.has('new_model_photo') || p.get('variant') !== 'thumbnail')) return '';
  if (p.has('model_profile') && (p.has('view') || p.has('variant'))) return '';
  if (p.has('model') && p.get('view') !== 'profile') return '';
  if (p.has('new_model_photo') && p.get('view') !== 'discovery') return '';
  if (p.get('view') === 'profile' && !p.has('model')) return '';
  if (p.has('new_model_photo')) return API + '/' + p.get('new_model_photo') + '/photo?scope=' + params.scope;
  return ROOT + (ids.length ? '/' + p.get(ids[0]) : '') + '?' + new URLSearchParams(params);
}

export function isMemberFlushPageRequest(request) {
  const url = new URL(request.url);
  if (!HOSTS.has(url.hostname)) return false;
  return url.pathname === ROOT || url.pathname.startsWith(ROOT + '/') || url.pathname === '/my-mmd/gallery.js'
    || legacyTarget(url) !== undefined;
}

function staticResponse(request, path) {
  let contentType, body;
  if (path === ROOT + '/social.js') {
    contentType = 'text/javascript; charset=utf-8';
    body = '(' + socialClub.toString() + ')();';
  } else if (path === ROOT + '/home-2027.css') {
    contentType = 'text/css; charset=utf-8';
    body = memberHomeHeaderStyle();
  } else if (path === ROOT + '/home-2027.svg') {
    contentType = 'image/svg+xml; charset=utf-8';
    body = memberHomeHeaderLogo();
  } else if (path === '/my-mmd/gallery.js' || path === ROOT + '/entry.js') {
    contentType = 'text/javascript; charset=utf-8';
    const fn = path === '/my-mmd/gallery.js' ? curatedFlushGalleryScript : memberFlushHomeLinkScript;
    body = '(' + fn.toString() + ')();';
  } else {
    const key = path.slice(ROOT.length + 1);
    if (!Object.hasOwn(memberFlushProfileAssets, key)) return null;
    const asset = memberFlushProfileAssets[key];
    contentType = asset.contentType;
    body = Uint8Array.from(atob(asset.base64), char => char.charCodeAt(0));
  }
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: { ...HEADERS, 'cache-control': 'public, max-age=0, must-revalidate', 'content-type': contentType },
  });
}

function shell({ scope, lang }, inner, assetBase, canOpen = false) {
  const w = words[lang], t = COPY[lang], privateSide = scope === 'private';
  const logo = assetBase + '/brand/' + (privateSide ? 'sigil-2027.webp' : 'mmd-2027.webp');
  const languages = ['th', 'en', 'zh'].map(l => '<a lang="' + l + '" ' + (lang === l ? 'aria-current="page" ' : '')
    + 'href="' + ROOT + '?scope=' + scope + '&amp;lang=' + l + '">' + ({ th: 'TH', en: 'EN', zh: '中文' })[l] + '</a>').join(' · ');
  // Preserve the original home link until the shared bar is fully loaded.
  const curated = !privateSide;
  const galleryStyle = curated ? `
[data-curated-site-header]:not([hidden]) + main[data-curated-gallery] > header{margin:0;padding:0;border:0}
[data-curated-site-header]:not([hidden]) + main[data-curated-gallery] > header > a{display:none}
.curated-recovery{display:grid;gap:12px;margin-top:20px}
.curated-recovery :is(a,button){min-height:46px;display:grid;place-items:center;font-size:16px;border:1px solid var(--accent);border-radius:8px}
.curated-recovery button{background:var(--accent);color:white}
.curated-recovery button[hidden]{display:none}
.curated-recovery button:disabled{opacity:.7}
main[data-curated-gallery] :is(a,button){scroll-margin-top:calc(70px + env(safe-area-inset-top,0px))}
` : '';
  const viewer = '<dialog data-curated-flush-dialog aria-label="' + w[10] + '"><button type="button" aria-label="' + w[5] + '">'
    + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>'
    + '<span role="status" data-loading="' + w[6] + '" data-unavailable="' + w[7] + '"></span></dialog><script src="/my-mmd/gallery.js" defer></script>';
  return '<!doctype html><html lang="' + lang + '" data-mmd-app="2027"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    + '<title>' + w[0] + ' · ' + (privateSide ? 'SĪGIL' : 'MY MMD') + '</title><style>' + style + galleryStyle + '</style>'
    + (curated ? '<script defer src="/my-mmd/profiles/entry.js"></script>' : '') + '</head><body class="' + (privateSide ? 'private' : 'curated') + '"><main' + (curated ? ' data-curated-gallery' : '') + '>'
    + '<header><a href="/my-mmd/"><img src="' + logo + '" alt="' + (privateSide ? 'SĪGIL' : 'MMD') + '"></a><b>' + (privateSide ? 'SĪGIL PRIVATE' : 'CURATED') + '</b></header>'
    + '<h1>' + w[0] + '</h1>' + inner + '<footer><a href="/my-mmd/">‹ ' + t.home + '</a><nav aria-label="Language">' + languages + '</nav></footer></main>'
    + (canOpen ? viewer : '') + '</body></html>';
}

function htmlResponse(request, html, status = 200) {
  return new Response(request.method === 'HEAD' ? null : html, { status, headers: {
    ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP,
  } });
}

function safeItem(item, scope) {
  const urls = memberFlushItemUrls(item);
  return urls?.scope === scope && typeof item.name === 'string' && item.name.trim().length > 0
    && item.name.length <= 120 && !/[\u0000-\u001f\u007f]/.test(item.name);
}

async function renderPage(request, env, target, assetBase) {
  const url = new URL(target, request.url), params = parameters(url.searchParams);
  const id = url.pathname.slice(ROOT.length + 1), w = words[params.lang], t = COPY[params.lang];
  const verify = () => redirect('/member/liff?intent=status&return_to=' + encodeURIComponent(target));
  if (!COOKIE.test(request.headers.get('cookie') || '')) return verify();
  // Keep recovery explicit. No automatic login loop or unchecked gallery retry.
  const recovery = (status) => {
    const statusLink = '<a href="https://liff.line.me/2010862595-yT4DCEMc/?intent=status&amp;view=status22">MY STATUS ↗</a>';
    if (status === 403) return '<div class="curated-recovery">' + statusLink + '</div>';
    const [label, unlinked, unavailable] = {
      th: ['ตรวจสอบอีกครั้ง', 'ยังยืนยันสมาชิกไม่ได้ กรุณาเปิด MY STATUS ด้วย LINE ที่ใช้สมัคร', 'ตรวจสอบไม่สำเร็จ กรุณาลองอีกครั้ง'],
      en: ['Check again', 'Open MY STATUS with the LINE account you used to join.', 'Unable to check. Please try again.'],
      zh: ['重新检查', '请使用注册时的 LINE 账号打开 MY STATUS。', '暂时无法检查，请重试。'],
    }[params.lang];
    return '<div class="curated-recovery"><button type="button" hidden data-curated-recheck data-checking="' + t.pending
      + '" data-unlinked="' + unlinked + '" data-unavailable="' + unavailable + '">' + label + '</button>'
      + statusLink + '</div>';
  };
  const fail = (status, message) => htmlResponse(request, shell(params,
    '<p role="status">' + message + '</p>' + (params.scope === 'public' && [403, 409].includes(status) ? recovery(status) : '')
      + (status >= 500 ? '<p><a href="' + esc(target) + '">' + t.retry + ' →</a></p>' : ''), assetBase), status);
  if (typeof env?.MEMBER_PAGES_WORKER?.fetch !== 'function') return fail(503, t.unavailable);
  const headers = new Headers({ accept: 'application/json' });
  for (const key of ['cookie', 'origin', 'sec-fetch-site']) if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  let response, data;
  try {
    response = await env.MEMBER_PAGES_WORKER.fetch(new Request(new URL(API + (id ? '/' + id : '') + '?scope=' + params.scope, request.url), {
      headers, redirect: 'manual',
    }));
    if (response.status === 401) return verify();
    if (response.status === 403) return fail(403, t.denied);
    if (response.status === 404) return fail(404, t.missing);
    if (response.status === 409) return fail(409, t.pending);
    if (!response.ok || !/application\/json\b/.test(response.headers.get('content-type') || '')) return fail(503, t.unavailable);
    const raw = await response.text();
    if (raw.length > 128 * 1024) return fail(503, t.unavailable);
    data = JSON.parse(raw);
  } catch { return fail(503, t.unavailable); }
  if (data?.ok !== true || data.scope !== params.scope) return fail(503, t.unavailable);
  if (id) {
    if (data.item?.id !== id || !safeItem(data.item, params.scope)) return fail(503, t.unavailable);
    // Explicit customer projection: never pass an owner profile or unknown fields to the renderer.
    const item = { id, name: data.item.name, image_url: data.item.image_url, profile_url: data.item.profile_url,
      public_profile: { work_capabilities: [] }, media: [], privateMedia: [], hasPrivate: false };
    for (const key of ['height_cm', 'weight_kg']) if (typeof data.item[key] === 'number' && Number.isFinite(data.item[key])) item[key] = data.item[key];
    const detail = renderModelProfile(item, params.lang, params.scope === 'private' ? 'sigil' : 'public', { live: true, scope: params.scope });
    if (params.scope !== 'public') return htmlResponse(request, detail);
    // Keep V Final's back link, languages and viewer intact.
    const decorated = detail.replace('</head>', '<style>html.curated main[data-curated-gallery] :is(a,button){scroll-margin-top:calc(70px + env(safe-area-inset-top,0px))}'
      + '[data-curated-site-header]:not([hidden]) + main.shell[data-curated-gallery]{padding-top:0}</style>'
      + '<script defer src="/my-mmd/profiles/entry.js"></script></head>')
      .replace('<main class="shell">', '<main class="shell" data-curated-gallery>');
    return htmlResponse(request, profileSocial(decorated, id, params.lang));
  }
  if (!Array.isArray(data.items) || data.items.length > 9 || data.items.some(item => !safeItem(item, params.scope))
    || new Set(data.items.map(item => item.id)).size !== data.items.length) return fail(503, t.unavailable);
  const grid = renderCuratedFlushGrid(data.items, params.lang, w[10], w[3]);
  return htmlResponse(request, shell(params, grid ? '<p>' + w[1] + '</p>' + grid : '<p role="status">' + w[2] + '</p>', assetBase, Boolean(grid)));
}

// Synchronous null for unrelated routes is required by the outer gateway.
export function routeMemberFlushProfiles(request, env, { enabled, assetBase }) {
  if (!isMemberFlushPageRequest(request)) return null;
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method)) return empty(405, { allow: 'GET, HEAD' });
  if (!enabled) return empty(503);
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return empty(403);
  const alias = legacyTarget(url);
  if (alias !== undefined) return alias ? redirect(alias) : empty(400);
  const asset = staticResponse(request, url.pathname);
  if (asset) return url.search ? empty(404) : asset;
  const target = memberFlushReturnTarget(url.pathname + url.search);
  if (!target) return empty(404);
  return renderPage(request, env, target, assetBase);
}
