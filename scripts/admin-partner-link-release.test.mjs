import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';
import { adminOverlay, FN_LINES, OPS_LINES, LINK_LINE, FIN_NEW, EXTRAS_NEW, OLD_PAGE_SOURCE, NEW_PAGE_SOURCE, bundled, digest, OLD_PAGE_SHA256, NEW_PAGE_SHA256 } from './admin-partner-link-overlay.mjs';
import { TARGET } from './admin-partner-link-release.mjs';
import { partnerJobLink } from '../admin-worker/src/partner-job-link.js';

const OPS = '      "' + bundled('ส่งผิดคนไม่ได้: ลูกค้าใช้ลิงก์ลูกค้า \u00b7 โมเดลใช้ลิงก์โมเดล') + '",';
const FN = '__name(paymentConfirmationUrl, "paymentConfirmationUrl");';
const LINK = '  const memberUrl = customerLiffConfirmationUrl(memberConfirmUrl);';
const FIN = '      finance: projectFinance(extrasById?.[record?.id])';
const EX = 'Object.values(JOB_FINANCE_FIELD_IDS));';
const live = () => ['const head = 1;', FN, EX, FIN, '    };', LINK, pageTemplate(readSource(OLD_PAGE_SOURCE)).trimEnd(), '  items = [', OPS, '  ];', 'tail();'].join('\n');
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8' }).trim(); } catch { return ''; } };

test('reviewed pages match their pinned digests', () => {
  assert.equal(digest(pageTemplate(readSource(OLD_PAGE_SOURCE))), OLD_PAGE_SHA256);
  assert.equal(digest(pageTemplate(readSource(NEW_PAGE_SOURCE))), NEW_PAGE_SHA256);
});

test('overlay changes only the page and the five reviewed insertions', () => {
  const before = live(), after = adminOverlay(before);
  assert.notEqual(after, before);
  const oldPage = pageTemplate(readSource(OLD_PAGE_SOURCE)).trimEnd(), newPage = pageTemplate(readSource(NEW_PAGE_SOURCE)).trimEnd();
  const undone = after
    .replace('\n' + FN_LINES.join('\n'), '')
    .replace(OPS_LINES.join('\n') + '\n', '')
    .replace(LINK_LINE + '\n', '')
    .replace(FIN_NEW.join('\n'), FIN)
    .replace(EXTRAS_NEW, EX.replace(');', ');'))
    .replace(newPage, oldPage);
  assert.ok(undone === before, 'bytes outside the reviewed blocks changed');
});

test('overlay refuses a module that no longer matches', () => {
  assert.throws(() => adminOverlay(live().replace(FN, '')), /paymentConfirmationUrl name/);
  assert.throws(() => adminOverlay(live().replace(OPS, '')), /ops notice footer/);
  assert.throws(() => adminOverlay(live().replace(LINK, '')), /dispatch member url/);
  assert.throws(() => adminOverlay(live().replace(FIN, '')), /jobs projection finance line/);
  assert.throws(() => adminOverlay(live().replace(EX, '')), /jobs extras field list/);
  assert.throws(() => adminOverlay('nothing'), /deployed Create Job page differs/);
});

test('inserted helper behaves like the reviewed source helper', () => {
  const impl = new Function('__name', FN_LINES.join('\n') + '\nreturn partnerJobLinkOverlay;')(f => f);
  const snap = o => JSON.stringify({ source_kind: 'partner', partner_name: 'Kendo', ...o });
  for (const [raw, id] of [[snap({}), 'sess_1'], [snap({ source_kind: 'direct' }), 'sess_1'], ['not json', 'sess_1'], [null, 'sess_1'],
    [snap({}), 'a/b?x'], [snap({ partner_name: '' }), 'sess_2'], [{ source_kind: 'partner', partner_name: 'K' }, 'sess_3']]) {
    assert.deepEqual(impl(raw, id), partnerJobLink(raw, id), String(raw));
  }
});

test('release target pins the reviewed active version', () => {
  assert.equal(TARGET.worker, 'admin-worker');
  assert.match(TARGET.version, /^[0-9a-f-]{36}$/);
  assert.match(TARGET.deployment, /^[0-9a-f-]{36}$/);
  assert.ok(git('cat-file', '-t', OLD_PAGE_SOURCE) === 'commit' && git('cat-file', '-t', NEW_PAGE_SOURCE) === 'commit');
});
