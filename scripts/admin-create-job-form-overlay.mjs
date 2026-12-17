// Create Job form overlay (#3713). Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const OLD_SOURCE = 'a12e25f34134e868a44896a20a9ab0193a919035';
export const NEW_SOURCE = '59bfd350056e75bfc02784c6a8d7e88d731788ab';
export const PAGE_FILE = 'admin-worker/src/create-job-worker-page.js';
export const OLD_PAGE_SHA256 = '1ca408160c8469597abddb4708e287072679e91a7c03d652c379b4213482250e';
export const NEW_PAGE_SHA256 = '411ee6e655b4d76451a358c711aa8191394a9b55e4e94325220de9b6bdc509f3';
const OPEN = 'var PAGE7 = `';
const CLOSE = '`;\n';
export const digest = value => createHash('sha256').update(value).digest('hex');
export const readSource = ref => execFileSync('git', ['show', ref + ':' + PAGE_FILE], { encoding: 'utf8' });

// Same printing rules the deployed bundle uses for this template literal.
const bundled = text => text.replace(/[^\x00-\x7f]/gu, char => {
  const point = char.codePointAt(0);
  assert.ok(point <= 0xffff, 'unreviewed astral character');
  const hex = point.toString(16).toUpperCase();
  return point < 256 ? '\\x' + hex.padStart(2, '0') : '\\u' + hex.padStart(4, '0');
}).replaceAll('</script', '<\\/script');

function region(code, opening) {
  const start = code.indexOf(opening);
  assert.ok(start >= 0 && code.indexOf(opening, start + 1) === -1, 'expected one page template');
  const end = code.indexOf(CLOSE, start);
  assert.ok(end > start, 'page template is not terminated');
  return [start, end + 2];
}

export function pageTemplate(source) {
  const [start, end] = region(source, 'const PAGE = `');
  return bundled(source.slice(start, end).replace('const PAGE = `', OPEN));
}

export function overlay(code, read = readSource) {
  const before = pageTemplate(read(OLD_SOURCE));
  const after = pageTemplate(read(NEW_SOURCE));
  assert.equal(digest(before), OLD_PAGE_SHA256, 'reviewed old page changed');
  assert.equal(digest(after), NEW_PAGE_SHA256, 'reviewed new page changed');
  const [start, end] = region(code, OPEN);
  assert.equal(code.slice(start, end), before, 'deployed Create Job page differs from the reviewed source');
  const candidate = code.slice(0, start) + after + code.slice(end);
  assert.equal(candidate.slice(0, start) + before + candidate.slice(start + after.length), code, 'bytes outside the page changed');
  return candidate;
}
