import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { runInNewContext } from 'node:vm';
import { entryTopicReply } from '../../member-dashboard-chat-worker/src/kenji-entry-topics.mjs';
import { KENJI_NEXT_ACTION_ROUTES as routes } from '../../member-dashboard-chat-worker/src/kenji-line-next-action.mjs';
import { SALES_ROUTES } from '../../member-dashboard-chat-worker/src/kenji-sales-reply-v2-policy.mjs';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(id, context, next) {
    if (id === 'cloudflare:workers') return {url: 'data:text/javascript,export class WorkerEntrypoint {};export class DurableObject {}', shortCircuit: true};
    return next(id, context);
  }`));
const {default: worker} = await import('../src/model-console-live-entrypoint.js');
const endpoint = 'https://mmdbkk.com/member/liff';
const booking = new URL(entryTopicReply('model_request_booking').text.match(/https:\/\/\S+/)[0]);
const privateSignup = new URL(routes.privateMembershipSignup);

async function render(href) {
  const res = await worker.fetch(new Request(href), {LINE_LIFF_ID: '2010862595-yT4DCEMc'}, {});
  assert.equal(res.status, 200);
  return res.text();
}

// Exercise the configured Worker's rendered boot function. LINE, profile reads
// and the browser history boundary are local doubles, with no real credentials.
async function boot(html, {session, signedIn}) {
  const calls = [];
  const config = JSON.parse(html.match(/const CONFIG = (.*);/)[1]);
  const code = html.slice(html.indexOf('async function boot('), html.indexOf('careButton.addEventListener', html.indexOf('async function boot(')));
  const afterProfileReady = html.match(/profileReady = true;\s*(if \(\/\^\[a-f0-9\]\{64\}\$\/\.test\(currentMemberRef\)\) \{ window\.location\.replace\([^;]+; return; \})/);
  const window = {location: {href: endpoint, replace: path => calls.push(['return', path])},
    liff: {init: async () => {}, isInClient: () => true, isLoggedIn: () => signedIn,
      getIDToken: () => 'fixture', login: ({redirectUri}) => calls.push(['login', redirectUri])}};
  const context = {CONFIG: config, window, customerLoading: {waitFor: fn => fn()},
    signupLineEntry: null, hydrateMemberHome() {}, readSignupCatalog() {},
    show: message => assert.fail(message),
    call: async () => { calls.push(['start']); session = true; return {member_resolved: true}; },
    readProfile: async () => {
      if (!session) return null;
      if (afterProfileReady) runInNewContext('(function(){' + afterProfileReady[1] + '})()',
        {currentMemberRef: 'a'.repeat(64), window});
      return {member_binding: 'a'.repeat(64)};
    }};
  await runInNewContext(code + '\nboot()', context);
  return calls;
}

for (const [name, query, destination] of [
  ['Kenji Booking', booking.search, '/booking'],
  ['SĪGIL Booking', '?intent=status&return_to=%2Fsigil%2Fbooking', '/sigil/booking'],
  ['Private signup', privateSignup.search, null],
]) {
  for (const fresh of [false, true]) test(name + (fresh ? ' with fresh LINE login' : ' with existing member session'), async () => {
    const nested = endpoint + '?' + new URLSearchParams({'liff.state': '/' + query});
    let html = await render(nested);
    if (fresh) {
      const login = await boot(html, {session: false, signedIn: false});
      assert.deepEqual(login, [['login', endpoint + query]]);
      html = await render(login[0][1]);
    }
    const calls = await boot(html, {session: !fresh, signedIn: fresh});
    assert.deepEqual(calls, [...(fresh ? [['start']] : []), ...(destination ? [['return', destination]] : [])]);
    if (!destination) {
      assert.match(html, /id="signup-heading">Private Membership/);
      assert.match(html, /id="signup-packages" class="stack hidden"/);
      assert.match(html, /id="signup-line-entry"[^>]*world=private/);
      assert.match(html, /id="private-signup-packages"/);
    }
  });
}

test('all Private CTA keys agree and Public signup retains its catalog', async () => {
  assert.equal(routes.privateMembership, privateSignup.href);
  assert.equal(SALES_ROUTES.privateSignup, privateSignup.href);
  assert.equal(privateSignup.searchParams.get('world'), 'private');
  const html = await render(endpoint + new URL(routes.membershipSignup).search);
  assert.match(html, /id="signup-heading">Public Membership/);
  assert.match(html, /id="signup-packages" class="stack"/);
});

test('foreign, duplicated and conflicting booking destinations do not return', async () => {
  for (const query of ['?intent=status&return_to=https://example.org/booking',
    booking.search + '&return_to=%2Fbooking', booking.search + '&liff.state=' + encodeURIComponent('/?return_to=/sigil/booking')]) {
    const html = await render(endpoint + query);
    assert.doesNotMatch(html, /window\.location\.replace\("(?:\/booking|\/sigil\/booking|https:\/\/example\.org)/);
  }
});
