import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BLOCKS, patch, manifest} from './apply-red-card-catalog-overlay.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const plan = JSON.parse(readFileSync(join(here, 'upload-plan.json'), 'utf8'));
const deployed = ['top', BLOCKS[0].before, 'middle', BLOCKS[1].before, 'bottom'].join('\n');

test('patches exactly the two reviewed blocks and refuses drift or a second run', () => {
  const out = patch(deployed);
  assert.equal(out, ['top', BLOCKS[0].after, 'middle', BLOCKS[1].after, 'bottom'].join('\n'));
  assert.throws(() => patch(out), /expected one deployed block/);
  assert.throws(() => patch(deployed + '\n' + BLOCKS[1].before), /expected one deployed block/);
});

test('Elite and MMD Member are never rewritten', () => {
  const elite = '  elite: Object.freeze({\n    amount_thb: 4990,\n    duration_days: 730,\n';
  assert.equal(patch(deployed + '\n' + elite).includes(elite), true);
});

test('the upload plan changes only the two manifest modules on top of the pinned baseline', () => {
  assert.match(plan.baseline.version, /^a58c8ed3-/);
  // Active deployment after the 0% smoke test was reverted (a58c8ed3 at 100%); f3ce1b6e is the earlier one.
  assert.equal(plan.baseline.deployment, 'b5fe09f0-051e-4bca-a19c-9df02269eaa8');
  assert.equal(plan.main_module, 'model-console-live-entrypoint.js');
  const after = new Map(manifest.modules.map(m => [m.name, m.after_sha256]));
  const before = new Map(manifest.modules.map(m => [m.name, m.before_sha256]));
  assert.equal(plan.candidate_modules.length, plan.baseline.modules.length);
  let changed = 0;
  plan.candidate_modules.forEach((m, i) => {
    const base = plan.baseline.modules[i];
    assert.equal(m.name, base.name);
    if (after.has(m.name)) { changed++; assert.equal(base.sha256, before.get(m.name)); assert.equal(m.sha256, after.get(m.name)); }
    else assert.equal(m.sha256, base.sha256);
  });
  assert.equal(changed, 2);
  assert.deepEqual(plan.baseline.allowed_latest_versions, ['fc454bf2-b673-4978-ba0b-bc15e3a8a4ef']);
});
