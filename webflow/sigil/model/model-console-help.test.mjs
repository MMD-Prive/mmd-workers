import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountModelConsoleHelp } from './model-console-help.mjs';

function page(reply, lang = 'th') {
  const dom = new JSDOM('<body><main id="sigil-model-console-v3"><b data-session-id>sess-9</b><a data-support="urgent" href="#">old</a></main></body>', { url: 'https://mmdbkk.com/sigil/model/console?lang=' + lang });
  const win = dom.window, calls = [], old = [];
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  win.fetch = async (url, init) => { calls.push([url, JSON.parse(init.body)]); return reply(); };
  win.document.querySelector('main').addEventListener('click', () => old.push(1));
  assert.equal(mountModelConsoleHelp(win), true); assert.equal(mountModelConsoleHelp(win), false);
  return { win, calls, old, $: id => win.document.getElementById(id) };
}
test('opening never sends; sending needs one deliberate tap', async () => {
  const p = page(() => Response.json({ ok: true, delivered: true }));
  p.$('mch-open').click(); assert.equal(p.$('mch').open, true); assert.equal(p.calls.length, 0);
  assert.deepEqual([...p.win.document.querySelectorAll('#mch a')].map(a => a.getAttribute('href')), ['tel:191', 'tel:1669']);
  await p.$('mch-send').onclick();
  assert.deepEqual(p.calls, [['/v1/model/session/help', { session_id: 'sess-9' }]]);
  assert.match(p.$('mch-state').textContent, /ส่งถึงแล้ว .*ยังไม่ยืนยันว่ามีคนอ่าน/);
});
test('any unconfirmed reply says so and points to 191', async () => {
  for (const reply of [() => { throw new Error('offline'); }, () => Response.json({ ok: false }, { status: 503 }), () => Response.json({ ok: true, delivered: false }), () => new Response('<html>')]) {
    const p = page(reply); await p.$('mch-send').onclick();
    assert.match(p.$('mch-state').textContent, /ยังยืนยันไม่ได้.*191/); assert.equal('failed' in p.$('mch-state').dataset, true); assert.equal(p.$('mch-send').disabled, false);
  }
});
test('the older urgent link opens the new sheet instead', () => {
  const p = page(() => Response.json({})); p.win.document.querySelector('[data-support]').click();
  assert.equal(p.$('mch').open, true); assert.equal(p.old.length, 0);
});
test('copy follows the page language and names no brand or person', () => {
  for (const lang of ['th', 'en', 'zh']) { const p = page(() => Response.json({}), lang); p.$('mch-open').click(); assert.doesNotMatch(p.$('mch').textContent, /MMD|เปอร์|ทีม|แอดมิน/); }
  const en = page(() => Response.json({}), 'en'); assert.equal(en.$('mch-open').textContent, 'Get help');
});
