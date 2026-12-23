// The live member page still adds the early November bonus (+6 months) to renewals, while
// approval grants the bonus reconfirmed on 2026-11-04 16:00 (Standard +180 days, Premium +1 year).
// This edits only that rule and the two places that depend on it, inside the active module.
import assert from 'node:assert/strict';
import { sha256 } from './care-back-november-policy-release.mjs';

const RECONFIRMED = '2026-11-04T16:00:00+07:00';
// Reviewed 2026-12-23: bytes of the active module, and of the module this overlay makes from them.
export const LIVE_SHA256 = '39924f9a63daa94cb2da8b4c6d355ab214cec7d22b799baddf2ac2964c7394c7';
export const CANDIDATE_SHA256 = '41bd5fca83e12151606a28179abdd99bc196bb38f7ec7cdb3497b5ec3ee9b817';

const RETURNING_GATE = '    if (actionCode !== "renewal" && !(actionCode === "signup" && !timing2.active)) return null;\n';
export const EDITS = Object.freeze([
  { id: 'renewal bonus rule', before: RETURNING_GATE, after: `    if (actionCode === "renewal" && paidMs >= Date.parse("${RECONFIRMED}")) {
      const reconfirmed = PRIVATE_CARE_BACK[packageCode];
      return reconfirmed ? {
        ...reconfirmed,
        code: "reconfirmed_" + reconfirmed.code,
        starts_at: "${RECONFIRMED}",
        ends_before: PROMO_PUBLIC_ENDS_BEFORE,
        honored_before: PROMO_HONORED_BEFORE
      } : null;
    }
` + RETURNING_GATE },
  // Chat: past the 90-day price window a person still answers, whatever the bonus is.
  { id: 'chat review past 90 days', before: '  if (promotionMonths === 6 && !(',
    after: `  if ((promotionMonths === 6 || now.getTime() >= Date.parse("${RECONFIRMED}")) && !(` },
  // Card: never print an announcement date that has already passed.
  { id: 'announcement end date', before: '    promotion_ends_before: offer.promotion?.ends_before || null,\n',
    after: '    promotion_ends_before: Date.parse(offer.promotion?.ends_before) > Date.now() ? offer.promotion.ends_before : null,\n' },
]);

export function overlay(code) {
  for (const { id, before, after } of EDITS) {
    assert.ok(!code.includes(after), 'already present: ' + id);
    assert.equal(code.split(before).length - 1, 1, 'anchor drift: ' + id);
  }
  return EDITS.reduce((out, { before, after }) => out.replace(before, () => after), code);
}

// Refuses any module other than the reviewed one, and any result other than the reviewed one.
export function buildCandidate(bytes) {
  assert.equal(sha256(bytes), LIVE_SHA256, 'active module changed since review');
  const candidate = Buffer.from(overlay(bytes.toString('utf8')));
  assert.equal(sha256(candidate), CANDIDATE_SHA256, 'candidate differs from the reviewed one');
  return candidate;
}
