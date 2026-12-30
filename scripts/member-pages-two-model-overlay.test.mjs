import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { withPairMarker } from '../shared/paired-job.mjs';
import { CANDIDATE_SHA256 as CHOOSE_ONCE_SHA256 } from './member-pages-choose-once-overlay.mjs';
import { applyTwoModels, buildPart, pairedJobHelper, PARTS } from './member-pages-two-model-overlay.mjs';
import { main } from './member-pages-two-model-release.mjs';

// The functions of the active version that the edits touch, reviewed 2026-12-24.
const live = JSON.parse(readFileSync(new URL('./fixtures/member-pages-two-model-live-20261224.json', import.meta.url), 'utf8'));
const pick = (code, name) => [...code.matchAll(new RegExp(`^(?:export )?(?:async )?function ${name}\\d*\\([\\s\\S]*?\\n\\}$`, 'gm'))].map(m => m[0].replace('export ', ''));

const first = { session_id: 'sess_a', model_name: 'Mira', notes: withPairMarker('', { second: { session_id: 'sess_a_m2', model_name: 'Niko' } }) };
const second = { session_id: 'sess_a_m2', model_name: 'Niko', 'Canonical Model': ['recAAAAAAAAAAAAAA'], notes: withPairMarker('', { first: { session_id: 'sess_a' } }) };

test('every part is pinned, edited once and refuses anything else', () => {
  assert.equal(PARTS['model-console-live-entrypoint.js'].known[0].live, CHOOSE_ONCE_SHA256);
  assert.deepEqual(Object.keys(live), Object.keys(PARTS));
  for (const [name, { known }] of Object.entries(PARTS)) {
    for (const row of known) for (const value of Object.values(row)) assert.match(value, /^[a-f0-9]{64}$/);
    const done = applyTwoModels(live[name].join('\n'), name);
    assert.throws(() => applyTwoModels(done, name), /already present/);
    assert.throws(() => applyTwoModels('', name), /unexpected number of places/);
    assert.throws(() => buildPart(name, Buffer.from('other')), /changed/);
  }
  assert.throws(() => applyTwoModels('', 'other.mjs'), /unreviewed part/);
});

test('names: both for a two-model job, unchanged for an ordinary one', () => {
  let checked = 0;
  for (const name of Object.keys(PARTS)) for (const line of applyTwoModels(live[name].join('\n'), name).match(/^ +const (?:model|modelName) = .*pairedJob\..*$/gm) || []) {
    const run = fields => new Function('fields', `${pairedJobHelper()}
      const firstNonEmpty = (...v) => v.find(Boolean) || null, firstNonEmpty2 = firstNonEmpty, clean = (v, n) => String(v ?? '').trim().slice(0, n);
      ${line.replace(/clean\d+/g, 'clean')}\n return ${line.match(/const (\w+)/)[1]};`)(fields);
    assert.deepEqual([run(first), run({ session_id: 'sess_b', model_name: 'Teo' }), run({ session_id: 'sess_c' })], ['Mira + Niko', 'Teo', null]);
    checked++;
  }
  assert.equal(checked, 8);
});

test('travel: the second row needs no customer, any other row without one is still refused', async () => {
  let checked = 0;
  for (const name of Object.keys(PARTS)) for (const code of pick(applyTwoModels(live[name].join('\n'), name), 'travelBinding')) {
    const bind = new Function(`${pairedJobHelper()}
      const ref = v => String(v || ''), ref2 = ref, travelError = code => Error(code), travelError2 = travelError, notificationDigest = async v => v, notificationDigest2 = notificationDigest;
      return (${code});`)();
    assert.match(await bind({ id: 'rec2', fields: second }), /sess_a_m2/);
    await assert.rejects(bind({ id: 'rec2', fields: { ...second, notes: '' } }), /travel_customer_unlinked/);
    checked++;
  }
  assert.equal(checked, 4);
});

test('does not run without the flag or a reviewed version', async () => {
  await assert.rejects(main([]));
  await assert.rejects(main(['--execute-approved'], {}));
});
