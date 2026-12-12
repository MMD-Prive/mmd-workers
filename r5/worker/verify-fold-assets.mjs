// The QA entrypoint passes its existing Worker and the VERIFY_FOLD_ASSETS
// static binding. The binding's directory is ./assets, with Worker-first routing.
const prefix = '/verify-fold-assets/';
const mime = new Map([
  ['mmd-2027-original-DFnNpy6f.webp', 'image/webp'],
  ['sigil-2027-original-BoGATj5h.webp', 'image/webp'],
  ['tart-ask-public-BVUFfsGo.png', 'image/png'],
  ['tart-ask-sigil-CFJ0kz-R.png', 'image/png'],
  ['sigil-verify-wall.webp', 'image/webp'],
  ['noto-thai-thai-DvQ_ZkZP.woff2', 'font/woff2'],
]);

export function withVerifyFoldAssets(worker) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith(prefix)) return worker.fetch(request, env, ctx);
      const contentType = mime.get(url.pathname.slice(prefix.length));
      if (!contentType) return new Response(null, { status: 404 });
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      }
      url.pathname = '/' + url.pathname.slice(prefix.length);
      url.search = '';
      const asset = await env.VERIFY_FOLD_ASSETS.fetch(new Request(url, { method: request.method }));
      if (asset.status !== 200) return asset;
      const headers = new Headers(asset.headers);
      headers.set('Content-Type', contentType);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(request.method === 'HEAD' ? null : asset.body, { headers });
    },
  };
}
