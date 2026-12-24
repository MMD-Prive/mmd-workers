import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { soloReviewer } from './admin-production-approval.mjs';
import { CANDIDATE_SHA256 as CHOOSE_ONCE_SHA256 } from './member-pages-choose-once-overlay.mjs';
import { BASE_DEPLOYMENT, BASE_VERSION } from './member-pages-line-urgent-release.mjs';
import { AFTER_TWO_MODELS, applyReadFields, buildPart, EDITS, PARTS } from './member-pages-read-fields-overlay.mjs';
import { main } from './member-pages-read-fields-release.mjs';
import { PARTS as TWO_MODEL_PARTS } from './member-pages-two-model-overlay.mjs';

// The functions of the active version that the edits touch, reviewed 2026-12-24.
const live = JSON.parse(readFileSync(new URL('./fixtures/member-pages-read-fields-live-20261224.json', import.meta.url), 'utf8'));
const MAIN = 'model-console-live-entrypoint.js', READS = 'member-reads-3522.mjs';
const text = name => live[name].join('\n');
const pick = (code, name) => { const found = code.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?\\n\\}$`, 'm')); assert.ok(found, name); return found[0]; };

test('every part that reads the rename is edited, and nothing reads it afterwards', () => {
  assert.deepEqual(Object.keys(live), Object.keys(PARTS));
  for (const [, , , places] of EDITS) assert.equal(places.length, Object.keys(PARTS).length);
  for (const name of Object.keys(PARTS)) {
    assert.match(text(name), /Current LINE Rename|line_renamed_name/);
    assert.doesNotMatch(applyReadFields(text(name), name), /Current LINE Rename|line_renamed_name/);
    assert.throws(() => applyReadFields(applyReadFields(text(name), name), name), /unexpected number of places/);
    assert.throws(() => buildPart(name, Buffer.from('other')), /changed/);
  }
  assert.throws(() => applyReadFields('', 'other.mjs'), /unreviewed part/);
});

const row = (name, more = {}) => ({ id: 'r', fields: { 'Current LINE Rename': name, line_renamed_name: name, ...more } });
const helpers = `const asObject=v=>v&&typeof v==='object'?v:{},asObject2=asObject,asObject5=asObject,We=asObject;
const asString=(v,n)=>String(v??'').slice(0,n),asString3=asString,x=asString;const known=v=>String(v||'').toLowerCase()||'unknown';
const normalizeLevel=known,normalizeLevel2=known,Jc=known,normalizeLegacyStatus=known,normalizeLegacyStatus2=known,Zc=known,tl=()=>false;
const hasHistoricalServiceEvidence=()=>false,hasHistoricalServiceEvidence2=hasHistoricalServiceEvidence;`;

test('a level in the LINE name is not read; old member rows only ask for a review', () => {
  for (const [part, suffix] of [[MAIN, ''], [MAIN, '2'], [READS, '']]) {
    const code = applyReadFields(text(part), part);
    const show = new Function(helpers + pick(code, 'legacySignal' + suffix) + pick(code, 'displayFromRecords' + suffix) + `;return displayFromRecords${suffix};`)();
    assert.equal(show([row('โก้ VIP')], null, 'source'), null);
    assert.equal(new Function(pick(code, 'fastTrustRenamedName' + suffix).replace(/, source = [^)]*\(\)/, '') + `;return fastTrustRenamedName${suffix};`)()(row('โก้ SVIP')), '');
    for (const kept of [{ 'Import ID': 'line_ofc_per_rename_v1_u1' }, { parsed_client_level: 'vip' }, { parsed_membership_status: 'member' }])
      assert.deepEqual(show([row('โก้ VIP', kept)], null, 'source'), { level: 'unknown', membershipStatus: 'review_required', parseConfidence: null, historicalServiceEvidence: false, source: 'source' });
  }
  const small = applyReadFields(text(MAIN), MAIN), signal = small.match(/function rl\(e\)\{.*?createdAt:0\}\}/)[0];
  const read = new Function(helpers + signal + ';return rl;')();
  assert.deepEqual([read(row('โก้ VIP')), read(row('โก้', { parsed_client_level: 'vip' }))].map(v => [v.level, v.membershipStatus]), [['unknown', 'unknown'], ['unknown', 'review_required']]);
});

test('no right is built from the name', async () => {
  for (const part of [MAIN, READS, 'member-flush-discovery.mjs'])
    assert.equal(await new Function(pick(applyReadFields(text(part), part), 'buildFastTrustEntitlement') + ';return buildFastTrustEntitlement;')()({}, 'U1', () => assert.fail('no read')), null);
});

test('Kenji knows the customer but takes no level or date from the name', () => {
  const uid = 'U' + 'a'.repeat(32), other = 'U' + 'b'.repeat(32);
  const staging = id => [{ id: 's', fields: { 'LINE User ID': id, 'Import ID': 'line_ofc_per_rename_v1_' + id.toLowerCase(), 'Source Hash': 'a'.repeat(64), 'Canonical Client': ['c'], 'Imported At': '2026-01-01', 'Current LINE Rename': 'โก้ 15 ธค 69 SVIP' } }];
  for (const part of [MAIN, READS]) {
    const project = new Function('OWNER_MEMBERSHIP_AUTHORITY', 'ACCOUNT_FACTS', 'membershipExpiryFromStart', pick(applyReadFields(text(part), part), 'projectOwnerMembershipContext') + ';return projectOwnerMembershipContext;')('owner', { [other]: { expiry_date: '2028-01-02', source: 'owner_confirmed' } }, () => assert.fail('no years here'));
    const read = id => project({ lineUserId: id, clients: [{ id: 'c', fields: { line_user_id: id } }], staging: staging(id), now: Date.parse('2026-12-24') });
    const plain = read(uid);
    assert.deepEqual([plain.membership_known, plain.level, plain.expire_at, plain.start_date, plain.non_expiring, plain.lifecycle], [true, 'unknown', '', null, false, 'unknown']);
    assert.deepEqual([read(other).level, read(other).expire_at, read(other).lifecycle], ['unknown', '2028-01-02T16:59:59.999Z', 'active']);
  }
});

test('runs only after the choose-once release and the owner confirmation', async () => {
  assert.equal(PARTS[MAIN].live, CHOOSE_ONCE_SHA256);
  const sha = 'a'.repeat(40);
  const env = { CLOUDFLARE_ACCOUNT_ID: 'b176eda1172b741fd2e58904cc9d77c5', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
    GITHUB_REPOSITORY: 'MMD-Prive/mmd-workers', GITHUB_REPOSITORY_ID: '1121397236', GITHUB_ACTOR: soloReviewer.login, GITHUB_ACTOR_ID: String(soloReviewer.id),
    GITHUB_TRIGGERING_ACTOR: soloReviewer.login, GITHUB_RUN_ATTEMPT: '1', GITHUB_RUN_ID: '1', GITHUB_SHA: sha, APPROVED_SHA: sha, GH_TOKEN: 'fixture',
    PRODUCTION_APPROVED: 'true', APPROVAL_REF: 'fixture', PRODUCTION_ENVIRONMENT_NAME: 'member-pages-code-only-owner', EXPECTED_VERSION: BASE_VERSION, EXPECTED_DEPLOYMENT: BASE_DEPLOYMENT };
  await assert.rejects(main([]));
  await assert.rejects(main(['--execute-approved'], env), /owner must confirm/);
  await assert.rejects(main(['--execute-approved'], { ...env, OLD_LEVELS_CONFIRMED: 'true' }), /release the choose-once pages first/);
});

test('both orders with the two-models release end in the same bytes', () => {
  assert.deepEqual(Object.keys(AFTER_TWO_MODELS), Object.keys(PARTS).filter(name => TWO_MODEL_PARTS[name]));
  for (const [name, after] of Object.entries(AFTER_TWO_MODELS)) {
    const [first, second] = TWO_MODEL_PARTS[name].known;
    assert.deepEqual([first.live, first.candidate, second.live, second.candidate], [PARTS[name].live, after.live, PARTS[name].candidate, after.candidate]);
  }
});
