// Code-only overlay for member-pages-worker Production 06d56875 (owner decision 2027-01-01).
//
// 1. Points-based model visibility (#4020) joins the member app API.
// 2. The six-month VIP window (readVipTerm) no longer sets membership expiry. VIP keeps a
//    `vipTerm` object for the Gateway home line, built from the membership calendar.
// 3. VIP/SVIP calendar date 2027-08-31 becomes 2028-07-31 (owner rule: "31 กค 71").
//
// Every part must match its reviewed SHA-256 before it is touched; every replacement must
// match an exact number of times. Anything else stops the release.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const JS = 'application/javascript+module';

export const BASE_VERSION = '06d56875-04cb-4467-aa5e-8871ffcac28d';
export const OLD_DATE = '2027-08-31';
export const NEW_DATE = '2028-07-31';
export const ENTRY = 'model-console-live-entrypoint.js';
export const RUNTIME = 'member-pages-worker/src/member-app-api-runtime.js';
export const VISIBILITY = 'member-pages-worker/src/member-matching-visibility.js';

// Exported from Cloudflare (Codex export 2027-01-01, 68/68 SHA-256 verified).
export const BASE_SHA256 = Object.freeze({
  [ENTRY]: 'bcdd4a004ac384389e8778722cb7ef89dbf9b3223779b87ee87c14d02ca7c486',
  [RUNTIME]: '39dc2149a29d3be675e8cd0526391f12861999a71f26e80bbbfa2c3e3ae83c22',
  'member-pages-worker/src/fixed-tier-expiry.js': 'da39838a605503450a03dcc91a20f0b118cd111469112d4d0c8a6683f7243106',
  'member-reads-3522.mjs': 'eee826478582f6c05d499def385e8a05007ecc3e6bfa6fd96a05a60cf73053ad',
  'member-flush-discovery.mjs': 'd16705a07ac0443fbad7957e8978ef91ce47b32562dffa4cda970f6ec2973560',
});
// How many times the old date appears in each part that carries it.
export const DATE_COUNTS = Object.freeze({
  [ENTRY]: 6,
  'member-reads-3522.mjs': 3,
  'member-flush-discovery.mjs': 1,
  'member-pages-worker/src/fixed-tier-expiry.js': 2,
});
export const VISIBILITY_SHA256 = 'fa9ac185be09f3a445a0bdc916f6ffd02ba3960ef961f0927a3812591c912757';

export function visibilitySource(path = fileURLToPath(new URL('../member-pages-worker/src/member-matching-visibility.js', import.meta.url))) {
  const bytes = readFileSync(path);
  assert.equal(sha256(bytes), VISIBILITY_SHA256, 'visibility module is not the reviewed #4020 bytes');
  return bytes;
}

function replaceExact(text, from, to, times, why) {
  const found = text.split(from).length - 1;
  assert.equal(found, times, why + ': expected ' + times + ', found ' + found);
  return text.split(from).join(to);
}
function replaceRegex(text, pattern, to, times, why) {
  const found = [...text.matchAll(pattern)].length;
  assert.equal(found, times, why + ': expected ' + times + ', found ' + found);
  return text.replace(pattern, to);
}

// Pure, so the bundle needs no import. Same thresholds as member-matching-visibility.js.
const BUNDLE_HELPER = `
function __mmdMatchingVisibility(points, membership) {
  if (!Number.isSafeInteger(points) || points < 0) return null;
  const active = membership?.levelVerified === true && membership.lifecycle === "active" && membership.displayOnly !== true && membership.access !== "restricted";
  if (active && membership.level === "svip") return { visibility: null, review: "owner" };
  const bonus = active && membership.level === "vip" ? 1200 : 0;
  const score = points + bonus;
  if (!Number.isSafeInteger(score)) return null;
  if (active && membership.level === "black_card") return { earnedPoints: points, bonus: 0, score, visibility: "Full" };
  const visibility = score >= 5000 ? "Priority Matching" : score >= 2500 ? "EMs Matching" : score >= 1200 ? "GWs Matching" : score >= 500 ? "Expanded" : "Basic";
  return { earnedPoints: points, bonus, score, visibility };
}
`;

export function patchEntry(text) {
  let out = replaceExact(text, OLD_DATE, NEW_DATE, DATE_COUNTS[ENTRY], 'entry calendar date');
  // Resolved lifetime points: visibility follows the same confirmed balance the member sees.
  out = replaceRegex(out,
    /(if \(\/\^\\\/api\\\/member\\\/app\\\/dashboard\\\/\?\$\/\.test\(path\)\) \{\n    const current = isObject2?\(payload\.points\) \? payload\.points : \{\};\n    return \{\n      \.\.\.payload,\n      points: \{ \.\.\.current, \.\.\.safeSummary \},\n      pointsRecoveryPending: false,\n)/g,
    '$1      matching: __mmdMatchingVisibility(safeSummary.confirmedBalance, payload.membership),\n', 2, 'resolved dashboard points');
  // Pending lifetime points: no level until points are confirmed.
  out = replaceRegex(out,
    /(if \(\/\^\\\/api\\\/member\\\/app\\\/dashboard\\\/\?\$\/\.test\(path\)\) \{\n    return \{\n      \.\.\.payload,\n      points: \{\n        \.\.\.isObject2?\(payload\.points\) \? payload\.points : \{\},\n        confirmedBalance: null,\n        earnedTotal: null,\n        redeemedTotal: null\n      \},\n      pointsRecoveryPending: true)\n/g,
    '$1,\n      matching: null\n', 2, 'pending dashboard points');
  assert.ok(!out.includes('function __mmdMatchingVisibility'), 'helper already present');
  return out + BUNDLE_HELPER;
}

const RUNTIME_HELPER = `

// Owner decision 2027-01-01: the VIP line on the Gateway home follows the membership calendar.
// Visibility never sets, extends or revokes membership.
function calendarVipTerm(membership, points, identityState) {
  if (membership?.level !== "vip" || membership.levelVerified !== true) return membership;
  if (identityState !== "linked") return { ...membership, vipTerm: { state: "review", expiresAt: null, reminderDays: null } };
  if (membership.lifecycle === "expired") return { ...membership, vipTerm: { state: "expired", expiresAt: membership.expiresAt || null, reminderDays: null } };
  const m = matchingVisibility(points, membership);
  if (membership.lifecycle !== "active" || !membership.expiresAt || !m || m.bonus !== 1200) {
    return { ...membership, vipTerm: { state: "review", expiresAt: null, reminderDays: null } };
  }
  return { ...membership, vipTerm: { state: "active", expiresAt: membership.expiresAt, reminderDays: null,
    matchingBonus: m.bonus, matchingScore: m.score, visibility: m.visibility } };
}
`;

export function patchRuntime(text) {
  let out = replaceExact(text,
    'import { fixedTierExpiry } from "./fixed-tier-expiry.js";\n',
    'import { fixedTierExpiry } from "./fixed-tier-expiry.js";\nimport { matchingVisibility } from "./member-matching-visibility.js";\n', 1, 'runtime import');
  out = replaceExact(out,
    '  const fixedExpiry = membership.level==="vip" ? null : fixedTierExpiry(membership);\n' +
    '  if(membership.vipTerm){\n' +
    '    expiry=membership.vipTerm.expiresAt;\n' +
    '    lifecycle=membership.vipTerm.state==="review"?"checking":membership.vipTerm.state;\n' +
    '    membership.status=lifecycle;\n' +
    '    if(lifecycle!=="active")membership.access="restricted";\n' +
    '  }\n',
    '  const fixedExpiry = fixedTierExpiry(membership);\n', 1, 'expiry no longer follows the six-month window');
  out = replaceExact(out,
    '  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {\n' +
    '    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));\n' +
    '    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);\n' +
    '  }\n', '', 2, 'six-month window lookups removed');
  // Dashboard: calendar VIP line plus the visibility field.
  out = replaceExact(out,
    '    membership,\n    lifecycle: membership.lifecycle,\n',
    '    membership: calendarVipTerm(membership, points.confirmedBalance, identityRecoveryState),\n    lifecycle: membership.lifecycle,\n', 1, 'dashboard membership');
  out = replaceExact(out,
    '    pointsRecoveryPending,\n    couponHighlight: null,\n',
    '    pointsRecoveryPending,\n    matching: pointsRecoveryPending ? null : matchingVisibility(points.confirmedBalance, membership),\n    couponHighlight: null,\n', 1, 'dashboard matching');
  // Membership endpoint (read by the Gateway home VIP line).
  out = replaceExact(out,
    '    withIdentityRecovery(enrichMembership(baseMembership, sessionSnapshot, legacy, {\n' +
    '      canonicalClientKnown: legacyEvidence?.canonicalClientKnown === true,\n' +
    '      identityLookupUnavailable: legacyEvidence?.identityState === "unavailable",\n' +
    '    }), identityRecoveryState),\n',
    '    calendarVipTerm(withIdentityRecovery(enrichMembership(baseMembership, sessionSnapshot, legacy, {\n' +
    '      canonicalClientKnown: legacyEvidence?.canonicalClientKnown === true,\n' +
    '      identityLookupUnavailable: legacyEvidence?.identityState === "unavailable",\n' +
    '    }), identityRecoveryState), pointsSummaryFromDashboard(asObject(result.payload.data)).confirmedBalance, identityRecoveryState),\n',
    1, 'membership endpoint');
  assert.ok(!/await readVipTerm\(/.test(out), 'a six-month window lookup is still called');
  return out + RUNTIME_HELPER;
}

export function patchDateOnly(name, text) {
  return replaceExact(text, OLD_DATE, NEW_DATE, DATE_COUNTS[name], name + ' calendar date');
}

// parts: [{ name, content_type, bytes: Buffer }] from the active artifact.
export function buildCandidateParts(parts, visibility = visibilitySource(), hashes = BASE_SHA256) {
  const names = new Set(parts.map(p => p.name));
  assert.ok(!names.has(VISIBILITY), 'visibility module already present');
  for (const [name, hash] of Object.entries(hashes)) {
    const part = parts.find(p => p.name === name);
    assert.ok(part, 'missing part ' + name);
    assert.equal(sha256(part.bytes), hash, 'unreviewed bytes in ' + name);
  }
  const changed = new Set([ENTRY, RUNTIME, ...Object.keys(DATE_COUNTS)]);
  const out = parts.map(p => {
    if (!changed.has(p.name)) return p;
    const text = p.bytes.toString('utf8');
    assert.equal(Buffer.from(text, 'utf8').compare(p.bytes), 0, 'non-UTF-8 part ' + p.name);
    const next = p.name === ENTRY ? patchEntry(text) : p.name === RUNTIME ? patchRuntime(text) : patchDateOnly(p.name, text);
    return { ...p, bytes: Buffer.from(next, 'utf8') };
  });
  out.push({ name: VISIBILITY, content_type: JS, bytes: Buffer.from(visibility) });
  for (const p of out) if (/\.(m?js)$/.test(p.name)) assert.ok(!p.bytes.toString('utf8').includes(OLD_DATE), 'old date left in ' + p.name);
  return out;
}
