// MY MMD V Final origin. Presentation only: no cookies, no member data, no writes.
// Reached only through member-dashboard-chat-worker, which checks the release header
// on every response. Pages: "/" and "/membership"; everything else is a pinned file.
import {RELEASE, PATHS} from './release.mjs';

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json',
};
const PAGES = new Set(['/', '/membership']);

function empty(status, extra = {}) {
  return new Response(null, {status, headers: {'cache-control': 'no-store', 'x-mmd-next-lv-release': RELEASE, ...extra}});
}

export default {
  async fetch(request, env) {
    if (!['GET', 'HEAD'].includes(request.method)) return empty(405, {allow: 'GET, HEAD'});
    const url = new URL(request.url);
    const page = PAGES.has(url.pathname);
    const key = page ? 'index.html' : url.pathname.slice(1);
    if (!page && !PATHS.has(key)) return empty(404);
    let asset;
    try {
      asset = await env.ASSETS.fetch(new Request(new URL('/' + key, url.origin), {method: 'GET', redirect: 'manual'}));
    } catch {
      return empty(503);
    }
    if (asset.status !== 200) return empty(503);
    return new Response(request.method === 'HEAD' ? null : asset.body, {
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
