import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';
import { adminOverlay, FN_LINES, OPS_LINES, OLD_PAGE_SOURCE, NEW_PAGE_SOURCE, bundled, digest, OLD_PAGE_SHA256, NEW_PAGE_SHA256 } from './admin-links-backup-overlay.mjs';
import { TARGET } from './admin-links-backup-release.mjs';

const OPS = '      "' + bundled('ส่งผิดคนไม่ได้: ลูกค้าใช้ลิงก์ลูกค้า \u00b7 โมเดลใช้ลิงก์โมเดล') + '",';
const FN = '__name(paymentMiniAppUrl, "paymentMiniAppUrl");';
const live = () => ['const head = 1;', FN, pageTemplate(readSource(OLD_PAGE_SOURCE)).trimEnd(), '  items = [', OPS, '  ];', 'tail();'].join('\n');
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8' }).trim(); } catch { return ''; } };

test('reviewed pages match their pinned digests', () => {
  assert.equal(digest(pageTemplate(readSource(OLD_PAGE_SOURCE))), OLD_PAGE_SHA256);
  assert.equal(digest(pageTemplate(readSource(NEW_PAGE_SOURCE))), NEW_PAGE_SHA256);
});

test('overlay changes only the page, the helper and the ops notice', () => {
  const before = live(), after = adminOverlay(before);
  assert.notEqual(after, before);
  assert.ok(after.includes(OPS_LINES[0]) && after.includes(FN_LINES[0]));
  assert.ok(after.indexOf(OPS_LINES[0]) < after.indexOf(OPS));
  const oldPage = pageTemplate(readSource(OLD_PAGE_SOURCE)).trimEnd(), newPage = pageTemplate(readSource(NEW_PAGE_SOURCE)).trimEnd();
  const undone = after.replace('\n' + FN_LINES.join('\n'), '').replace(OPS_LINES.join('\n') + '\n', '').replace(newPage, oldPage);
  assert.ok(undone === before, 'bytes outside the reviewed blocks changed');
});

test('overlay refuses a module that no longer matches', () => {
  assert.throws(() => adminOverlay(live().replace(FN, '')), /paymentMiniAppUrl name/);
  assert.throws(() => adminOverlay(live().replace(OPS, '')), /ops notice footer/);
  assert.throws(() => adminOverlay('nothing'), /deployed Create Job page differs/);
  assert.throws(() => adminOverlay(live() + '\n' + FN), /expected one deployed line/);
});

test('inserted helper behaves like the reviewed source helper', async () => {
  const __name = f => f;
  const impl = new Function('__name', FN_LINES.join('\n') + '\nreturn paymentConfirmationUrl;')(__name);
  const source = await import('../admin-worker/src/create-job-worker-page.js');
  const t = 'abc.def_-';
  for (const input of [`https://mmdbkk.com/sigil/pay?t=${t}`, `https://www.mmdbkk.com/sigil/pay?t=${t}`, `https://sigil.mmdbkk.com/sigil/pay?t=${t}`,
    `http://mmdbkk.com/sigil/pay?t=${t}`, `https://evil.com/sigil/pay?t=${t}`, `https://mmdbkk.com/sigil/pay?t=${t}&x=1`,
    `https://mmdbkk.com/sigil/pay?t=bad`, `https://mmdbkk.com/other?t=${t}`, `https://mmdbkk.com/sigil/pay?t=${t}#h`, '', null, 'not a url']) {
    assert.equal(impl(input), source.paymentConfirmationUrl(input), String(input));
  }
  assert.equal(impl(`https://mmdbkk.com/sigil/pay?t=${t}`), `https://www.mmdbkk.com/sigil/confirm/payment-confirmation?t=${t}`);
});

test('release target pins the reviewed active version and module', () => {
  assert.equal(TARGET.worker, 'admin-worker');
  assert.match(TARGET.version, /^[0-9a-f-]{36}$/);
  assert.match(TARGET.live, /^[0-9a-f]{64}$/);
  assert.ok(git('cat-file', '-t', OLD_PAGE_SOURCE) === 'commit' && git('cat-file', '-t', NEW_PAGE_SOURCE) === 'commit');
});
