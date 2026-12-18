// #3752 (My Partner link: jobs projection, Create Job result, Ops notice) as a scoped overlay on the
// deployed admin module. Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const OLD_PAGE_SOURCE = '078b072d30e3130944d6dffdc1e6c720d8aaab2d';
export const NEW_PAGE_SOURCE = 'fd88e356862d0686e0d56458aeafc90e59a96566';
export const OLD_PAGE_SHA256 = '077278fbea1a3a907e8c9a040bb0d6596715119a915889e13fa96653713e0c9f';
export const NEW_PAGE_SHA256 = 'ce01f038b48056d8a016d5b07b2ae3cf608461640b2ea049f5007dbe21aa33aa';

// Same printing rules the deployed bundle uses for strings and template literals.
export const bundled = text => text.replace(/[^\x00-\x7f]/gu, char => {
  const point = char.codePointAt(0);
  const hex = point.toString(16).toUpperCase();
  return point > 0xffff ? '\\u{' + hex + '}' : point < 256 ? '\\x' + hex.padStart(2, '0') : '\\u' + hex.padStart(4, '0');
});

const SNAPSHOT_FIELD = 'fldxyZ7S3tjF8chGR';
const FN_ANCHOR = '__name(paymentConfirmationUrl, "paymentConfirmationUrl");';
export const FN_LINES = [
  'function partnerJobLinkOverlay(raw, sessionId3) {',
  '  let snap = raw;',
  '  if (typeof raw === "string") {',
  '    try {',
  '      snap = JSON.parse(raw);',
  '    } catch {',
  '      return null;',
  '    }',
  '  }',
  '  if (!snap || typeof snap !== "object" || snap.source_kind !== "partner") return null;',
  '  const name3 = typeof snap.partner_name === "string" ? snap.partner_name.trim().slice(0, 80) : "";',
  '  const id3 = String(sessionId3 ?? "").trim();',
  '  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id3)) return null;',
  '  return { name: name3 || "Partner", dashboard_url: `https://www.mmdbkk.com/partner/dashboard?session_id=${encodeURIComponent(id3)}` };',
  '}',
  '__name(partnerJobLinkOverlay, "partnerJobLinkOverlay");',
];

const LINK_ANCHOR = '  const memberUrl = customerLiffConfirmationUrl(memberConfirmUrl);';
export const LINK_LINE = '  const partnerLink2 = partnerJobLinkOverlay(f.' + SNAPSHOT_FIELD + ', sessionId2);';

const OPS_ANCHOR = '      "' + bundled('ส่งผิดคนไม่ได้: ลูกค้าใช้ลิงก์ลูกค้า \u00b7 โมเดลใช้ลิงก์โมเดล') + '",';
export const OPS_LINES = [
  '      ...partnerLink2 ? [`' + bundled('\u{1F91D} <b>My Partner \u00b7 ') + '${escapeHtml5(partnerLink2.name)}</b>`, escapeHtml5(partnerLink2.dashboard_url), ""] : [],',
];

const EXTRAS_OLD = 'Object.values(JOB_FINANCE_FIELD_IDS));';
export const EXTRAS_NEW = '[...Object.values(JOB_FINANCE_FIELD_IDS), "' + SNAPSHOT_FIELD + '"]);';
const FIN_ANCHOR = '      finance: projectFinance(extrasById?.[record?.id])';
export const FIN_NEW = [FIN_ANCHOR + ',', '      partner: partnerJobLinkOverlay(extrasById?.[record?.id]?.' + SNAPSHOT_FIELD + ', sessionId2)'];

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
  let next = code.slice(0, start) + after + code.slice(start + before.length);
  assert.equal(next.split(EXTRAS_OLD).length, 2, 'expected one jobs extras field list');
  next = next.replace(EXTRAS_OLD, () => EXTRAS_NEW);
  const lines = next.split('\n');
  const fin = once(lines, FIN_ANCHOR, 'jobs projection finance line');
  lines.splice(fin, 1, ...FIN_NEW);
  const link = once(lines, LINK_ANCHOR, 'dispatch member url');
  lines.splice(link, 0, LINK_LINE);
  const ops = once(lines, OPS_ANCHOR, 'ops notice footer');
  lines.splice(ops, 0, ...OPS_LINES);
  const fn = once(lines, FN_ANCHOR, 'paymentConfirmationUrl name');
  lines.splice(fn + 1, 0, ...FN_LINES);
  return lines.join('\n');
}

// The form render check asks for its own source revision; answer with this release's page.
export const readSourceFor = () => readSource(NEW_PAGE_SOURCE);
