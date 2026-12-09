// MY MMD V Final origin. Presentation only: no cookies, no member data, no writes.
// Reached only through member-dashboard-chat-worker, which checks the release header
// on every response. Pages: "/" and "/membership"; everything else is a pinned file:
// either a static asset of this release, or a skin file read from the SKIN Worker
// and served only when its sha256 matches the pinned digest (as staging does).
import {RELEASE, PATHS, SKIN, SKIN_ORIGIN} from './release.mjs';

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json',
};
const PAGES = new Set(['/', '/membership']);

function empty(status, extra = {}) {
  return new Response(null, {status, headers: {'cache-control': 'no-store', 'x-mmd-next-lv-release': RELEASE, ...extra}});
}
async function hex(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function skinFile(env, key) {
  if (!env.SKIN?.fetch) return null;
  try {
    const res = await env.SKIN.fetch(new Request(SKIN_ORIGIN + key, {redirect: 'manual', signal: AbortSignal.timeout(10000)}));
    if (res.status !== 200) return null;
    const bytes = await res.arrayBuffer();
    return (await hex(bytes)) === SKIN[key] ? bytes : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    if (!['GET', 'HEAD'].includes(request.method)) return empty(405, {allow: 'GET, HEAD'});
    const url = new URL(request.url);
    const page = PAGES.has(url.pathname);
    const key = page ? 'index.html' : url.pathname.slice(1);
    let body;
    if (page || PATHS.has(key)) {
      try {
        const asset = await env.ASSETS.fetch(new Request(new URL('/' + key, url.origin), {method: 'GET', redirect: 'manual'}));
        if (asset.status !== 200) return empty(503);
        body = asset.body;
      } catch {
        return empty(503);
      }
    } else if (Object.hasOwn(SKIN, key)) {
      body = await skinFile(env, key);
      if (!body) return empty(503);
    } else {
      return empty(404);
    }
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'content-type': TYPES[key.split('.').pop()],
        'cache-control': page ? 'private, no-store' : 'public, max-age=31536000, immutable',
        'x-mmd-next-lv-release': RELEASE,
        'x-content-type-options': 'nosniff',
        'x-robots-tag': 'noindex, nofollow',
      },
    });
  },
};
