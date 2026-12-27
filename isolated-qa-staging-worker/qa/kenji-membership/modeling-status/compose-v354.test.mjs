import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { verifiedStatusLink, guestPage, flexibleCard, cardStyles, composeModelingStatus } from './compose-v354.mjs';

const liff = 'https://liff.line.me/2012247942-w3oDpgpB';
const banner = " if(!example){const a=el('a',' · เปิด MY MMD ↗');a.href='/my-mmd/entry';by('qa').append(a);const h=el('a','HIMA');h.href='/keep';by('qa').append(h)}";
const entry = '<a href="/my-mmd/entry">MY MMD</a>';
const template = entry.repeat(4) + '\nfunction render(){\n by(\'qa\').textContent=notice;\n' + banner + '\n}';

test('Guest and expired sessions use the QA LIFF at first paint and after sign-out', () => {
  const page = guestPage(template);
  assert.equal(page.split('data-qa-mmd-entry href="' + liff + '"').length, 5);
  const links = Array.from({length:4}, () => ({}));
  const label = {set textContent(value) { this.links = []; }, append(a) { this.links.push(a.href); }};
  const root = {dataset:{}, querySelectorAll:() => links};
  const render = Function('root', 'by', 'el', 'example', 'notice',
    page.slice(page.indexOf('const qaLiff=')) + '\nrender();');
  for (const member of [false, true, false]) {
    root.dataset.lane = member ? 'curated' : 'guest';
    render(root, () => label, () => ({}), member, 'QA');
    assert.deepEqual(label.links, member ? [] : [liff, '/keep']);
    assert.ok(links.every(a => a.href === (member ? '/my-mmd/entry' : liff)));
  }
});

test('Only the QA Standard card gets an unconstrained, wrapping Wallet summary', () => {
  const card = flexibleCard("if(r.qaSummary)return '<div class=\"member-card\"><p>'+r.qaSummary+'</p></div>';return '<div class=\"member-card\"></div>'");
  const render = Function('r', card);
  assert.match(render({qaSummary:'Points 133 · Wallet 80 บาท'}), /qa-standard-status.*Wallet 80 บาท/);
  assert.doesNotMatch(render({}), /qa-standard/);
  const rules = cardStyles('system-ui;white-space:nowrap}');
  assert.match(rules, /qa-standard-status\{[^}]*height:auto;[^}]*max-height:none/);
  assert.match(rules, /qa-standard-status>\*\{[^}]*white-space:normal;overflow-wrap:anywhere/);
  assert.match(rules, /qa-standard-status p\{[^}]*overflow:visible/);
});

test('Refuse missing modules, ambiguous card styles and unreviewed guest markup', () => {
  assert.throws(() => composeModelingStatus({}), /Missing QA module/);
  assert.throws(() => cardStyles('system-ui;white-space:nowrap}'.repeat(2)), /duplicate/);
  assert.throws(() => guestPage(template + entry), /Unexpected MY MMD/);
  assert.throws(() => guestPage(template.replace(banner, '')), /Missing Guest/);
});

// Flat QA module exports import siblings supplied by the staging artifact.
// Replace these dependencies with in-memory doubles. No network or LINE calls.
const raw = readFileSync(new URL('./kenji-lv15.mjs', import.meta.url), 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');
const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const activity = {points:{confirmedBalance:133,pendingBalance:30,expiredBalance:15,carryThb:4},walletThb:80};
function setup(options = {}) {
  const receipt = {source:'isolated_qa_receipt',qaOnly:true,activity,
    member:{tier:'Standard',state:'active',expiresAt:'2099-05-23'}, ...options.receipt};
  const access = async (r,e,privateView) => ({status:200,privateMember:privateView,
    subject:'fixture',premiumSubject:'other',accountKey:'test',standard:true});
  const kenji = Function('skin','scope3534','subjectDigest','stageAccess','html',
    raw.replace(/^import .*$/gm,'').replace(/^export /gm,'') + '\nreturn kenji;')(
    async () => Response.json(receipt), (_,data) => data, digest, access, '');
  const env = {QA_ENABLED:'true', QA_LIFF_ID:liff.split('/').pop(), QA_LINE_SUBJECT:'fixture',
    QA_MODELING_SUBJECT_SHA256:digest('fixture'), ...options.env};
  return (chat = false, cookie = '__Host-mmd-qa=fixture') => kenji(new Request(
    origin + '/member/kenji/' + (chat ? 'chat' : 'profile'), {
      method:chat ? 'POST' : 'GET',
      headers:{cookie,Origin:origin,'X-Kenji':'15','Content-Type':'application/json','X-QA-View':'home'},
      body:chat ? JSON.stringify({lang:'th',topic:'status',occasion:'unspecified'}) : undefined
    }), env);
}

test('Reviewed QA reader and Kenji return the same Standard status without AI', async () => {
  assert.equal(digest(raw), '0fb1098380ae1045638d39a687faeca908dfabef75303165b120186e832bc09a');
  const request = setup();
  const home = await (await request()).json();
  const chat = await (await request(true)).json();
  assert.equal(home.tier, 'Standard');
  assert.equal(home.expiry, '2099-05-23');
  assert.match(home.summary, /133.*30.*15.*4 บาท.*Wallet 80 บาท/);
  assert.equal(chat.answer, home.summary);
});

test('Unknown wallet stays pending and zero is displayed', async () => {
  for (const [walletThb,expected] of [[null,'รอตรวจสอบ'],[0,'0 บาท']]) {
    const request = setup({receipt:{activity:{...activity,walletThb}}});
    assert.ok((await (await request()).json()).summary.endsWith('Wallet ' + expected));
  }
});

test('Require one session, the QA subject, dedicated LIFF and an isolated receipt', async () => {
  assert.equal((await setup()(false,'')).status,401);
  assert.equal((await setup()(false,'__Host-mmd-qa=a; __Host-mmd-qa=b')).status,401);
  for (const env of [{QA_LINE_SUBJECT:'other'}, {QA_MODELING_SUBJECT_SHA256:digest('other')}, {QA_LIFF_ID:'other'}]) {
    assert.equal((await setup({env})()).status,403);
  }
  for (const receipt of [{qaOnly:false},{source:'other'},{member:{tier:'Premium'}}]) {
    const response = await setup({receipt})(true);
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{});
  }
});

test('v374 routes verified Premium and Standard to Kenji, retaining receipt links', () => {
  const original = `(rt.qaHome[0]?.qaSummary?'<a href="/member/kenji#my-status">':'<a href="/member/liff?intent=status">')`;
  const render = new Function('rt', 'return ' + verifiedStatusLink(original));
  for (const qaHome of [[{verified:true}], [{qaSummary:'Standard'}]]) {
    assert.equal(render({qaHome}), '<a href="/member/kenji#my-status">');
  }
  for (const qaHome of [[], [{}], [{verified:false}], [{verified:true}, {}]]) {
    assert.equal(render({qaHome}), '<a href="/member/liff?intent=status">');
  }
  assert.throws(() => verifiedStatusLink(original + original));
});
