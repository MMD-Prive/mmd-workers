// Offline compositor only. No credentials, network, deployment, or source rebuild.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const MEMBER_MEDIA_INGRESS = Object.freeze({
  main: 'model-console-live-entrypoint.js',
  reader: 'member-reads-3522.mjs',
  moduleCount: 65,
  mainSha256: '5073933513e6ca671b8a64d9e2b94c59d9f5fd65c6e2f6bce32e5a3db158ea66',
  readerSha256: 'f1c654401f3378eff1a6fdb15d9fb47e80cf61497504ef179bc12130840f6000',
  inventorySha256: 'f51927d20e0aaff77bdb139ff71e68432d48597eb4133355726b4dc5b17994ed',
});
export const BEFORE_SELECTOR = "      const handler3522 = request.method === 'POST' && url2.hostname === 'member-pages-worker.internal' && url2.pathname === '/__internal/admin/my-mmd/customer-request-mutation' || path === '/v1/member/payments/care-back-renewal' || request.method === 'GET' && ['/member/api/liff/profile','/api/member/app/profile','/api/member/app/dashboard','/api/member/app/membership'].includes(path) ? (await import(\"./member-reads-3522.mjs\")).default : runtime_index_default2;";
const consentSelector = "(request.method === 'GET' && url2.pathname === '/__internal/booking/discovery-viewer' && url2.searchParams.size === 2 && url2.searchParams.get('context') === 'identity' && url2.searchParams.get('tiers') === '1')";
export const AFTER_SELECTOR = BEFORE_SELECTOR.replace('const handler3522 = ', 'const handler3522 = ' + consentSelector + ' || ');
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sorted = rows => rows.slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
export function inventory(parts) {
  return sorted(parts.map(part => ({ name: part.name, content_type: part.content_type,
    bytes: part.bytes.length, sha256: sha256(part.bytes) })));
}

// Pure selector transform for focused routing tests. Release callers must use
// composeMemberMediaConsentIngress, which validates the complete immutable input.
export function insertMediaConsentIngressSelector(source) {
  assert.equal(typeof source, 'string');
  const start = source.indexOf(BEFORE_SELECTOR);
  assert.ok(start >= 0 && source.indexOf(BEFORE_SELECTOR, start + BEFORE_SELECTOR.length) < 0,
    'expected exactly one baseline selector');
  return source.slice(0, start) + AFTER_SELECTOR + source.slice(start + BEFORE_SELECTOR.length);
}

export function composeMemberMediaConsentIngress(parts) {
  assert.ok(Array.isArray(parts));
  assert.equal(parts.length, MEMBER_MEDIA_INGRESS.moduleCount, 'module inventory count drift');
  assert.equal(new Set(parts.map(part => part.name)).size, parts.length, 'duplicate module');
  for (const part of parts) {
    assert.equal(typeof part.name, 'string');
    assert.ok(Buffer.isBuffer(part.bytes), 'verified module bytes required');
    assert.equal(typeof part.content_type, 'string');
  }
  const beforeInventory = inventory(parts);
  assert.equal(sha256(JSON.stringify(beforeInventory)), MEMBER_MEDIA_INGRESS.inventorySha256, 'module inventory drift');
  const main = parts.find(part => part.name === MEMBER_MEDIA_INGRESS.main);
  const reader = parts.find(part => part.name === MEMBER_MEDIA_INGRESS.reader);
  assert.equal(main?.content_type, 'application/javascript+module');
  assert.equal(reader?.content_type, 'application/javascript+module');
  assert.equal(sha256(main.bytes), MEMBER_MEDIA_INGRESS.mainSha256, 'entrypoint drift');
  assert.equal(sha256(reader.bytes), MEMBER_MEDIA_INGRESS.readerSha256, 'reader drift');
  const source = main.bytes.toString('utf8');
  assert.ok(Buffer.from(source).equals(main.bytes), 'invalid UTF-8 entrypoint');
  const candidate = insertMediaConsentIngressSelector(source);
  const start = source.indexOf(BEFORE_SELECTOR);
  const restored = candidate.slice(0, start) + BEFORE_SELECTOR + candidate.slice(start + AFTER_SELECTOR.length);
  assert.equal(restored, source, 'inverse mismatch');
  const bytes = Buffer.from(candidate);
  const modules = parts.map(part => part === main ? { ...part, bytes } : part);
  assert.equal(modules.filter((part, index) => !part.bytes.equals(parts[index].bytes)).length, 1);
  const patch = {
    module: main.name, operation: 'replace_exactly_once',
    baseline_sha256: sha256(main.bytes), candidate_sha256: sha256(bytes),
    before: BEFORE_SELECTOR, after: AFTER_SELECTOR,
    before_sha256: sha256(BEFORE_SELECTOR), after_sha256: sha256(AFTER_SELECTOR),
    baseline_char_range: [start, start + BEFORE_SELECTOR.length],
    candidate_char_range: [start, start + AFTER_SELECTOR.length],
  };
  const proof = {
    changed_modules: [main.name], unchanged_modules: parts.length - 1,
    baseline_inventory_sha256: MEMBER_MEDIA_INGRESS.inventorySha256,
    candidate_inventory_sha256: sha256(JSON.stringify(inventory(modules))),
    baseline_main_sha256: sha256(main.bytes), candidate_main_sha256: sha256(bytes),
    baseline_main_bytes: main.bytes.length, candidate_main_bytes: bytes.length,
    reader_unchanged_sha256: sha256(reader.bytes), inverse_sha256: sha256(restored),
    prefix_sha256: sha256(source.slice(0, start)),
    suffix_sha256: sha256(source.slice(start + BEFORE_SELECTOR.length)),
    only_exact_expanded_viewer_get_added: true,
    identity_only_and_other_queries_preserved: true,
    bindings_changes: [], configuration_changes: [], routes_changes: [], migrations: [],
  };
  return { modules, patch, proof };
}
