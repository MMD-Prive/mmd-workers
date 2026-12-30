import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlay as applyEdits, buildCandidate, EDITS, SIGNUP_EDITS, ELITE_EDITS, LIVE_SHA256, CANDIDATE_SHA256 } from './member-pages-renewal-bonus-overlay.mjs';
import { releaseRenewalBonus, main, MODULE } from './member-pages-renewal-bonus-release.mjs';
import { ROOT, VERSION_ROOT, ZONE } from './member-pages-code-only-release.mjs';
import { currentPrivateMembershipPromotion } from '../shared/membership-promotion-policy.mjs';
import { projectKenjiRenewalPromotion } from '../member-pages-worker/src/kenji-member-benefits.js';

// Exact functions copied from the active module on 2026-12-23.
const live = readFileSync(new URL('./fixtures/member-pages-renewal-bonus-live-20261223.txt', import.meta.url), 'utf8');
const overlay = code => applyEdits(code, EDITS);
const load = code => new Function('deps', `const { resolveOffer, json13, PACKAGE_LABELS, clean17 } = deps;
${code}
return { rule: currentPrivateMembershipPromotion, handleOffer, chat: projectKenjiRenewalPromotion, expiryAfter };`);
const run = (code, deps = {}) => load(code)(deps);
const old = run(live), fixed = run(overlay(live));
const terms = p => p && [p.code, p.bonus_years || 0, p.bonus_months || 0, p.bonus_days || 0];
const at = '2026-12-23T12:00:00+07:00';

test('renewals get the bonus approval grants; before 4 Nov 16:00 nothing changes', () => {
  for (const package_code of ['standard', 'premium', 'vip']) for (const prior_expire_at of ['2027-08-31', '2026-10-01', '2024-01-01', '']) {
    for (const paid_at of ['2026-10-31T12:00:00+07:00', '2026-11-02T12:00:00+07:00', '2026-11-04T15:59:59+07:00', '2026-11-04T16:00:00+07:00', at, '2026-12-31T23:59:59+07:00', '2027-01-01T00:00:00+07:00']) {
      const input = { package_code, paid_at, prior_expire_at, action: 'renewal', existing_member: true };
      assert.deepEqual(terms(fixed.rule(input)), terms(currentPrivateMembershipPromotion(input)), JSON.stringify(input));
      if (Date.parse(paid_at) < Date.parse('2026-11-04T16:00:00+07:00')) assert.deepEqual(fixed.rule(input), old.rule(input));
      for (const existing_member of [true, false]) {
        const signup = { ...input, action: 'signup', existing_member };
        assert.deepEqual(fixed.rule(signup), old.rule(signup), 'signup must not change');
      }
    }
  }
});

test('the card shows the granted expiry and no announcement date in the past', async () => {
  for (const [tier, before, after, label] of [['standard', '2028-07-12', '2028-07-10', 'เพิ่ม 180 วัน'], ['premium', '2028-07-12', '2029-01-12', 'เพิ่ม 1 ปี']]) {
    const start = '2027-01-12T00:00:00.000Z';
    const card = async code => {
      let rule;
      const app = run(code, { json13: x => x, clean17: x => String(x || ''), PACKAGE_LABELS: {},
        resolveOffer: async () => ({ session: { memberProfile: { membership_expires_at: start } }, offer: { status: 'ready', package_code: tier, membership_years: 1, membership_start_at: start, amount_thb: 1000,
          promotion: rule({ package_code: tier, paid_at: at, prior_expire_at: start, action: 'renewal', existing_member: true }) } }) });
      rule = app.rule;
      return app.handleOffer({ method: 'GET' }, {});
    };
    assert.equal((await card(live)).new_expires_at.slice(0, 10), before);
    const result = await card(overlay(live));
    assert.equal(result.new_expires_at.slice(0, 10), after);
    assert.ok(result.promotion_label.includes(label));
    assert.equal(result.promotion_ends_before, null);
  }
});

test('chat keeps a person on renewals more than 90 days late, as in this repository', () => {
  for (const level of ['private_standard', 'private_premium']) for (const [lifecycle, expire_at] of [['active', '2027-05-01'], ['expired', '2026-11-20'], ['expired', '2026-07-01'], ['expired', '2024-01-01']]) {
    const now = new Date(at), mine = fixed.chat({ level, lifecycle, expire_at }, now), repo = projectKenjiRenewalPromotion({ level, lifecycle, expire_at }, now);
    for (const key of ['status', 'reason', 'promotion_years', 'promotion_months', 'promotion_days', 'total_years']) assert.equal(mine[key], repo[key], key);
  }
});

test('stops on a second run, a drifted anchor or an unreviewed module', () => {
  assert.throws(() => overlay(overlay(live)), /already present/);
  for (const { before } of EDITS) assert.throws(() => overlay(live.replace(before, '')), /anchor drift/);
  assert.throws(() => buildCandidate(Buffer.from(live)), /changed since review/);
  assert.match(CANDIDATE_SHA256, /^[a-f0-9]{64}$/);
  assert.notEqual(CANDIDATE_SHA256, LIVE_SHA256);
});

test('Elite: a new customer takes the signup lease; an existing member and Red Card do not', async () => {
  const run = async (code, package_code, memberExists) => {
    const body = applyEdits(code, [ELITE_EDITS.find(e => e.id === 'elite: signup lease')]);
    return new Function('i', 'a', 't', 's', 'Gt', 'return (async()=>{' + body + '}catch(o){throw o}})()')({ package_code }, { lineUserId: 'U', memberExists }, {}, () => 'direct', async () => 'lease');
  };
  const code = ELITE_EDITS.find(e => e.id === 'elite: signup lease').before + ':await s()';
  assert.deepEqual([await run(code, 'elite', false), await run(code, 'elite', true), await run(code, 'mmd_member', false), await run(code, 'red_card', true)], ['lease', 'direct', 'lease', 'direct']);
});

const signup = JSON.parse(readFileSync(new URL('./fixtures/member-pages-signup-live-20261223.json', import.meta.url), 'utf8'));
const edit = (code, id) => applyEdits(code, [{ ...SIGNUP_EDITS.find(e => e.id === id), count: 1 }]);

test('signup: rows auth-worker cleared no longer block; membership signs and failed reads still do', async () => {
  const gate = (code, legacy, merges = []) => new Function('ol', 'Xr', 'na', 'Wc', code + '; return sa')(async () => legacy, async () => ({ state: 'resolved', records: merges }), x => x, 'm')({}, 'U' + 'a'.repeat(32));
  const base = { identityState: 'resolved', historyState: 'resolved', canonicalAmbiguous: false, canonicalClientKnown: false, display: null, legacyDisplay: null };
  const fixed = edit(signup.gate, 'signup clearance');
  for (const known of [{ canonicalClientKnown: true }, { canonicalAmbiguous: true }]) {
    assert.equal(await gate(signup.gate, { ...base, ...known }), false);
    assert.equal(await gate(fixed, { ...base, ...known }), true);
  }
  for (const blocked of [{ display: { level: 'premium' } }, { display: { level: 'unknown', membershipStatus: 'member' } }, { display: { level: 'unknown', historicalServiceEvidence: true } },
    { legacyDisplay: { level: 'vip' } }, { identityState: 'unavailable' }, { historyState: 'unavailable' }]) assert.equal(await gate(fixed, { ...base, ...blocked }), false, JSON.stringify(blocked));
  assert.equal(await gate(fixed, base, [{}]), false, 'an open merge request still blocks');
});

test('signup: the home button opens the signup page; other buttons are unchanged', async () => {
  const press = async (id, intent, code) => {
    const did = []; let click;
    new Function('button', 'busy', 'setBusy', 'call', 'show', 'endpoint', 'id', 'CONFIG', 'window', code)({ addEventListener: (_, f) => { click = f; } }, false, () => {},
      async (_, body) => did.push(body.liff_intent), () => {}, '/x', id, { intent }, { location: { assign: url => did.push(url) } });
    await click(); return did;
  };
  const fixed = edit(signup.button, 'signup button');
  assert.deepEqual(await press('signup', 'status', signup.button), ['signup']);
  assert.deepEqual(await press('signup', 'status', fixed), ['/member/liff?intent=signup&view=signup']);
  assert.deepEqual(await press('signup', 'signup', fixed), ['signup'], 'never reloads the page it is on');
  for (const id of ['renew', 'status']) assert.deepEqual(await press(id, 'status', fixed), [id]);
});

test('signup: an account in review is told so; other failures keep the retry message', async () => {
  const said = async (code, error) => {
    const out = [];
    await new Function('fetch', 'memberApiFetch', 'CONFIG', 'render', 'show', 'showTemporaryError', 'safeDiagnosticCode', 'offerLineRecovery', code + '; return call')(
      async () => ({ ok: false, status: 409, json: async () => ({ ok: false, error: { code: error } }) }), null, {}, () => {}, text => out.push(text), () => out.push('retry'), x => x)('/x', {});
    return out;
  };
  const fixed = edit(signup.call, 'signup review message');
  assert.deepEqual(await said(signup.call, 'SIGNUP_ACCOUNT_CHECK_REQUIRED'), ['retry']);
  assert.match((await said(fixed, 'SIGNUP_ACCOUNT_CHECK_REQUIRED'))[0], /ข้อมูลเดิม/);
  assert.deepEqual(await said(fixed, 'PACKAGE_NOT_READY'), ['retry']);
});

const BASE = '11111111-1111-4111-8111-111111111111', NEXT = '22222222-2222-4222-8222-222222222222';
const D1 = '33333333-3333-4333-8333-333333333333', D2 = '44444444-4444-4444-8444-444444444444';
const deployment = (id, version) => ({ id, strategy: 'percentage', versions: [{ version_id: version, percentage: 100 }] });
function harness(baseline, tamper = {}) {
  const s = { active: deployment(D1, tamper.active || BASE), versions: [BASE], posts: [], receipts: [], approvals: 0 };
  const parts = { [BASE]: [[MODULE, 'application/javascript+module', 'export default 1;\n'], ['shared/a.mjs', 'application/javascript+module', 'export const a = 1;\n'], [MODULE + '.map', 'application/source-map', '{}']] };
  const io = {
    releaseSha: 'a'.repeat(40), expectedVersion: BASE, expectedDeployment: D1, build: () => Buffer.from('export default 2;\n'),
    sourceCheck: async () => {}, approve: async () => { s.approvals++; }, save: r => s.receipts.push(r),
    call: async (path, { method = 'GET', body } = {}) => {
      if (method === 'POST') {
        s.posts.push(path);
        if (path === ROOT + '/versions?bindings_inherit=strict') {
          s.metadata = JSON.parse(body.get('metadata'));
          parts[NEXT] = await Promise.all(parts[BASE].map(async ([name]) => [name, body.get(name).type, await body.get(name).text()]));
          if (tamper.upload) parts[NEXT][1][2] = 'export const a = 9;\n';
          s.versions.unshift(NEXT);
          return { id: NEXT };
        }
        assert.equal(path, ROOT + '/deployments');
        return s.active = deployment(D2, JSON.parse(body).versions[0].version_id);
      }
      if (path === ROOT + '/deployments') return { deployments: [s.active] };
      if (path.startsWith(ROOT + '/deployments/')) return s.active;
      if (path === ROOT + '/versions') return { items: s.versions.map(id => ({ id })) };
      if (path.startsWith(ROOT + '/versions/')) return { ...structuredClone(baseline), id: path.split('/').at(-1) };
      if (path === '/zones/' + ZONE + '/workers/routes') return [];
      if (path === ROOT + '/schedules') return { schedules: [] };
      if (path === ROOT + '/script-settings' || path === ROOT + '/subdomain') return {};
      const id = path.slice(VERSION_ROOT.length + 1).split('?')[0];
      if (path.includes('?include=')) return { id, main_module: MODULE, modules: parts[id].map(([name, content_type, text]) => ({ name, content_type, content_base64: Buffer.from(text).toString('base64') })) };
      return { id, annotations: { ...s.metadata.annotations, 'workers/triggered_by': 'version_upload' } };
    },
  };
  return { s, io };
}
const baseline = { resources: { bindings: [{ name: 'KV', type: 'kv_namespace', namespace_id: 'x' }], script: { handlers: ['fetch'] },
  script_runtime: { compatibility_date: '2026-06-20', usage_model: 'standard' } } };

test('uploads one changed module, verifies it, then moves traffic', async () => {
  const { s, io } = harness(baseline);
  const result = await releaseRenewalBonus(io);
  assert.equal(result.phase, 'complete');
  assert.equal(result.unchanged_modules, 2);
  assert.deepEqual(s.posts, [ROOT + '/versions?bindings_inherit=strict', ROOT + '/deployments']);
  assert.equal(s.approvals, 3);
});

test('writes nothing on version drift and does not move traffic when an upload differs', async () => {
  const drift = harness(baseline, { active: NEXT });
  await assert.rejects(releaseRenewalBonus(drift.io), /active version drift/);
  assert.deepEqual(drift.s.posts, []);
  const bad = harness(baseline, { upload: true });
  await assert.rejects(releaseRenewalBonus(bad.io), /uploaded modules differ/);
  assert.equal(bad.s.posts.length, 1);
  assert.equal(bad.s.receipts.at(-1).stopped_after, 'uploaded-not-promoted');
});

test('runs only as the approved owner dispatch, through the existing protected environment', async () => {
  await assert.rejects(main([], {}));
  await assert.rejects(main(['--execute-approved'], {}));
  const workflow = readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml', import.meta.url), 'utf8');
  assert.match(workflow, /production-approval:[\s\S]*?inputs\.execution_mode == 'renewal-bonus'/);
  const start = workflow.indexOf('  renewal-bonus-release:');
  const job = workflow.slice(start, workflow.indexOf('\n\n', start));
  for (const value of ["github.ref == 'refs/heads/main'", 'inputs.production_approved == true', 'inputs.approved_sha == github.sha',
    "inputs.execution_mode == 'renewal-bonus'", 'needs: [production-approval]', 'environment: member-pages-code-only-owner', '--execute-approved']) assert.ok(job.includes(value), value);
});

test('the release ends with the owner prices and promotions patch', () => {
  // The patch itself is tested on the bundled module in membership-promotions-quote.test.mjs.
  assert.match(buildCandidate.toString(), /applyPromotionsPatch\(overlay\(/);
});

test('can change several reviewed parts in one version and stops when one is missing', async () => {
  const { s, io } = harness(baseline);
  const changes = { [MODULE]: () => Buffer.from('export default 2;\n'), 'shared/a.mjs': () => Buffer.from('export const a = 2;\n') };
  const result = await releaseRenewalBonus({ ...io, changes });
  assert.equal(result.phase, 'complete');
  assert.deepEqual([result.changed_modules.map(row => row[0]).sort(), result.unchanged_modules], [[MODULE, 'shared/a.mjs'].sort(), 1]);
  assert.equal(s.posts.length, 2);
  const missing = harness(baseline);
  await assert.rejects(releaseRenewalBonus({ ...missing.io, changes: { ...changes, 'shared/b.mjs': bytes => bytes } }), /missing/);
  assert.deepEqual(missing.s.posts, []);
});
