// Red Card 365 days (#3718, #3719, #3729) as a code-only overlay on the deployed Payments module.
// Pure: importing it never contacts production. Everything outside the reviewed lines stays byte-identical.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const digest = value => createHash('sha256').update(value).digest('hex');

// Same instant as RED_CARD_365_FROM in payments-worker/reviewed-membership-write-through.js on main.
export const RED_CARD_365_FROM = '2026-12-17T00:00:00+07:00';

// Each entry replaces consecutive deployed lines. The block must exist exactly once.
export const BLOCKS = [
  { name: 'TERM_DAYS',
    before: ['var TERM_DAYS = Object.freeze({ standard: 365, premium: 730, mmd_member: 365, elite: 730, red_card: 730 });'],
    after:  ['var TERM_DAYS = Object.freeze({ standard: 365, premium: 730, mmd_member: 365, elite: 730, red_card: 365 });'] },
  { name: 'public catalog Red Card duration',
    before: ['    amount_thb: 11499,', '    duration_days: 730,'],
    after:  ['    amount_thb: 11499,', '    duration_days: 365,'] },
  { name: 'cut-over constant',
    before: ['var PACKAGE_POLICY = Object.freeze({'],
    after:  ['var RED_CARD_365_FROM = "' + RED_CARD_365_FROM + '";', 'var PACKAGE_POLICY = Object.freeze({'] },
  { name: 'package policy Red Card',
    before: ['  red_card: Object.freeze({ capability: "red_card", entitlement_level: "red_card", label: "Red Card", years: 2, private_catalog: false }),'],
    after:  ['  red_card: Object.freeze({ capability: "red_card", entitlement_level: "red_card", label: "Red Card", years: 1, days: 365, private_catalog: false }),'] },
  { name: 'settlement term',
    before: [
      '  const baseYears = policy.private_catalog && action === "renewal" ? privateRenewalBaseYears(packageCode) : policy.years;',
      '  if (!baseYears) return review("membership_package_term_review_required", { package_code: packageCode });',
      '  const baseExpireAt = (policy.private_catalog ? addBangkokCalendarYears(new Date(startAt), baseYears) : addCalendarYears(startAt, baseYears))?.toISOString() || "";',
    ],
    after: [
      '  const soldAsTwoYears = packageCode === "red_card" && !(Date.parse(paidAt || verifiedAt) >= Date.parse(RED_CARD_365_FROM));',
      '  const termDays = soldAsTwoYears ? 0 : policy.days || 0;',
      '  const baseYears = policy.private_catalog && action === "renewal" ? privateRenewalBaseYears(packageCode) : soldAsTwoYears ? 2 : policy.years;',
      '  if (!baseYears) return review("membership_package_term_review_required", { package_code: packageCode });',
      '  const baseExpireAt = (termDays ? new Date(Date.parse(startAt) + termDays * 864e5) : policy.private_catalog ? addBangkokCalendarYears(new Date(startAt), baseYears) : addCalendarYears(startAt, baseYears))?.toISOString() || "";',
    ] },
];

export function replaceBlocks(code, blocks = BLOCKS) {
  let lines = code.split('\n');
  for (const { name, before, after } of blocks) {
    const found = [];
    for (let i = 0; i + before.length <= lines.length; i++) {
      if (before.every((line, k) => lines[i + k] === line)) found.push(i);
    }
    assert.equal(found.length, 1, 'expected one deployed block: ' + name);
    lines = [...lines.slice(0, found[0]), ...after, ...lines.slice(found[0] + before.length)];
  }
  return lines.join('\n');
}

export const overlay = code => replaceBlocks(code);
