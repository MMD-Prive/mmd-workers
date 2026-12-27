// Runs the Partner notice against an in-memory Airtable and Telegram before upload.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PRICING = '[MMD SERVICE PRICING v1] {"version":1,"client_base_amount_thb":59000,"model_base_payout_thb":35000,"model_total_payout_thb":35000}';
const SESSION_FIELDS = (system) => ({
  fldLTq2kZbyRv22IA: 'sess_fixture', fldMvnQ0BzDfHUYjT: 'Fixture Client - SVIP -', flddVz6eoWRHrzIQr: 'Fixture Model',
  fldpnqoIsUMfN7y3c: '2026-12-20', fldBeG0FkWwa8kgnp: '2026-12-20T12:30:00.000Z', fldiDSz0wW9Ct9I3P: '2026-12-20T14:30:00.000Z',
  fldIiRpaxoafjTkFt: 'Fixture Hotel', fld0jkscGAtyX7i2J: 'partner_fixture',
  fldxyZ7S3tjF8chGR: JSON.stringify({ partner_record_id: 'recPARTNER0000001' }),
  fldfqNBNKkmQdr6Fp: JSON.stringify({ contract: 'partner_agreement_v1', system, commission_percent: 10 }),
  fldEcDkF7CH9VixWM: PRICING,
});
const PARTNER_FIELDS = {
  fldXb55aiAjNPOUWc: 'partner_fixture', fldpJWfASq7PfkMgC: 'Fixture Partner', fldajmg66pf2ifGPu: 'active',
  fldwRzdtIoPbHKr7n: 'recognized', fldi6XKGQAWUEdr3A: '123456789', fldOPxUvKgAVW5a2M: 'verified',
};

async function scenario(notify, system) {
  const sent = [], patches = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (init.method === 'PATCH') { patches.push(JSON.parse(init.body).fields); return Response.json({ id: 'recSESSION0000001', fields: {} }); }
    if (url.includes('/tbl1ksDlsTiiGEHWe/')) return Response.json({ id: 'recPARTNER0000001', fields: PARTNER_FIELDS });
    return Response.json({ records: [{ id: 'recSESSION0000001', fields: SESSION_FIELDS(system) }] });
  };
  try {
    const result = await notify({
      AIRTABLE_BASE_ID: 'appFIXTURE0000001', AIRTABLE_API_KEY: 'fixture', AUTH_SERVICE_PAYMENTS_TO_TELEGRAM: 'fixture',
      TELEGRAM_WORKER: { async fetch(request) {
        sent.push(await request.json());
        return Response.json({ ok: true, telegram: { ok: true, result: { message_id: 99 } } });
      } },
    }, { session_id: 'sess_fixture', stage: 'deposit' });
    return { result, sent, patches };
  } finally { globalThis.fetch = realFetch; }
}

export async function runNotifyScenarios(notify) {
  const bridge = await scenario(notify, 'bridge');
  assert.equal(bridge.result.sent, true, 'Bridge notice was not sent');
  const text = bridge.sent.at(-1).text;
  assert.match(text, /Model rate:<\/b> 35,000 THB/);
  assert.ok(!text.includes('59,000') && !text.includes('59000'), 'customer amount leaked');
  assert.ok(text.includes('Fixture Model') && text.includes('Fixture Hotel'));
  assert.equal(bridge.sent.at(-1).reply_markup.inline_keyboard.length, 3);
  const co = await scenario(notify, 'co_partner');
  assert.equal(co.result.sent, true);
  assert.ok(!co.sent.at(-1).text.includes('Model rate'));
  assert.notEqual(co.sent.at(-1).text.split('\n').at(-1), text.split('\n').at(-1), 'closing line must differ for Bridge');
  const other = await scenario(notify, 'referral');
  assert.equal(other.result.skipped, true);
  assert.equal(other.sent.length, 0);
}

export async function checkCandidate(candidate, exportLine = '\nexport { notifyPartnerJobAfterOfficialVerify };\n') {
  const dir = mkdtempSync(join(tmpdir(), 'partner-bridge-'));
  try {
    const file = join(dir, 'module.mjs');
    writeFileSync(file, candidate.replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject {}') + exportLine, { mode: 0o600 });
    const { notifyPartnerJobAfterOfficialVerify } = await import(pathToFileURL(file).href);
    await runNotifyScenarios(notifyPartnerJobAfterOfficialVerify);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
