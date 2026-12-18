// Partner Telegram notice for Bridge jobs (#3723). Pure: importing it never contacts production.
// Replaces five reviewed lines of the deployed Payments module; every other byte stays identical.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const digest = value => createHash('sha256').update(value).digest('hex');

// Same printing rules the deployed bundle uses for string literals.
export const bundled = text => text.replace(/[^\x00-\x7f]/gu, char => {
  const point = char.codePointAt(0);
  assert.ok(point <= 0xffff, 'unreviewed astral character');
  const hex = point.toString(16).toUpperCase();
  return point < 256 ? '\\x' + hex.padStart(2, '0') : '\\u' + hex.padStart(4, '0');
});

const CLOSING_OLD = '\u0e01\u0e23\u0e38\u0e13\u0e32\u0e22\u0e37\u0e19\u0e22\u0e31\u0e19\u0e07\u0e32\u0e19\u0e08\u0e32\u0e01\u0e1b\u0e38\u0e48\u0e21\u0e14\u0e49\u0e32\u0e19\u0e25\u0e48\u0e32\u0e07\u0e04\u0e23\u0e31\u0e1a';
const CLOSING_BRIDGE = '\u0e01\u0e23\u0e38\u0e13\u0e32\u0e01\u0e14\u0e22\u0e37\u0e19\u0e22\u0e31\u0e19\u0e40\u0e21\u0e37\u0e48\u0e2d\u0e42\u0e21\u0e40\u0e14\u0e25\u0e23\u0e31\u0e1a\u0e17\u0e23\u0e32\u0e1a\u0e27\u0e31\u0e19 \u0e40\u0e27\u0e25\u0e32 \u0e41\u0e25\u0e30\u0e40\u0e23\u0e17\u0e02\u0e49\u0e32\u0e07\u0e15\u0e49\u0e19\u0e41\u0e25\u0e49\u0e27\u0e04\u0e23\u0e31\u0e1a';

const HELPER = `function partnerBridgeModelRate(note) {
  const marker = "[MMD SERVICE PRICING v1]";
  const raw = String(note || "");
  const at = raw.indexOf(marker);
  const start = at < 0 ? -1 : raw.indexOf("{", at + marker.length);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < raw.length; i++) {
    if (raw[i] === "{") depth++;
    else if (raw[i] === "}" && --depth === 0) {
      try {
        const parsed = JSON.parse(raw.slice(start, i + 1));
        const rate = Number(parsed.model_total_payout_thb ?? parsed.model_base_payout_thb);
        return Number.isFinite(rate) && rate > 0 ? rate : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}`;

export const LINES = [
  ['  if (!["co_partner", "profit_share"].includes(agreementSystem)) {',
   '  if (!["bridge", "co_partner", "profit_share"].includes(agreementSystem)) {'],
  ['  partnerNotificationStatus: "fldv1X9HIfgUjwpJw",',
   '  pricingNote: "fldEcDkF7CH9VixWM",\n  partnerNotificationStatus: "fldv1X9HIfgUjwpJw",'],
  ['async function notifyPartnerJobAfterOfficialVerify(env, input = {}) {',
   HELPER + '\nasync function notifyPartnerJobAfterOfficialVerify(env, input = {}) {'],
  ['  const partnerName = text8(field3(pf, PARTNER.partnerName), 120) || "Partner";',
   '  const partnerName = text8(field3(pf, PARTNER.partnerName), 120) || "Partner";\n  const modelRate = agreementSystem === "bridge" ? partnerBridgeModelRate(field3(sf, SESSION.pricingNote)) : null;'],
  ['    `${escapeHtml2(partnerName)} ' + bundled(CLOSING_OLD) + '`',
   '    agreementSystem === "bridge" && modelRate ? `<b>Model rate:</b> ${escapeHtml2(modelRate.toLocaleString("en-US"))} THB` : "",\n' +
   '    agreementSystem === "bridge" ? `${escapeHtml2(partnerName)} ' + bundled(CLOSING_BRIDGE) + '` : `${escapeHtml2(partnerName)} ' + bundled(CLOSING_OLD) + '`'],
];

// Each reviewed line must exist exactly once; every other line stays byte-identical.
export function replaceLines(code, pairs = LINES) {
  const lines = code.split('\n');
  for (const [before, after] of pairs) {
    const found = lines.flatMap((line, i) => line === before ? [i] : []);
    assert.equal(found.length, 1, 'expected one deployed line: ' + before.trim().slice(0, 70));
    lines[found[0]] = after;
  }
  return lines.join('\n');
}

export const overlay = code => replaceLines(code);
