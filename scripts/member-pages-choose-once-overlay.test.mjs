import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { soloReviewer } from './admin-production-approval.mjs';
import { applyChooseOnce, buildCandidate, LIVE_SHA256, MODULE_EDITS, patchClient } from './member-pages-choose-once-overlay.mjs';
import { main, V657_VERSION, V657_DEPLOYMENT } from './member-pages-choose-once-release.mjs';
import { BASE_DEPLOYMENT, BASE_VERSION, CANDIDATE_SHA256 as URGENT_SHA256 } from './member-pages-line-urgent-release.mjs';

// The page script of the active module, reviewed 2026-12-24.
const live = readFileSync(new URL('./fixtures/member-pages-choose-once-live-20261224.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const client = patchClient(live);
const READ = `  const stateValue = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  const state = new URLSearchParams(stateValue.includes("?") ? stateValue.slice(stateValue.indexOf("?") + 1) : stateValue);
  const read = (key) => url.searchParams.has(key) ? url.searchParams.get(key) : state.get(key) || "";
`;
const moduleText = 'var LIFF_SIGNUP22_ENTRIES = { signup: "signup22", renew: "renew22", status: "status22" };\n'
  + MODULE_EDITS[0][1] + READ + MODULE_EDITS[1][1] + '}\n' + MODULE_EDITS[2][1] + 'var LIFF_SIGNUP22_CLIENT = ' + JSON.stringify(live) + ';\n';

test('refuses any other active module and a second run', () => {
  assert.throws(() => buildCandidate(Buffer.from('other')), /active module changed/);
  assert.throws(() => applyChooseOnce(applyChooseOnce(moduleText)), /already applied/);
  assert.throws(() => applyChooseOnce(moduleText + MODULE_EDITS[0][1]), /expected one place/);
});

test('the release follows the urgent LINE release and refuses the version before it', async () => {
  assert.equal(LIVE_SHA256, URGENT_SHA256);
  await assert.rejects(main([]));
  const sha = 'a'.repeat(40);
  const env = { CLOUDFLARE_ACCOUNT_ID: 'b176eda1172b741fd2e58904cc9d77c5', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
    GITHUB_REPOSITORY: 'MMD-Prive/mmd-workers', GITHUB_REPOSITORY_ID: '1121397236', GITHUB_ACTOR: soloReviewer.login, GITHUB_ACTOR_ID: String(soloReviewer.id),
    GITHUB_TRIGGERING_ACTOR: soloReviewer.login, GITHUB_RUN_ATTEMPT: '1', GITHUB_RUN_ID: '1', GITHUB_SHA: sha, APPROVED_SHA: sha, GH_TOKEN: 'fixture',
    PRODUCTION_APPROVED: 'true', APPROVAL_REF: 'fixture', PRODUCTION_ENVIRONMENT_NAME: 'member-pages-code-only-owner' };
  await assert.rejects(main(['--execute-approved'], { ...env, EXPECTED_VERSION: V657_VERSION, EXPECTED_DEPLOYMENT: BASE_DEPLOYMENT }), /v657 deployment mismatch/);
  await assert.rejects(main(['--execute-approved'], { ...env, EXPECTED_VERSION: BASE_VERSION, EXPECTED_DEPLOYMENT: V657_DEPLOYMENT }), /v657 deployment mismatch/);
  await assert.rejects(main(['--execute-approved'], { ...env, EXPECTED_VERSION: BASE_VERSION, EXPECTED_DEPLOYMENT: BASE_DEPLOYMENT }), /release the urgent LINE work first/);
});

const patched = applyChooseOnce(moduleText);
const router = vm.runInNewContext('(' + '(() => {' + patched.slice(0, patched.indexOf(MODULE_EDITS[2][2])) + 'return liffSignup22Params;})' + ')()', { URL, URLSearchParams });
const back = target => 'intent=status&return_to=' + encodeURIComponent(target);
const route = query => { const r = router(new URL('https://mmdbkk.com/member/liff?' + query)); return [r.intent, r.view, r.chosen || ''].join(' '); };

test('a package picked on the website reaches the light signup page', () => {
  for (const [query, expected] of [
    ['intent=signup&view=signup&world=private&package=premium', 'signup signup22 premium'],
    ['intent=signup&view=signup22&package=elite', 'signup signup22 elite'],
    ['intent=signup&world=public', 'signup signup22 '],
    ['intent=signup&package=red_card', 'signup signup22 '],
    ['intent=signup&package=__proto__', 'signup signup22 '],
    [back('/pay/membership?package=elite'), 'signup signup22 elite'],
    [back('/pay/membership?package=mmd_member'), 'signup signup22 mmd_member'],
    ['liff.state=' + encodeURIComponent('/?intent=signup&view=signup&package=standard'), 'signup signup22 standard'],
    ['liff.state=' + encodeURIComponent('/?' + back('/pay/membership?package=elite')), 'signup signup22 elite'],
    ['intent=signup&view=signup&package=premium&code=x&state=y', 'signup signup22 premium'],
    ['intent=renew&view=package&world=private', 'renew renew22 '],
    ['intent=renew&package=premium', 'renew renew22 '],
  ]) assert.equal(route(query), expected, query);
});

test('every other link keeps the page it has today', () => {
  for (const [query, expected] of [
    ['intent=status', 'status  '], ['intent=status&view=status22', 'status status22 '],
    [back('/pay/membership?package=red_card'), 'status  '], [back('/pay/membership?package=premium'), 'status  '],
    [back('https://other.example/pay/membership?package=elite'), 'status  '], [back('//other.example/pay/membership?package=elite'), 'status  '],
    [back('/my-mmd/kenji'), 'status  '], [back('/pay/membership?package=elite') + '&campaign=double_moment', 'status  '],
    ['intent=signup&promo_code=A', 'signup  '], ['intent=signup&code=A', 'signup  '], ['intent=signup&campaign=a', 'signup  '],
    ['intent=signup&lang=en', 'signup  '], ['intent=signup&view=other', 'signup other '], ['intent=constructor', 'constructor  '],
  ]) assert.equal(route(query), expected, query);
});

const PACKAGES = [{ package_code: 'mmd_member', amount_thb: 690, duration_days: 365 }, { package_code: 'elite', amount_thb: 4990, duration_days: 730 }];
async function open({ chosen = '', saved, query = '', packages = PACKAGES, start = { member_resolved: false, signup_checkout_allowed: true }, press } = {}) {
  const node = () => ({ isConnected: true, dataset: {}, children: [], className: '', textContent: '', classList: { toggle() {} }, setAttribute() {}, remove() {},
    append(...n) { this.children.push(...n); }, replaceChildren(...n) { this.children = n; }, querySelectorAll() { return []; }, querySelector() { return node(); } });
  const named = new Map(), calls = [], store = new Map(saved ? [['mmd-signup22-selection', saved]] : []);
  let run;
  const location = { href: 'https://mmdbkk.com/member/liff?intent=signup' + query, assign: to => calls.push(['go', to]) };
  const document = { addEventListener: (_name, fn) => { run = fn; }, createElement: node, querySelector: key => named.get(key) || named.set(key, node()).get(key) };
  const fetch = async (url, init = {}) => {
    calls.push([url, init.body && JSON.parse(init.body)]);
    const body = url === 'catalog' ? { ok: true, packages } : url === 'start' ? { ok: true, data: start }
      : url === 'private' ? { ok: true, packages: [{ package_code: 'standard', amount_thb: 1199, duration_days: 365 }, { package_code: 'premium', amount_thb: 2999, duration_days: 730 }] }
      : { ok: false };
    return Response.json(body, { status: body.ok ? 200 : 409 });
  };
  const window = { location, liff: { init: async () => {}, isLoggedIn: () => true, isInClient: () => true, getIDToken: () => 'token' },
    __SIGNUP22__: { mode: 'signup', chosen, liffId: 'x', startEndpoint: 'start', catalogEndpoint: 'catalog', privateCatalogEndpoint: 'private', scenes: Array.from({ length: 22 }, () => ['a', 'b', 'l', 't', 'h']) } };
  vm.runInNewContext(client, { window, document, location, fetch, sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    URL, URLSearchParams, Response, AbortController, AbortSignal, setTimeout, clearTimeout, Intl, console });
  run();
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  await settle();
  const buttons = () => named.get('#signup-plans').children.filter(n => n.onclick);
  if (press) { buttons().find(b => b.textContent.startsWith(press)).onclick(); await settle(); }
  const text = n => [n.textContent, ...n.children.map(text)].join(' ');
  return { calls, buttons: buttons().map(b => b.textContent), text: text(named.get('#signup-plans')) };
}

test('the chosen package goes straight to one payment button with the server price', async () => {
  for (const [chosen, price] of [['mmd_member', '฿690'], ['elite', '฿4,990'], ['standard', '฿1,199'], ['premium', '฿2,999']]) {
    const page = await open({ chosen });
    assert.equal(page.buttons.filter(b => b === 'ไปชำระเงิน ' + price).length, 1, chosen);
    assert.ok(page.buttons.includes('เปลี่ยนแพ็กเกจ'));
    assert.equal(page.calls.filter(([url]) => url === 'catalog').length, 1, 'prices are read once');
    assert.ok(!page.calls.some(([url]) => /purchase|payment|package/.test(url)), 'nothing is ordered before the press');
  }
});

test('payment sends the chosen package only after the press', async () => {
  const page = await open({ chosen: 'elite', press: 'ไปชำระเงิน' });
  assert.deepEqual(page.calls.filter(([url]) => /purchase/.test(url)).map(([, body]) => ({ ...body })), [{ package_code: 'elite', expected_amount_thb: 4990 }]);
});

test('no payment for a member, a refused account or a package that is not sold', async () => {
  for (const options of [{ start: { member_resolved: true } }, { start: { member_resolved: false, signup_checkout_allowed: false } }, { packages: PACKAGES.slice(0, 1) }]) {
    const page = await open({ chosen: 'elite', ...options });
    assert.ok(!page.buttons.some(b => b.startsWith('ไปชำระเงิน')), JSON.stringify(options));
  }
});

test('without a choice the customer picks, and a choice changed before LINE login wins', async () => {
  const pick = await open();
  assert.ok(!pick.calls.some(([url]) => url === 'start'));
  assert.match(pick.text, /MMD Member.*฿690.*Elite.*฿4,990/);
  assert.match((await open({ chosen: 'elite', saved: 'mmd_member', query: '&code=x' })).text, /฿690/);
  assert.match((await open({ chosen: 'elite', saved: 'mmd_member' })).text, /฿4,990/);
});
