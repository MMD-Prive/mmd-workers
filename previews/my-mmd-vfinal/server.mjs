import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { ad } from '../../isolated-qa-staging-worker/hardlock-art.mjs';
import { localizeAd } from '../../isolated-qa-staging-worker/locale-home-qa.mjs';

const host = '127.0.0.1';
const port = Number(process.env.MMD_PREVIEW_PORT || 8874);
const home = await readFile(new URL('./home.html', import.meta.url));
const adHtml = ad.replaceAll('/qa/my-mmd-home/home', '/my-mmd/home');
const types = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2' };

http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/start') {
    const sigil = url.searchParams.get('world') === 'sigil';
    response.setHeader('Set-Cookie', `preview_world=${sigil ? 'sigil' : 'curated'}; Path=/; SameSite=Lax`);
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(localizeAd(adHtml, sigil));
    return;
  }
  if (url.pathname === '/qa/next-lv/home-access') {
    const sigil = request.headers.cookie?.split(/;\s*/).includes('preview_world=sigil');
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ audience: sigil ? 'sigil' : 'public' }));
    return;
  }
  if (url.pathname === '/my-mmd/home') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(home);
    return;
  }
  const asset = /^\/my-mmd-next-lv\/((?:[\w-]+\/)*[\w.-]+\.(js|css|webp|png|svg|woff2))$/.exec(url.pathname);
  if (asset) {
    try {
      const file = await readFile(new URL('./next-lv/' + asset[1], import.meta.url));
      response.setHeader('Content-Type', types[asset[2]]);
      response.end(file);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        response.writeHead(500).end();
        return;
      }
    }
  }
  response.writeHead(404).end();
}).listen(port, host, () => console.log(`MY MMD V Final preview at http://${host}:${port}/start`));
