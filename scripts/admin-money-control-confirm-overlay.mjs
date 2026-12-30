// Scoped overlay for PR #3948 (owner confirm step + read-back receipt on Money Control).
// It replaces only the Money Control PAGE template inside the active admin-worker bundle.
// Importing or testing this module never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// main after #3948 merged; the page template is read from this exact commit.
export const SOURCE_SHA = 'ec39b00762e9dbc82f9599f27b47133c9d57a7ea';
// Active Production bundle: admin-worker version 1856 (12f333ea-5c2a-4b56-9320-813d59103243).
export const ACTIVE_BUNDLE_SHA256 = '9f35c2444fd89ab43f23540b6159189b67bc096d160844891323d927e99a87fa';
export const ACTIVE_PAGE_SHA256 = '65661e9b5888c8c866c81155cf6cc2e9e33145b15b2e8286336881728a1dac12';
export const CANDIDATE_PAGE_SHA256 = 'cf2f959d65cf1f81303cbc244d5b699eaf3e90365f15bd6494bff950684c8a34';
export const CANDIDATE_BUNDLE_SHA256 = '348fb0b07182dcc2496c7518aab7a1096619afe7bbddeb9dbb25785896660339';

const MARKER = '// src/money-control-worker-home.js\nvar PAGE6 = `';
// Production v1856 orders two CSS lines differently from git and renames one import.
// The candidate keeps that exact Production shape; only #3948's changes are added.
const MOVED_CSS = [
  '    .q-status{margin:0;padding:8px 14px}.q-head #refresh{flex-shrink:0}\n',
  '    @media(max-width:700px){.q-head{flex-direction:row;align-items:center;padding:10px;gap:6px}.q-head h2{font-size:16px}.q-head p{font-size:12px}.q-head #refresh{padding:8px;font-size:14px}.q-head div{flex:1 1 130px}#triage{padding:10px}.brand{display:none}h1{margin-top:4px}.q-row .q-amount{text-align:left}}\n',
].join('');

export const digest = input => createHash('sha256').update(input).digest('hex');

// Returns [start, end) of the template literal body that begins at `from`.
export function templateBody(text, from) {
  let j = from, depth = 0;
  for (;;) {
    assert.ok(j < text.length, 'unterminated template literal');
    const c = text[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '$' && text[j + 1] === '{') { depth++; j += 2; continue; }
    if (c === '}' && depth) { depth--; j++; continue; }
    if (c === '`' && depth === 0) return [from, j];
    j++;
  }
}

function onlyOnce(text, needle, label) {
  const i = text.indexOf(needle);
  assert.ok(i >= 0 && text.indexOf(needle, i + needle.length) === -1, 'expected exactly one ' + label);
  return i;
}

export function candidatePage(read = ref => execFileSync('git', ['show', ref + ':admin-worker/src/money-control-worker-home.js'], {encoding: 'utf8'})) {
  const source = read(SOURCE_SHA);
  const open = 'const PAGE = `';
  const start = onlyOnce(source, open, 'PAGE template in source') + open.length;
  let page = source.slice(...templateBody(source, start));
  // Production keeps these two CSS lines just before the adminNight layer block.
  const at = onlyOnce(page, MOVED_CSS, 'moved CSS block');
  page = page.slice(0, at) + page.slice(at + MOVED_CSS.length);
  const layer = '  @layer adminNight{html main #proof-detail';
  const anchor = onlyOnce(page, layer, 'adminNight layer anchor');
  page = page.slice(0, anchor) + MOVED_CSS + page.slice(anchor);
  onlyOnce(page, '${JSON.stringify(slipLabels)}', 'slip label interpolation');
  page = page.replace('${JSON.stringify(slipLabels)}', '${JSON.stringify(mmd3782_slipLabels)}');
  assert.equal(digest(page), CANDIDATE_PAGE_SHA256, 'candidate page digest changed');
  return page;
}

export function overlay(code, read) {
  assert.equal(digest(code), ACTIVE_BUNDLE_SHA256, 'active code digest changed');
  const start = onlyOnce(code, MARKER, 'Money Control PAGE in active bundle') + MARKER.length;
  const [from, to] = templateBody(code, start);
  assert.equal(digest(code.slice(from, to)), ACTIVE_PAGE_SHA256, 'active Money Control page differs from reviewed v1856');
  const next = code.slice(0, from) + candidatePage(read) + code.slice(to);
  assert.equal(digest(next), CANDIDATE_BUNDLE_SHA256, 'candidate bundle digest changed');
  return next;
}
