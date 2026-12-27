// #3734 (Create Job web fallback link) and #3737 (backup links in the post-Official-Verify ops notice)
// as a scoped overlay on the deployed admin module. Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const OLD_PAGE_SOURCE = 'd2c292fe7911d03cbf56ac52331f601b8419414c';
export const NEW_PAGE_SOURCE = '078b072d30e3130944d6dffdc1e6c720d8aaab2d';
export const OLD_PAGE_SHA256 = '94c4e04a44a22a5bdcce2529ae2a4860061398cca1db7149ac71cce669088144';
export const NEW_PAGE_SHA256 = '077278fbea1a3a907e8c9a040bb0d6596715119a915889e13fa96653713e0c9f';

// Same printing rules the deployed bundle uses for strings and template literals.
export const bundled = text => text.replace(/[^\x00-\x7f]/gu, char => {
  const point = char.codePointAt(0);
  const hex = point.toString(16).toUpperCase();
  return point > 0xffff ? '\\u{' + hex + '}' : point < 256 ? '\\x' + hex.padStart(2, '0') : '\\u' + hex.padStart(4, '0');
});

const FN_ANCHOR = '__name(paymentMiniAppUrl, "paymentMiniAppUrl");';
export const FN_LINES = [
  'function paymentConfirmationUrl(value3) {',
  '  const paymentHosts = ["mmdbkk.com", "www.mmdbkk.com", "sigil.mmdbkk.com"];',
  '  if (!value3) return null;',
  '  try {',
  '    const url = new URL(value3);',
  '    if (url.protocol !== "https:" || paymentHosts.indexOf(url.hostname) < 0 || url.username || url.password || url.hash || url.pathname !== "/sigil/pay") return null;',
  '    if ([...url.searchParams.keys()].some((key) => key !== "t") || [...url.searchParams].length !== 1) return null;',
  '    const token34 = url.searchParams.get("t") || "";',
  '    if (!/^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(token34)) return null;',
  '    const out = new URL("https://www.mmdbkk.com/sigil/confirm/payment-confirmation");',
  '    out.searchParams.set("t", token34);',
  '    return out.toString();',
  '  } catch {',
  '    return null;',
  '  }',
  '}',
  '__name(paymentConfirmationUrl, "paymentConfirmationUrl");',
];

const OPS_ANCHOR = '      "' + bundled('ส่งผิดคนไม่ได้: ลูกค้าใช้ลิงก์ลูกค้า \u00b7 โมเดลใช้ลิงก์โมเดล') + '",';
export const OPS_LINES = [
  '      "' + bundled('\u{1F310} <b>ลิงก์สำรอง (เว็บ) \u00b7 ใช้เมื่อเปิดผ่าน LINE ไม่ได้</b>') + '",',
  '      `' + bundled('ลูกค้า: ') + '${escapeHtml5(memberConfirmUrl)}`,',
  '      modelConfirmUrl ? `' + bundled('โมเดล: ') + '${escapeHtml5(modelConfirmUrl)}` : "",',
  '      "",',
];

function once(lines, anchor, label) {
  const found = lines.flatMap((line, i) => line === anchor ? [i] : []);
  assert.equal(found.length, 1, 'expected one deployed line: ' + label);
  return found[0];
}

export function adminOverlay(code, read = readSource) {
  const before = pageTemplate(read(OLD_PAGE_SOURCE));
  const after = pageTemplate(read(NEW_PAGE_SOURCE));
  assert.equal(digest(before), OLD_PAGE_SHA256, 'reviewed old page changed');
  assert.equal(digest(after), NEW_PAGE_SHA256, 'reviewed new page changed');
  const start = code.indexOf(before);
  assert.ok(start >= 0 && code.indexOf(before, start + 1) === -1, 'deployed Create Job page differs from the reviewed source');
  const lines = (code.slice(0, start) + after + code.slice(start + before.length)).split('\n');
  const fn = once(lines, FN_ANCHOR, 'paymentMiniAppUrl name');
  lines.splice(fn + 1, 0, ...FN_LINES);
  const ops = once(lines, OPS_ANCHOR, 'ops notice footer');
  lines.splice(ops, 0, ...OPS_LINES);
  return lines.join('\n');
}

// The form render check asks for its own source revision; answer with this release's page.
export const readSourceFor = () => readSource(NEW_PAGE_SOURCE);
