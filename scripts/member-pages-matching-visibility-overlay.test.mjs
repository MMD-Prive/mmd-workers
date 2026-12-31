import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  BASE_VERSION, ENTRY, RUNTIME, VISIBILITY, OLD_DATE, NEW_DATE,
  buildCandidateParts, patchEntry, patchRuntime, visibilitySource,
} from './member-pages-matching-visibility-overlay.mjs';
import { releaseMatchingVisibility, MESSAGE_PREFIX } from './member-pages-matching-visibility-release.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const JS = 'application/javascript+module';

// Fixture shaped like the exact Production anchors (no customer data).
const resolved = obj => `  if (/^\\/api\\/member\\/app\\/dashboard\\/?$/.test(path)) {
    const current = ${obj}(payload.points) ? payload.points : {};
    return {
      ...payload,
      points: { ...current, ...safeSummary },
      pointsRecoveryPending: false,
      pointsPolicy: { expires: true, mode: "expiring_lots", ttlDays: 365 }
    };
  }
`;
const pending = obj => `  if (/^\\/api\\/member\\/app\\/dashboard\\/?$/.test(path)) {
    return {
      ...payload,
      points: {
        ...${obj}(payload.points) ? payload.points : {},
        confirmedBalance: null,
        earnedTotal: null,
        redeemedTotal: null
      },
      pointsRecoveryPending: true
    };
  }
`;
const ENTRY_FIXTURE = `var A = "${OLD_DATE}"; var B = Date.parse("${OLD_DATE}T23:59:59.999+07:00");
var C = "${OLD_DATE}"; var D = Date.parse("${OLD_DATE}T23:59:59.999+07:00");
var E = "${OLD_DATE}"; var F = "${OLD_DATE}";
function isObject(v){return !!v&&typeof v==="object"} function isObject2(v){return isObject(v)}
export function one(path, payload, safeSummary) {
${resolved('isObject')}  return payload;
}
export function two(path, payload, safeSummary) {
${resolved('isObject2')}  return payload;
}
export function three(path, payload) {
${pending('isObject')}  return payload;
}
export function four(path, payload) {
${pending('isObject2')}  return payload;
}
`;
const RUNTIME_FIXTURE = `import { fixedTierExpiry } from "./fixed-tier-expiry.js";
function enrich(membership) {
  const fixedExpiry = membership.level==="vip" ? null : fixedTierExpiry(membership);
  if(membership.vipTerm){
    expiry=membership.vipTerm.expiresAt;
    lifecycle=membership.vipTerm.state==="review"?"checking":membership.vipTerm.state;
    membership.status=lifecycle;
    if(lifecycle!=="active")membership.access="restricted";
  }
}
async function dash() {
  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {
    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));
    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);
  }
  return {
    membership,
    lifecycle: membership.lifecycle,
    pointsRecoveryPending,
    couponHighlight: null,
  };
}
async function member() {
  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {
    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));
    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);
  }
  return responseFrom(
    result.upstream,
    withIdentityRecovery(enrichMembership(baseMembership, sessionSnapshot, legacy, {
      canonicalClientKnown: legacyEvidence?.canonicalClientKnown === true,
      identityLookupUnavailable: legacyEvidence?.identityState === "unavailable",
    }), identityRecoveryState),
  );
}
export async function readVipTerm(env){ return null; }
`;
const FIXED = `export const FIXED_TIER_EXPIRY_DATE = "${OLD_DATE}";\nconst VIP_END = Date.parse("${OLD_DATE}T23:59:59.999+07:00");\n`;
const fixtureParts = () => [
  { name: ENTRY, content_type: JS, bytes: Buffer.from(ENTRY_FIXTURE) },
  { name: RUNTIME, content_type: JS, bytes: Buffer.from(RUNTIME_FIXTURE) },
  { name: 'member-pages-worker/src/fixed-tier-expiry.js', content_type: JS, bytes: Buffer.from(FIXED) },
  { name: 'member-reads-3522.mjs', content_type: JS, bytes: Buffer.from(`var a="${OLD_DATE}",b="${OLD_DATE}",c="${OLD_DATE}";`) },
  { name: 'member-flush-discovery.mjs', content_type: JS, bytes: Buffer.from(`var VIP_END = Date.parse("${OLD_DATE}T23:59:59.999+07:00");`) },
  { name: 'shared/untouched.mjs', content_type: JS, bytes: Buffer.from('export const x = 1;\n') },
];
const hashesOf = parts => Object.fromEntries(parts.filter(p => p.name !== 'shared/untouched.mjs').map(p => [p.name, sha(p.bytes)]));

test('candidate changes the five reviewed parts, adds the visibility module and keeps the rest byte-identical', () => {
  const parts = fixtureParts();
  const out = buildCandidateParts(parts, visibilitySource(), hashesOf(parts));
  assert.equal(out.length, parts.length + 1);
  assert.deepEqual(out.find(p => p.name === 'shared/untouched.mjs').bytes, parts.at(-1).bytes);
  assert.equal(out.find(p => p.name === VISIBILITY).bytes.toString(), visibilitySource().toString());
  for (const p of out) assert.ok(!p.bytes.toString().includes(OLD_DATE), p.name);
  assert.ok(out.find(p => p.name === 'member-reads-3522.mjs').bytes.toString().includes(NEW_DATE));
});

test('unreviewed bytes stop the build', () => {
  const parts = fixtureParts();
  const hashes = hashesOf(parts);
  parts[1] = { ...parts[1], bytes: Buffer.concat([parts[1].bytes, Buffer.from('\n')]) };
  assert.throws(() => buildCandidateParts(parts, visibilitySource(), hashes), /unreviewed bytes/);
});

test('bundle: visibility follows the resolved balance and is null while points are pending', async () => {
  const code = patchEntry(ENTRY_FIXTURE);
  const mod = await import('data:text/javascript,' + encodeURIComponent(code));
  const path = '/api/member/app/dashboard';
  const vip = { level: 'vip', levelVerified: true, lifecycle: 'active', access: 'checking' };
  assert.equal(mod.one(path, { membership: vip }, { confirmedBalance: 300 }).matching.visibility, 'GWs Matching');
  assert.equal(mod.two(path, { membership: { ...vip, level: 'premium' } }, { confirmedBalance: 2500 }).matching.visibility, 'EMs Matching');
  assert.equal(mod.two(path, { membership: { ...vip, level: 'black_card' } }, { confirmedBalance: 0 }).matching.visibility, 'Full');
  assert.equal(mod.one(path, { membership: vip }, { confirmedBalance: null }).matching, null);
  assert.equal(mod.three(path, { matching: { visibility: 'Basic' } }).matching, null);
  assert.equal(mod.four(path, { matching: { visibility: 'Basic' } }).matching, null);
});

test('runtime: the six-month window no longer sets expiry; VIP line follows the calendar', () => {
  const code = patchRuntime(RUNTIME_FIXTURE);
  assert.ok(!code.includes('await readVipTerm('));
  assert.ok(!code.includes('membership.vipTerm.expiresAt'));
  assert.ok(code.includes('const fixedExpiry = fixedTierExpiry(membership);'));
  assert.ok(code.includes('import { matchingVisibility } from "./member-matching-visibility.js";'));
  const calendar = new Function('matchingVisibility', code.slice(code.indexOf('function calendarVipTerm')) + '\nreturn calendarVipTerm;');
  const vis = (p, m) => ({ bonus: m.level === 'vip' && m.lifecycle === 'active' ? 1200 : 0, score: p + 1200, visibility: 'GWs Matching' });
  const fn = calendar(vis);
  const vip = { level: 'vip', levelVerified: true, lifecycle: 'active', expiresAt: '2028-07-31' };
  assert.deepEqual(fn(vip, 100, 'linked').vipTerm, { state: 'active', expiresAt: '2028-07-31', reminderDays: null, matchingBonus: 1200, matchingScore: 1300, visibility: 'GWs Matching' });
  assert.equal(fn(vip, 100, 'review_required').vipTerm.state, 'review');
  assert.equal(fn({ ...vip, lifecycle: 'expired' }, 100, 'linked').vipTerm.state, 'expired');
  assert.equal(fn({ ...vip, level: 'premium' }, 100, 'linked').vipTerm, undefined);
});

// Fake Cloudflare API for the release steps.
function fakeCloudflare(parts) {
  const versions = [{ id: BASE_VERSION, parts, annotations: {} }];
  let deployment = { id: '11111111-1111-4111-8111-111111111111', strategy: 'percentage', versions: [{ version_id: BASE_VERSION, percentage: 100 }] };
  const resources = { bindings: [{ name: 'DB', type: 'd1' }], script: {}, script_runtime: { compatibility_date: '2026-01-01' } };
  let n = 0;
  const artifact = v => ({ id: v.id, main_module: ENTRY, modules: v.parts.map(p => ({ name: p.name, content_type: p.content_type, content_base64: p.bytes.toString('base64') })) });
  const call = async (path, { method = 'GET', body } = {}) => {
    if (path.endsWith('/deployments') && method === 'GET') return { deployments: [deployment] };
    if (path.endsWith('/deployments') && method === 'POST') {
      const id = `2222222${++n}-2222-4222-8222-222222222222`;
      deployment = { id, strategy: 'percentage', versions: JSON.parse(body).versions };
      return { id };
    }
    if (/\/deployments\/[0-9a-f-]+$/.test(path)) return deployment;
    if (path.endsWith('/versions') && method === 'GET') return { items: [...versions].reverse().map(v => ({ id: v.id })) };
    if (path.includes('/versions?bindings_inherit=strict')) {
      const meta = JSON.parse(body.get('metadata'));
      const ps = [];
      for (const [name, value] of body.entries()) if (name !== 'metadata') ps.push({ name, content_type: value.type, bytes: Buffer.from(await value.arrayBuffer()) });
      const id = `3333333${versions.length}-3333-4333-8333-333333333333`;
      versions.push({ id, parts: ps, annotations: meta.annotations });
      return { id };
    }
    const m = path.match(/versions\/([0-9a-f-]{36})(\?include=modules,sourcemaps)?$/);
    if (m) {
      const v = versions.find(x => x.id === m[1]);
      if (m[2]) return artifact(v);
      return { id: v.id, resources, annotations: v.id === BASE_VERSION ? undefined : { ...v.annotations, 'workers/triggered_by': 'version_upload' } };
    }
    if (path.endsWith('/workers/routes')) return [];
    if (path.endsWith('/schedules')) return { schedules: [] };
    if (path.endsWith('/script-settings')) return { logpush: false };
    if (path.endsWith('/subdomain')) return { enabled: false };
    throw new Error('unexpected ' + method + ' ' + path);
  };
  return { call, get deployment() { return deployment; }, versions };
}

test('upload keeps traffic on Production; promote sends 100% to that exact upload; rollback returns to the base', async () => {
  const parts = fixtureParts();
  const cf = fakeCloudflare(parts);
  const io = { releaseSha: 'a'.repeat(40), expectedVersion: BASE_VERSION, expectedDeployment: cf.deployment.id,
    hashes: hashesOf(parts), call: cf.call, sourceCheck: async () => {}, approve: async () => {} };
  const up = await releaseMatchingVisibility({ ...io, step: 'upload' });
  assert.equal(up.phase, 'uploaded-awaiting-owner-line-test');
  assert.equal(cf.deployment.versions[0].version_id, BASE_VERSION, 'upload must not move traffic');
  assert.equal(up.changed_modules.length, 6);
  assert.ok(cf.versions.at(-1).annotations['workers/message'].startsWith(MESSAGE_PREFIX));

  await assert.rejects(releaseMatchingVisibility({ ...io, step: 'promote', uploadedVersion: BASE_VERSION }), /latest/);
  const done = await releaseMatchingVisibility({ ...io, step: 'promote', uploadedVersion: up.uploaded_version });
  assert.equal(done.phase, 'complete');
  assert.equal(cf.deployment.versions[0].version_id, up.uploaded_version);

  const back = await releaseMatchingVisibility({ ...io, step: 'rollback', uploadedVersion: up.uploaded_version });
  assert.equal(back.phase, 'rolled-back');
  assert.equal(cf.deployment.versions[0].version_id, BASE_VERSION);
});

test('upload refuses when Production moved', async () => {
  const parts = fixtureParts();
  const cf = fakeCloudflare(parts);
  await assert.rejects(releaseMatchingVisibility({ step: 'upload', releaseSha: 'a'.repeat(40), expectedVersion: BASE_VERSION,
    expectedDeployment: '99999999-9999-4999-8999-999999999999', hashes: hashesOf(parts), call: cf.call,
    sourceCheck: async () => {}, approve: async () => {} }), /deployment drift/);
});
