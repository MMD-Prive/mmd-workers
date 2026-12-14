import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEFORE_SELECTOR, AFTER_SELECTOR, insertMediaConsentIngressSelector,
  composeMemberMediaConsentIngress,
} from './member-media-consent-ingress-release.mjs';

const main = 'https://member-pages.internal';
function dispatch(selector, url, method = 'GET') {
  const statement = selector.replace('(await import("./member-reads-3522.mjs")).default', 'reader')
    .replace('runtime_index_default2', 'legacy');
  return new Function('request', 'url2', 'path', 'reader', 'legacy',
    statement + '\nreturn handler3522;')(
    new Request(url, { method }), new URL(url), new URL(url).pathname.replace(/\/+$/, ''), 'reader', 'legacy');
}

test('only the exact expanded viewer GET reaches the unchanged reader', () => {
  for (const query of ['context=identity&tiers=1', 'tiers=1&context=identity']) {
    const url = main + '/__internal/booking/discovery-viewer?' + query;
    assert.equal(dispatch(BEFORE_SELECTOR, url), 'legacy');
    assert.equal(dispatch(AFTER_SELECTOR, url), 'reader');
  }
  const denied = [
    ['', 'GET'], ['?context=identity', 'GET'], ['?tiers=1', 'GET'],
    ['?context=booking&tiers=1', 'GET'], ['?context=identity&tiers=0', 'GET'],
    ['?context=identity&tiers=1&points=1', 'GET'],
    ['?context=identity&tiers=1&context=identity', 'GET'],
    ['?context=identity&tiers=1&tiers=1', 'GET'],
    ['?context=identity&tiers=1', 'HEAD'], ['?context=identity&tiers=1', 'POST'],
  ];
  for (const [query, method] of denied) {
    const url = main + '/__internal/booking/discovery-viewer' + query;
    assert.equal(dispatch(AFTER_SELECTOR, url, method), dispatch(BEFORE_SELECTOR, url, method), query + ' ' + method);
    assert.equal(dispatch(AFTER_SELECTOR, url, method), 'legacy');
  }
  for (const path of ['/__internal/booking/discovery-viewer/', '/__internal/booking/discovery-viewer-adjacent',
    '/__internal/booking%2Fdiscovery-viewer', '/unrelated']) {
    const url = main + path + '?context=identity&tiers=1';
    assert.equal(dispatch(AFTER_SELECTOR, url), 'legacy', path);
  }
});

test('existing owner mutation, renewal and member-page dispatches are unchanged', () => {
  const cases = [
    ['https://member-pages-worker.internal/__internal/admin/my-mmd/customer-request-mutation', 'POST'],
    [main + '/v1/member/payments/care-back-renewal', 'POST'],
    [main + '/member/api/liff/profile', 'GET'],
    [main + '/api/member/app/profile', 'GET'],
    [main + '/api/member/app/dashboard', 'GET'],
    [main + '/api/member/app/membership', 'GET'],
    [main + '/member/liff', 'GET'],
    [main + '/api/member/app/dashboard', 'POST'],
  ];
  for (const [url, method] of cases) {
    assert.equal(dispatch(AFTER_SELECTOR, url, method), dispatch(BEFORE_SELECTOR, url, method));
  }
});

test('composition preserves surrounding bytes and rejects missing, duplicate or repeated insertion', () => {
  const before = '// prefix\n' + BEFORE_SELECTOR + '\n// suffix\n';
  const after = insertMediaConsentIngressSelector(before);
  assert.equal(after, '// prefix\n' + AFTER_SELECTOR + '\n// suffix\n');
  assert.equal(after.replace(AFTER_SELECTOR, BEFORE_SELECTOR), before);
  assert.throws(() => insertMediaConsentIngressSelector('unreviewed selector'));
  assert.throws(() => insertMediaConsentIngressSelector(before + before));
  assert.throws(() => insertMediaConsentIngressSelector(after));
});

test('release compositor rejects incomplete or forged inventories before creating artifacts', () => {
  assert.throws(() => composeMemberMediaConsentIngress([]), /inventory count/);
  const modules = Array.from({ length: 65 }, (_, index) => ({
    name: 'module-' + index + '.mjs', content_type: 'application/javascript+module', bytes: Buffer.from('export default {};'),
  }));
  assert.throws(() => composeMemberMediaConsentIngress(modules), /inventory drift/);
  modules[1].name = modules[0].name;
  assert.throws(() => composeMemberMediaConsentIngress(modules), /duplicate module/);
});
