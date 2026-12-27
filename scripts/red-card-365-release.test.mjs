import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, overlay, replaceBlocks, RED_CARD_365_FROM } from './red-card-365-overlay.mjs';
import { assertRedCard365 } from './red-card-365-fixture-check.mjs';
import { TARGET } from './red-card-365-release.mjs';
import { RED_CARD_365_FROM as SOURCE_FROM } from '../payments-worker/reviewed-membership-write-through.js';
import { PUBLIC_MEMBERSHIP_CATALOG } from '../shared/payment-intelligence.mjs';

test('pins the reviewed active payments version and rollback target', () => {
  assert.equal(TARGET.version, '3f7af9ae-10f2-4009-b76f-4c4487fc2d0b');
  assert.equal(TARGET.deployment, '5e6cfd1f-ebea-491e-bb10-10658d874598');
  assert.match(TARGET.live, /^[0-9a-f]{64}$/);
  assert.match(TARGET.candidate, /^[0-9a-f]{64}$/);
  assert.notEqual(TARGET.live, TARGET.candidate);
});

test('the overlay cut-over equals the instant on main and the catalog on main is 365 days', () => {
  assert.equal(RED_CARD_365_FROM, SOURCE_FROM);
  assert.equal(PUBLIC_MEMBERSHIP_CATALOG.red_card.duration_days, 365);
  assert.equal(PUBLIC_MEMBERSHIP_CATALOG.elite.duration_days, 730);
});

const deployed = ['top', ...BLOCKS.flatMap(block => block.before), 'bottom'];

test('overlay changes exactly the reviewed blocks and refuses drift or a second run', () => {
  const after = overlay(deployed.join('\n')).split('\n');
  assert.equal(after[0], 'top');
  assert.equal(after.at(-1), 'bottom');
  assert.equal(after.slice(1, -1).join('\n'), BLOCKS.flatMap(block => block.after).join('\n'));
  assert.throws(() => overlay(after.join('\n')), /expected one deployed block/);
  assert.throws(() => replaceBlocks(deployed.join('\n') + '\n' + BLOCKS[0].before[0]), /expected one deployed block/);
});

test('Elite stays at 730 days: only the Red Card duration line is rewritten', () => {
  const code = ['    duration_days: 730,', ...deployed.slice(1, -1)].join('\n');
  const out = overlay(code).split('\n');
  assert.equal(out[0], '    duration_days: 730,');
  assert.ok(out.includes('    amount_thb: 11499,'));
  assert.equal(out.filter(line => line === '    duration_days: 365,').length, 1);
});

test('the rewritten settlement lines keep the same rules as main', () => {
  const settlement = BLOCKS.find(block => block.name === 'settlement term').after.join('\n');
  assert.match(settlement, /soldAsTwoYears = packageCode === "red_card" && !\(Date\.parse\(paidAt \|\| verifiedAt\) >= Date\.parse\(RED_CARD_365_FROM\)\)/);
  assert.match(settlement, /termDays \* 864e5/);
  assert.match(settlement, /soldAsTwoYears \? 2 : policy\.years/);
});

test('the release-time check accepts the reviewed values and rejects a 730 day Red Card', () => {
  const good = {
    PUBLIC_MEMBERSHIP_CATALOG: { red_card: { duration_days: 365, amount_thb: 11499 }, elite: { duration_days: 730 }, mmd_member: { duration_days: 365 } },
    TERM_DAYS: { red_card: 365, elite: 730, premium: 730 },
    PACKAGE_POLICY: { red_card: { years: 1, days: 365 }, elite: { years: 2 }, premium: { years: 2 } },
    RED_CARD_365_FROM,
  };
  assertRedCard365(good);
  assert.throws(() => assertRedCard365({ ...good, TERM_DAYS: { ...good.TERM_DAYS, red_card: 730 } }));
  assert.throws(() => assertRedCard365({ ...good, PUBLIC_MEMBERSHIP_CATALOG: { ...good.PUBLIC_MEMBERSHIP_CATALOG, red_card: { duration_days: 730, amount_thb: 11499 } } }));
});
