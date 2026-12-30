// Approves one membership against a candidate bundle and checks the LINE notice around it.
// No network, no real records.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { approve } from './admin-line-signup-approval-fixture-check.mjs';
import { memoryR2 } from '../shared/test/payment-memory-r2.mjs';

const ORIGIN = 'https://offline.invalid', PATH = '/internal/admin/work/line-notices', LINE = 'U' + 'a'.repeat(32), REF = 'pay-fixture-0001';

export async function checkLineNoticeCandidate(candidate) {
  const dir = mkdtempSync(join(tmpdir(), 'line-notices-')), network = globalThis.fetch, pushes = [], alerts = [];
  try {
    const file = join(dir, 'candidate.mjs');
    const name = base => candidate.match(new RegExp(`^(?:async )?function (${base}\\d*)\\(`, 'm'))[1];
    writeFileSync(file, candidate + `\ninit_payment_review_runtime();\nexport const checkedNotices = { page: ${name('isByYourRequestAdminPage')}, api: ${name('isByYourRequestAdminApi')}, admin: ${name('handleByYourRequestAdmin')}, review: handlePaymentReviewRequest, drain: ${name('drainApprovedJobLinkNotifications')} };\n`, { mode: 0o600 });
    let refuse = false;
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input?.url ?? input);
      if (url === 'https://api.line.me/v2/bot/profile/' + LINE) return new Response('{}');
      assert.equal(url, 'https://api.line.me/v2/bot/message/push', 'unexpected network request');
      pushes.push(JSON.parse(init.body));
      return new Response('{}', { status: refuse ? 400 : 200 });
    };
    const { checkedNotices: checked } = await import(pathToFileURL(file).href);
    assert.deepEqual([checked.page(PATH), checked.api(PATH, 'POST'), checked.api(PATH, 'DELETE'), checked.page(PATH + '/x')], [true, true, false, false]);

    const bucket = memoryR2();
    const rights = ref => [{ id: 'recRight000000001', fields: { payment_ref: ref, line_user_id: LINE, package_code: 'standard', access_status: 'active', member_status: 'active', expire_at: '2099-06-21T16:59:59.000Z' } }];
    const paid = ref => [{ id: 'recPaid0000000001', fields: { 'Payment Reference': ref, 'Payment Status': 'Paid', 'Verification Status': 'Verified' } }];
    const env = { AIRTABLE_API_KEY: 'offline-fixture', AIRTABLE_BASE_ID: 'app-test', LINE_SLIP_EVIDENCE: bucket, LINE_CHANNEL_ACCESS_TOKEN: 'offline-fixture',
      AUTH_SERVICE_ADMIN_TO_TELEGRAM: 'offline-fixture', TELEGRAM_CHAT_ID: '-1',
      TELEGRAM_ROUTER: { async fetch(request) { alerts.push(await request.json()); return Response.json({ ok: true, telegram: { ok: true } }); } },
      MEMBER_PAGES_MEMBER_WALLET: { async fetch() { return Response.json({ ok: true, points: { status: 'verified', active_points: 1250 } }); } },
      AIRTABLE_HTTP: { async fetch(request) {
        const url = new URL(request.url), [, field, ref] = /^\{(.+)\}="(.+)"$/.exec(url.searchParams.get('filterByFormula'));
        return Response.json({ records: field === 'payment_ref' ? rights(ref) : paid(ref) });
      } } };
    // The approval fixture has its own Airtable; only the two notice lookups go to this one.
    const review = (request, base, actor) => checked.review(request, { ...base, ...env, AIRTABLE_HTTP: { fetch: call => {
      const url = new URL(call.url);
      return url.searchParams.get('maxRecords') === '2' && /^\{(payment_ref|Payment Reference)\}="/.test(url.searchParams.get('filterByFormula') || '') && !url.searchParams.has('pageSize')
        ? env.AIRTABLE_HTTP.fetch(call) : base.AIRTABLE_HTTP.fetch(call);
    } } }, actor);
    const approved = async () => { const out = await approve(review, { on: true, ref: REF }); assert.equal(out.status, 200, JSON.stringify(out.body)); return out.body.membership_line_notice; };
    const owner = { id: 'per', role: 'owner' };
    const open = actor => checked.admin(new Request(ORIGIN + PATH), env, actor);
    let revision = 0;
    const send = async (body, actor = owner) => {
      const response = await checked.admin(new Request(ORIGIN + PATH, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ revision, ...body }) }), env, actor);
      const out = await response.json();
      revision = out.revision ?? revision;
      return { http: response.status, ...out };
    };

    assert.equal((await open(owner)).status, 200);
    assert.equal((await open(null)).status, 403);
    assert.deepEqual(await approved(), { status: 'off' }, 'nothing is sent before the owner switches it on');
    assert.deepEqual([pushes.length, bucket.objects.size], [0, 0]);

    assert.equal((await send({ action: 'set_qa', payment_ref: 'pay-qa-0001' }, { id: 'a', role: 'admin' })).http, 403);
    assert.equal((await send({ action: 'set_qa', payment_ref: 'pay-qa-0001' })).http, 200);
    assert.equal((await send({ action: 'set_mode', mode: 'live', received: true })).error, 'qa_test_required');
    assert.equal((await send({ action: 'test', payment_ref: 'pay-qa-0001', nonce: crypto.randomUUID() })).http, 200);
    assert.equal((await send({ action: 'set_mode', mode: 'live', received: true })).mode, 'live');
    assert.equal(pushes.length, 1);

    assert.equal((await approved()).status, 'sent');
    await approved();
    await checked.drain(env);
    assert.equal(pushes.length, 2, 'one approval sends one message');
    assert.equal(pushes[1].to, LINE);
    for (const part of ['Standard', '1,250', 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22']) assert.ok(pushes[1].messages[0].text.includes(part), part);
    assert.equal(alerts.length, 0);

    for (const key of [...bucket.objects.keys()]) if (!key.startsWith('membership-line-notice/v1/settings')) bucket.objects.delete(key);
    refuse = true;
    assert.equal((await approved()).status, 'failed');
    await checked.drain(env);
    assert.equal(alerts.length, 1, 'an admin is told once');
    assert.ok(JSON.stringify(alerts).includes(REF) && !JSON.stringify(alerts).includes(LINE));
  } finally {
    globalThis.fetch = network;
    rmSync(dir, { recursive: true, force: true });
  }
}
