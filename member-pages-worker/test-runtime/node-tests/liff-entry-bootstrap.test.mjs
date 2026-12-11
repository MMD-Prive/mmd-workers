import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const output = await mkdtemp(join(tmpdir(), 'mmd-liff-bootstrap-'));
let worker;
before(async () => {
  const outfile = join(output, 'worker.mjs');
  // Exercise the production entry and its rebundled live baseline.
  await build({
    entryPoints: [fileURLToPath(new URL('../../src/model-console-live-entrypoint.js', import.meta.url))],
    bundle: true, keepNames: true, format: 'esm', platform: 'neutral', outfile,
    logLevel: 'silent',
    plugins: [{
      name: 'worker-base-classes',
      setup(builder) {
        builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'base', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export class WorkerEntrypoint {} export class DurableObject {}',
        }));
      },
    }],
  });
  worker = (await import(pathToFileURL(outfile))).default;
});
after(() => rm(output, { recursive: true, force: true }));

for (const tracked of [false, true]) {
  test(tracked ? 'tracked www card reaches LINE verification' : 'public status reaches LINE verification', async t => {
    const url = new URL('https://mmdbkk.com/member/liff?intent=status&world=public');
    const env = { LINE_LIFF_ID: '2010862595-yT4DCEMc' };
    if (tracked) {
      url.searchParams.set('utm_source', 'chatgpt.com');
      const oldUrl = new URL(url);
      oldUrl.host = 'www.mmdbkk.com';
      const redirect = await worker.fetch(new Request(oldUrl), env, {});
      assert.equal(redirect.status, 302);
      assert.equal(redirect.headers.get('location'), url.href);
    }
    const response = await worker.fetch(new Request(url), env, {});
    assert.equal(response.status, 200);
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', error => {
      if (error.type === 'unhandled exception') errors.push(error.detail?.message || error.message);
    });
    let loginRedirect;
    const dom = new JSDOM(await response.text(), {
      url: url.href, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window) {
        Object.assign(window, { Request, Response, Headers });
        window.fetch = async () => Response.json({ ok: false }, { status: 401 });
        window.liff = {
          init: async () => {}, isLoggedIn: () => false, isInClient: () => false,
          login: ({ redirectUri }) => { loginRedirect = redirectUri; },
        };
      },
    });
    t.after(() => dom.window.close());
    assert.deepEqual(errors, []);
    const button = dom.window.document.getElementById('intro-continue');
    for (let n = 0; button.disabled && n < 100; n++) await delay(20);
    assert.equal(button.disabled, false);
    button.click();
    for (let n = 0; !loginRedirect && n < 100; n++) await delay(20);
    assert.deepEqual(errors, []);
    assert.equal(loginRedirect, url.href);
  });
}
