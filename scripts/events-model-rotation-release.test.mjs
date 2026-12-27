import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyCompcardRetirement, applyRotationOverlay, COMPCARD_STOP, digest } from './events-model-rotation-release.mjs';

test('overlay applies only unique approved module anchors and is exactly reversible', () => {
  const code = '// src/compcard-policy.js\nconst a = 1;\n// src/unrelated.js\nconst b = 2;\n';
  const next = code.replace('const a = 1;', 'const a = 3;');
  const manifest = { worker: 'events-worker', module: 'model-eta-wrapper.js', baseline_sha256: digest(code),
    candidate_sha256: digest(next), replacements: [{ section: 'compcard-policy', before: 'const a = 1;', after: 'const a = 3;' }] };
  assert.equal(applyRotationOverlay(code, manifest), next);
  assert.throws(() => applyRotationOverlay(code + ' ', manifest), /baseline/);
  assert.throws(() => applyRotationOverlay(code, { ...manifest, candidate_sha256: '0'.repeat(64) }), /candidate/);
  assert.throws(() => applyRotationOverlay(code, { ...manifest, replacements: [{ ...manifest.replacements[0], section: 'other' }] }), /unapproved/);
  assert.throws(() => applyRotationOverlay(code, { ...manifest, replacements: [{ section: 'compcard-policy', before: 'const b = 2;', after: 'const b = 9;' }] }), /outside/);
});
test('release workflow requires exact main SHA and protected owner review, never broad deploy', () => {
  const text = readFileSync('.github/workflows/deploy-events-model-rotation-code-only.yml', 'utf8');
  assert.match(text, /inputs.approved_sha == github.sha/);
  assert.match(text, /environment: mmd-production-mutation/);
  assert.match(text, /needs: \[production-approval, contracts\]/);
  assert.match(text, /uses: .\/.github\/workflows\/admin-production-approval.yml/);
  assert.match(text, /group: .*deploy-events-worker-production/);
  assert.doesNotMatch(text, /wrangler.*deploy|environment.*bypass/);
});
test('safe-hold production manifest pins unchanged reviewed candidate with explicit limits', () => {
  const manifest = JSON.parse(readFileSync('release/events-model-rotation/overlay-manifest.json','utf8'));
  assert.equal(manifest.release_scope,'safe_hold_all_models_three_calendar_month_review');
  assert.equal(manifest.candidate_sha256,'85a851f8de481f70875076f356beefba140e896e592ea756915c00564f00b9a5');
  assert.equal(manifest.replacements.length,17);
  assert.match(manifest.operational_effect,/all model posts may pause/);
  assert.match(manifest.warning_delivery,/no verified owner/);
  const script=readFileSync('scripts/events-model-rotation-release.mjs','utf8');
  assert.match(script,/return testHistoryReviewCandidate\(candidate\)/);
  assert.match(script,/HYPE_PROMOTION_ENABLED/);
});

test('Compcard stop removes only the scheduler call and keeps both sibling jobs', async () => {
  const scheduler = [
    '// src/model-eta-wrapper.js',
    'async function scheduled(controller, env, ctx) {',
    '    const reconfirmJob = runModelReconfirmSweep(env);',
    '    const legacyJob = index_default.scheduled(controller, env, ctx);',
    '    const compcardJob = runCompcardDailyScheduled(env, controller);',
    '    const job = Promise.allSettled([reconfirmJob, legacyJob, compcardJob]);',
    '    if (ctx?.waitUntil) ctx.waitUntil(job); else await job;',
    '}',
  ].join('\n');
  const expected = scheduler.replace('    const compcardJob = runCompcardDailyScheduled(env, controller);\n', '')
    .replace('[reconfirmJob, legacyJob, compcardJob]', '[reconfirmJob, legacyJob]');
  const policy = { baseline_sha256: digest(scheduler), candidate_sha256: digest(expected) };
  const result = applyCompcardRetirement(scheduler, policy);
  assert.equal(result, expected);
  assert.throws(() => applyCompcardRetirement(' ' + scheduler, policy), /baseline/);
  assert.throws(() => applyCompcardRetirement(scheduler, { ...policy, candidate_sha256: '0'.repeat(64) }), /candidate/);
  const wrongModule = scheduler.replace('model-eta-wrapper.js', 'not-approved.js');
  assert.throws(() => applyCompcardRetirement(wrongModule, { ...policy, baseline_sha256: digest(wrongModule) }));
  const duplicate = scheduler + '\n' + scheduler;
  assert.throws(() => applyCompcardRetirement(duplicate, { ...policy, baseline_sha256: digest(duplicate) }), /ambiguous/);
  for (const waitUntil of [false, true]) {
    const hits = [];
    const scheduled = new Function('runModelReconfirmSweep', 'index_default', 'runCompcardDailyScheduled', result + '\nreturn scheduled;')(
      async () => { hits.push('reconfirm'); },
      { scheduled: async () => { hits.push('legacy'); } },
      async () => { hits.push('compcard'); },
    );
    let pending;
    await scheduled({}, { HYPE_COMPCARD_ENABLED: 'true' }, waitUntil ? { waitUntil: job => { pending = job; } } : undefined);
    if (waitUntil) { assert.ok(pending); await pending; }
    assert.deepEqual(hits, ['reconfirm', 'legacy']);
  }
});
test('protected dispatch selects the exact #3313 artifact, not the historical overlay', () => {
  assert.equal(COMPCARD_STOP.candidate_sha256, '61697db7077dec5962b965888e49c6830d5d1c063896d49108159243972e93bc');
  assert.equal(COMPCARD_STOP.expected_version, '88e741df-15bd-40ba-a4ce-f88a2735822b');
  const script = readFileSync('scripts/events-model-rotation-release.mjs', 'utf8');
  assert.match(script, /const manifest = COMPCARD_STOP;/);
  assert.match(script, /const candidate = applyCompcardRetirement\(await readModule/);
});
