import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildJobModelCover } from '../../../scripts/build-job-model-cover.mjs';
const page = (state, remark = '') => `<main id="mmd-model-confirm-v15" data-mmd-state="${state}"><b data-m-time>19:00–21:00</b><b data-m-date>1 ม.ค. 2570</b><b data-m-location>โรงแรมทดสอบ</b><b data-m-client>คุณทดสอบ</b><b data-m-type>PN</b><b data-m-payout>12,000 THB</b><b data-m-model-remark-text>${remark || 'ยังไม่มีข้อมูลบรีฟ'}</b><button data-m-confirm>ยืนยันรับงาน</button></main>`;
const open = async (html, url = 'https://mmdbkk.com/sigil/confirm/job-model?t=x') => { const dom = new JSDOM(`<html lang="th"><body>${html}</body></html>`, { url, runScripts: 'outside-only' }); dom.window.eval(buildJobModelCover()); if (dom.window.document.readyState === 'loading') await new Promise(done => dom.window.addEventListener('load', done)); return { dom, doc: dom.window.document, cover: dom.window.document.getElementById('job-model-cover')?.shadowRoot }; };

test('shows the job and confirms only through the page\'s own button', async () => {
  const { doc, cover } = await open(page('ready', 'กินข้าวอย่างเดียว')); let clicks = 0; doc.querySelector('[data-m-confirm]').onclick = () => clicks++;
  assert.equal(cover.getElementById('time').textContent, '19:00'); assert.match(cover.getElementById('scope').textContent, /คุณทดสอบ[\s\S]*PN[\s\S]*กินข้าวอย่างเดียว/); assert.equal(cover.getElementById('pay').textContent, '12,000 THB');
  assert.equal(clicks, 0); cover.querySelector('#buttons button').click(); assert.equal(clicks, 1);
});
test('a job without a brief puts asking Per first', async () => { const { cover } = await open(page('ready')); assert.match(cover.getElementById('per').className, /go/); assert.match(cover.getElementById('note').textContent, /ยังไม่ได้ใส่/); assert.equal(cover.querySelector('#buttons button').className, ''); });
test('the identity gate is shown, never skipped', async () => {
  const { doc, cover } = await open(page('gate') + '<section data-mmd-direct-first-job-gate><p>MY MODEL</p><h1>ยืนยันตัวตนเพื่อดูงาน</h1><p>ยืนยัน LINE</p><a href="#line">ยืนยันตัวตนผ่าน LINE</a></section>');
  let went = 0; doc.querySelector('section a').onclick = () => went++;
  assert.equal(cover.getElementById('pay').hidden, true); assert.equal(cover.getElementById('place').hidden, true); assert.equal(cover.querySelectorAll('#buttons button').length, 1); cover.querySelector('#buttons button').click(); assert.equal(went, 1);
});
test('the full page is always one tap away, and other pages are untouched', async () => {
  const { doc, cover } = await open(page('ready')); cover.getElementById('full').click(); assert.equal(doc.getElementById('job-model-cover'), null);
  assert.equal((await open('<main></main>')).cover, undefined); assert.equal((await open(page('ready'), 'https://mmdbkk.com/x?full=1')).cover, undefined);
});
