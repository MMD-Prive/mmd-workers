// Runs the arrival time reader of a candidate bundle against made-up records. No network, no real data.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function checkEtaReader(code, { copy = '', reports = true, directory } = {}) {
  const own = directory ? null : mkdtempSync(join(tmpdir(), 'eta-reader-')), network = globalThis.fetch;
  try {
    const file = join(directory || own, `eta-candidate${copy}.mjs`);
    const binding = reports ? code.slice(code.indexOf(`async function resolveTravelEta${copy}(`)).match(/^async function (travelBinding\d*)\(/m)[1] : 'null';
    writeFileSync(file, `${code}\nexport const checkedEta = { resolve: resolveTravelEta${copy}, binding: ${binding} };\n`);
    globalThis.fetch = () => { throw new Error('unexpected network request'); };
    const { checkedEta: { resolve, binding: bindingOf } } = await import(pathToFileURL(file).href);
    const now = Date.parse('2026-12-24T05:00:00.000Z'), at = ms => new Date(now + ms).toISOString();
    let asked = 0, stored = null;
    const env = { AIRTABLE_BASE_ID: 'app', AIRTABLE_API_KEY: 'offline', AIRTABLE_HTTP: { fetch: async () => { asked++; throw new Error('no Airtable read expected'); } },
      PRIVATE_MODEL_MEDIA: { put() {}, head() {}, delete() {}, get: async () => { if (stored === 'broken') throw new Error('timeout'); return stored && { size: 1, etag: 'e', json: async () => stored }; } } };
    const base = { session_id: 'sess_FIXTURE', model_session_state: 'en_route', session_state: 'en_route', location_name: 'Agreed lobby',
      'Canonical Model': ['recFixtureModel01'], member_id: ['recFixtureMember1'], line_user_id: 'U' + 'a'.repeat(32) };
    const read = fields => resolve(env, { id: 'rec1', fields: { ...base, ...fields } }, now);
    const saved = { model_eta_minutes: 20, model_eta_updated_at: at(-60_000) };
    assert.equal((await read({})).status, 'missing');
    assert.equal((await read({ model_eta_minutes: 20 })).status, 'unavailable');
    assert.equal((await read({ ...saved, model_session_state: 'arrived', session_state: 'arrived' })).status, 'inactive');
    const eta = await read(saved);
    assert.deepEqual([eta.status, eta.arrival_at, eta.updated_at], ['active', at(19 * 60_000), at(-60_000)]);
    if (reports) {
      const report = { report_id: 'r1', current_place: 'Other lobby', transport_mode: 'grab_taxi', eta_minutes: 20, agreed_location: 'Agreed lobby', binding: await bindingOf({ id: 'rec1', fields: base }) };
      stored = { version: 1, revision: 1, entries: {}, location_reports: [{ ...report, reported_at: at(-60_000) }] };
      assert.equal((await read(saved)).location_report.current_place, 'Other lobby');
      stored.location_reports[0].reported_at = at(0);
      assert.equal((await read(saved)).location_report, undefined, 'a report whose time was refused must not show');
      stored = 'broken';
      assert.equal((await read(saved)).status, 'unavailable');
    }
    assert.equal(asked, 0, 'the reader must not look up Jobs');
  } finally {
    globalThis.fetch = network;
    if (own) rmSync(own, { recursive: true, force: true });
  }
}
