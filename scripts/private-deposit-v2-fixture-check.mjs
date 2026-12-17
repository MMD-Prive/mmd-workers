// Runs the candidate Payments handler against an in-memory Airtable before upload.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
function environment() {
  const kv = new Map();
  return {
    AIRTABLE_BASE_ID: 'appsV1ILPRfIjkaYg', AIRTABLE_API_KEY: 'fixture',
    AIRTABLE_TABLE_SESSIONS: 'tblC98mKWbzmPuNzX', AIRTABLE_TABLE_PAYMENTS: 'tblWGGJJOx5eBvBZJ',
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'fixture-service', PAYMENT_CONFIRMATION_SIGNING_SECRET: 'fixture-signing',
    PAY_TOKEN_TTL_SECONDS: '3600', WEB_BASE_URL: 'https://mmdbkk.com',
    PAY_SESSIONS_KV: { async put(k, v) { kv.set(k, v); }, async get(k) { return kv.get(k) || null; } },
    AIRTABLE_HTTP: { async fetch(request) {
      if (request.method === 'GET') return json({ records: [] });
      const body = await request.clone().json();
      return json({ records: [{ id: 'recFixture', fields: body.records[0].fields }] });
    } },
  };
}

export async function checkPayments(candidate, exportLine = '\nexport { handleCanonicalConfirmLink };\n') {
  const dir = mkdtempSync(join(tmpdir(), 'private-deposit-'));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('fixture check must stay offline'); };
  try {
    const file = join(dir, 'module.mjs');
    writeFileSync(file, candidate.replace('import { DurableObject } from "cloudflare:workers";',
      'class DurableObject {}') + exportLine, { mode: 0o600 });
    const { handleCanonicalConfirmLink } = await import(pathToFileURL(file).href);
    // Full 10,500 less 2,000 = net 8,500 at 30%, rounded up in 500 baht steps.
    for (const [policy, basis, due] of [['private_model_v2', 8500, 3000], ['private_model_v1', 10500, 3500]]) {
      const link = deposit_amount_thb => handleCanonicalConfirmLink(new Request('https://sigil.mmdbkk.com/v1/confirm/link', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Internal-Token': 'fixture-service' },
        body: JSON.stringify({ session_id: 'sess_' + policy, payment_ref: 'pay_' + policy, client_name: 'Client',
          model_name: 'Model', job_type: 'companion', job_date: '2026-09-29', start_time: '20:00', end_time: '22:00',
          location_name: 'Bangkok', amount_thb: 8500, original_amount_thb: 10500, pricing_adjustment: 'discount',
          discount_kind: 'discount', payment_type: 'deposit', deposit_policy: policy, deposit_percent: 30,
          deposit_amount_thb }),
      }), environment());
      const response = await link(due);
      assert.equal(response.status, 200, policy + ' link failed');
      const price = (await response.json()).pricing_breakdown;
      assert.deepEqual([price.deposit_policy, price.deposit_basis_thb, price.deposit_due_thb], [policy, basis, due]);
      assert.equal((await link(due + 500)).status, 400, policy + ' accepted a wrong deposit');
    }
  } finally {
    globalThis.fetch = realFetch;
    rmSync(dir, { recursive: true, force: true });
  }
}
