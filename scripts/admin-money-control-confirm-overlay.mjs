// Scoped overlay for PR #3948 (owner confirm step + read-back receipt on Money Control).
// It replaces only the Money Control PAGE template inside the active admin-worker bundle.
// Importing or testing this module never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// #3955 includes #3948 and the live slip picker. Require its ancestry plus
// the exact reviewed file bytes so the page can also be released after a squash.
export const SOURCE_SHA = 'f8dba91fa3d47d01d904d4cda20f1b5168b7946c';
export const SOURCE_PATH = 'admin-worker/src/money-control-worker-home.js';
export const BASE_SOURCE_SHA256 = '769c4f019e303a44b87446082b982bf7c0d95d05da79fb6a208c0c962b42d10b';
export const PAGE_SOURCE_SHA256 = '41ac3dec78ee96faed8289090de16b7ce7a127234e6311d7f744dd186e0f7a95';
export const EXPECTED_VERSION = 'ea088238-029b-44da-89fa-0cab23a9878d';
export const EXPECTED_DEPLOYMENT = 'd4645238-68c8-4b61-824d-333ebe741213';
export const ACTIVE_BUNDLE_SHA256 = '7fd7c3e4bb2f0fa9d4c90970b3c132151b6b55f0a06063ff0141bb09e852303f';
export const ACTIVE_PAGE_SHA256 = '5a7bd190eca4ddd9fecbe620c44ce325a6b392367c362861e2d4946da1ee3dd0';
export const CANDIDATE_PAGE_SHA256 = 'eaff308bd1cb0fbab6109b2581df7ddee35ea9b5ebc9d36c42aed596ac40e032';
export const CANDIDATE_BUNDLE_SHA256 = 'a28ee7690d28ce49e7338effdcf42e0894fb185b367ebb4167ee0a0086aa660e';

// Current QA contract (#3969 + #3979 + #4027 + #4034 + direct LINE member review). Never authorize these bytes for the frozen v1859 overlay.
const CURRENT_SOURCE_SHA256 = 'ecb656a236ff36af902b5bb48a84619a9a9ddbb2c0bd599d4f2b331e53a3881b';
export const CURRENT_PAGE_SHA256 = 'f7ee91d0fb317e8dfdd3567621cb104de705af0fa9f3e55b9e0b60259c407cd6';

const MARKER = '// src/money-control-worker-home.js\nvar PAGE6 = `';
// Production v1859 orders two CSS lines differently from git and renames one import.
// The candidate keeps that exact Production shape; only the confirmation and receipt changes are added.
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

const readSource = () => readFileSync(new URL('../' + SOURCE_PATH, import.meta.url), 'utf8');

export function currentPage(read = readSource) {
  return checkedPage(read(), CURRENT_SOURCE_SHA256, CURRENT_PAGE_SHA256);
}

export function candidatePage(read = readSource) {
  return checkedPage(read(), PAGE_SOURCE_SHA256, CANDIDATE_PAGE_SHA256);
}

function checkedPage(source, sourcePin, pagePin) {
  assert.equal(digest(source), sourcePin, 'unreviewed Money Control source');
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
  assert.equal(digest(page), pagePin, 'candidate page digest changed');
  return page;
}

export function overlay(code, read) {
  assert.equal(digest(code), ACTIVE_BUNDLE_SHA256, 'active code digest changed');
  const start = onlyOnce(code, MARKER, 'Money Control PAGE in active bundle') + MARKER.length;
  const [from, to] = templateBody(code, start);
  assert.equal(digest(code.slice(from, to)), ACTIVE_PAGE_SHA256, 'active Money Control page differs from reviewed v1859');
  const next = code.slice(0, from) + candidatePage(read) + code.slice(to);
  assert.equal(digest(next), CANDIDATE_BUNDLE_SHA256, 'candidate bundle digest changed');
  return next;
}
