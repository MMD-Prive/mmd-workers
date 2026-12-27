// Loads the candidate Payments module offline and checks the Red Card values before upload.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function assertRedCard365({ PUBLIC_MEMBERSHIP_CATALOG: catalog, TERM_DAYS: terms, PACKAGE_POLICY: policy, RED_CARD_365_FROM: from }) {
  assert.equal(catalog.red_card.duration_days, 365);
  assert.equal(catalog.red_card.amount_thb, 11499);
  assert.equal(catalog.elite.duration_days, 730, 'Elite must stay two years');
  assert.equal(catalog.mmd_member.duration_days, 365);
  assert.equal(terms.red_card, 365);
  assert.equal(terms.elite, 730);
  assert.equal(terms.premium, 730);
  assert.equal(policy.red_card.years, 1);
  assert.equal(policy.red_card.days, 365);
  assert.equal(policy.elite.years, 2);
  assert.equal(policy.premium.years, 2);
  assert.equal(from, '2026-12-17T00:00:00+07:00');
}

export async function checkCandidate(candidate) {
  const exportLine = '\nexport { PUBLIC_MEMBERSHIP_CATALOG, TERM_DAYS, PACKAGE_POLICY, RED_CARD_365_FROM };\n';
  const dir = mkdtempSync(join(tmpdir(), 'red-card-365-'));
  try {
    const file = join(dir, 'module.mjs');
    writeFileSync(file, candidate.replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject {}') + exportLine, { mode: 0o600 });
    assertRedCard365(await import(pathToFileURL(file).href));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
