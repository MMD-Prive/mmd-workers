import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { compose, composeEntry, composeGateway, composePage, editGateway, entryModule, gatewayModule, pageModule } from './compose.mjs';

const live = name => readFile(new URL('../kenji-next-lv/' + name, import.meta.url), 'utf8');
const base = new Map([
  [entryModule, await live(entryModule)],
  ['kenji-live-skin.mjs', await live('kenji-live-skin.mjs')],
  ['locale-fonts.mjs', 'export const fonts = "";'],
  ['member-locale.mjs', 'export const localeCss = ""; export const localeScript = () => "";'],
  ['kenji-discovery.mjs', 'export const discovery = async () => null;'],
]);
const next = composePage(base);
const load = async modules => {
  const dir = await mkdtemp(join(tmpdir(), 'kenji-locked-page-'));
  after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, text] of modules) await writeFile(join(dir, name), text);
  return import(pathToFileURL(join(dir, entryModule)).href);
};
const [before, candidate] = await Promise.all([load(base), load(next)]);
const url = 'https://mmdbkk.com/member/kenji';
const signedIn = () => new Request(url, { headers: { cookie: '__Host-mmd_liff_session=synthetic-test-session' } });
const member = (level, blocked = false) => ({
  identity_status: 'resolved',
  resolver_snapshot: { fail_closed: true, member_blocked: false, capability_state: { active: [level] } },
  membership: {
    level, member_blocked: blocked, public_service_access: true,
    private_visibility_envelope: level === 'private_standard' ? 'private' : 'none',
  },
});

const locked = [
  ['anonymous', new Request(url), { ok: false, status: 401 }, 401, '/member/liff?intent=status"'],
  ['no entitlement', signedIn(), { ok: false, status: 403, reason: 'no_entitlement' }, 403, 'view=account'],
  ['blocked member', signedIn(), { ok: true, payload: member('public', true) }, 403, 'view=account'],
  ['no session cookie', new Request(url), { ok: true, payload: member('public') }, 403, 'view=account'],
  ['member data unavailable', signedIn(), { ok: false, status: 503 }, 503, '/member/kenji"'],
];

for (const [name, request, truth, status, primary] of locked) {
  test(name + ': same status as before, styled page, no conversation', async () => {
    assert.equal((await before.lockedPage(request, truth)).status, status);
    const response = await candidate.lockedPage(request, truth);
    const html = await response.text();
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('x-mmd-kenji'), null);
    assert.match(html, /data-mmd-app="2027"/);
    assert.ok(html.match(/<a class="primary" href="[^"]+"/)[0].includes(primary));
    assert.doesNotMatch(html, /<script|<form|data-thread|client\.js|undefined/);
    assert.doesNotMatch(html, /ทีมงาน|เปอร์/);
  });
}

test('the policy allows only this stylesheet and the brand image and font host', async () => {
  const response = await candidate.lockedPage(new Request(url), { ok: false, status: 401 });
  const style = (await response.text()).match(/<style>([\s\S]*?)<\/style>/)[1];
  const policy = response.headers.get('content-security-policy');
  assert.ok(policy.includes("style-src 'sha256-" + createHash('sha256').update(style).digest('base64') + "'"));
  assert.match(policy, /^default-src 'none';/);
  assert.doesNotMatch(policy, /unsafe|script-src|connect-src/);
});

test('verified members keep an identical conversation page and assets', async () => {
  for (const level of ['public', 'private_standard']) {
    const truth = { ok: true, payload: member(level) };
    const [a, b] = await Promise.all([before.lockedPage(signedIn(), truth), candidate.lockedPage(signedIn(), truth)]);
    assert.equal(b.status, 200);
    assert.deepEqual([...b.headers], [...a.headers]);
    assert.equal(await b.text(), await a.text());
  }
  for (const path of ['/member/kenji/skin.css', '/member/kenji/client.js']) {
    assert.equal(await candidate.kenjiAsset(path).text(), await before.kenjiAsset(path).text());
  }
});

test('composition touches one module, adds one, and refuses a drifted baseline', () => {
  const changed = [...next.keys()].filter(name => next.get(name) !== base.get(name)).sort();
  assert.deepEqual(changed, [entryModule, pageModule].sort());
  assert.throws(() => composeEntry(base.get(entryModule) + '\n'), /drifted/);
  assert.throws(() => compose(new Map([...next, [gatewayModule, '']])), /already exists/);
  assert.throws(() => compose(base), /Missing guide-notification-entry/);
  assert.throws(() => composeGateway('changed bundle'), /drifted/);
});

// Excerpt of the live gateway bundle: the page handler and the member reader it calls.
const gatewayExcerpt = `
async function readMemberTruth2(request, env, purpose) {
  if (!env.MEMBER_PAGES_WORKER?.fetch) return { ok: false, status: 503, reason: "member_truth_binding_missing" };
  const headers = new Headers();
  if (purpose === "private-ad-close") headers.set("x-mmd-private-ad-close", "1");
  let response;
  try {
    response = await env.MEMBER_PAGES_WORKER.fetch(new Request("https://member-pages-worker.internal/", { method: "POST", headers, body: "{}" }));
  } catch {
    return { ok: false, status: 503, reason: "member_truth_unavailable" };
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    if (["member-home", "private-ad-close"].includes(purpose) && response.ok && payload?.ok === false && ["identity_unresolved", "no_entitlement"].includes(payload.status) && payload.failure_class === payload.status) return { ok: false, status: 403, reason: payload.status };
    return { ok: false, status: response.status === 401 ? 401 : 503, reason: payload?.error || "member_truth_unavailable" };
  }
  return { ok: true, payload };
}
async function handle(request, env) {
  if (isKenjiMemberPage(request)) return lockedPage(request,await readMemberTruth2(request,env));
}
return handle;`;

test('a verified visitor without entitlement gets the account page, while outages keep the retry page', async () => {
  const handler = (source, page) => new Function('lockedPage', 'isKenjiMemberPage', source)(page, () => true);
  const old = handler(gatewayExcerpt, before.lockedPage);
  const patched = handler(editGateway(gatewayExcerpt), candidate.lockedPage);
  const env = (body, status = 200) => ({ MEMBER_PAGES_WORKER: { fetch: async () => Response.json(body, { status }) } });
  const refusal = status => env({ ok: false, status, failure_class: status });
  for (const status of ['no_entitlement', 'identity_unresolved']) {
    assert.equal((await old(signedIn(), refusal(status))).status, 503);
    const response = await patched(signedIn(), refusal(status));
    assert.equal(response.status, 403);
    assert.match(await response.text(), /class="primary" href="[^"]*view=account"/);
  }
  for (const [upstream, status] of [[env({ ok: false }, 401), 401], [env({ ok: false }, 503), 503], [{}, 503]]) {
    assert.equal((await old(signedIn(), upstream)).status, status);
    assert.equal((await patched(signedIn(), upstream)).status, status);
  }
  const verified = env({ ok: true, ...member('public') });
  assert.equal(await (await patched(signedIn(), verified)).text(), await (await old(signedIn(), verified)).text());
});
