import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { kenjiPage, kenjiCss } from './kenji-live-skin.mjs';
import { verifyEntry } from './validate.mjs';

const host = 'https://mmdbkk.com';
const cdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
const dir = await mkdtemp(join(tmpdir(), 'kenji-next-lv-test-'));
after(() => rm(dir, { recursive: true, force: true }));
await Promise.all([
  copyFile(new URL('./kenji-live.mjs', import.meta.url), join(dir, 'kenji-live.mjs')),
  copyFile(new URL('./kenji-live-skin.mjs', import.meta.url), join(dir, 'kenji-live-skin.mjs')),
  writeFile(join(dir, 'locale-fonts.mjs'), 'export const fonts = "";'),
  writeFile(join(dir, 'member-locale.mjs'), 'export const localeCss = ""; export const localeScript = () => "";'),
  writeFile(join(dir, 'kenji-discovery.mjs'), 'export const discovery = async () => null;'),
]);
const { lockedPage, kenjiAsset, memberScope } = await import(pathToFileURL(join(dir, 'kenji-live.mjs')).href);
const withSession = url => new Request(url, { headers: { cookie: '__Host-mmd_liff_session=synthetic-test-session' } });
const member = level => ({
  identity_status: 'resolved',
  resolver_snapshot: { fail_closed: true, member_blocked: false, capability_state: { active: [level] } },
  membership: {
    level, member_blocked: false, public_service_access: true,
    private_visibility_envelope: level === 'private_standard' ? 'private' : 'none',
  },
});

test('Curated and Private get the matching logo and a shared responsive Kenji-04 hero', () => {
  const publicHtml = kenjiPage('public', 'public-thread');
  const privateHtml = kenjiPage('private', 'private-thread');
  assert.match(publicHtml, /transparent-gold-white-240px\.webp/);
  assert.doesNotMatch(publicHtml, /SIGIL%20Logo/);
  assert.match(privateHtml, /SIGIL%20Logo%202027\.webp/);
  assert.doesNotMatch(privateHtml, /transparent-gold-white/);
  assert.match(privateHtml, /SĪGIL PRIVATE CONCIERGE/);
  assert.doesNotMatch(privateHtml, /MMD MEMBER CONCIERGE|ห้องรับรอง MMD/);
  for (const html of [publicHtml, privateHtml]) {
    assert.match(html, /<source media="\(max-width: 920px\)"[^>]+Mobile%209x16\.webp/);
    assert.match(html, /Desktop%2016x9\.webp/);
    assert.match(html, /Chat%20Avatar\.webp/);
    assert.match(html, /id="question" name="question"[^>]+maxlength="800"/);
    assert.match(html, /role="log" aria-live="polite"/);
    assert.match(html, /role="status"/);
    assert.match(html, /src="\/member\/kenji\/client\.js"/);
    assert.match(html, /href="\/member\/liff\?intent=status"/);
  }
  for (const font of ['LINE Seed Sans TH', 'Canela', 'Inter']) assert.ok(kenjiCss.includes(font));
});

test('both hosts preserve the anonymous and barred member responses', async () => {
  for (const origin of [host, 'https://www.mmdbkk.com']) {
    const url = origin + '/member/kenji';
    const publicMember = member('public');
    const blocked = { ...publicMember, membership: { ...publicMember.membership, member_blocked: true } };
    for (const [request, truth, status] of [
      [new Request(url), { ok: false, status: 401 }, 401],
      [new Request(url), { ok: true, payload: publicMember }, 403],
      [withSession(url), { ok: true, payload: blocked }, 403],
    ]) {
      const response = await lockedPage(request, truth);
      assert.equal(response.status, status);
      assert.equal(response.headers.get('x-mmd-kenji'), null);
      assert.doesNotMatch(response.headers.get('content-security-policy'), /website-files/);
      assert.doesNotMatch(await response.text(), /Member%20NEXT%20LV/);
    }
  }
});

test('real renderer preserves its thread and restricts external destinations to Webflow imagery and fonts', async () => {
  for (const origin of [host, 'https://www.mmdbkk.com']) {
    for (const level of ['public', 'private_standard']) {
      const request = withSession(origin + '/member/kenji');
      const payload = member(level);
      const scope = await memberScope(request, payload);
      const response = await lockedPage(request, { ok: true, payload });
      const html = await response.text();
      const csp = response.headers.get('content-security-policy');
      assert.equal(response.status, 200);
      assert.match(html, new RegExp('data-thread="' + scope.thread + '"'));
      assert.equal(response.headers.get('x-mmd-kenji'), 'member-app-next-lv');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.ok(csp.includes('img-src data: ' + cdn + ';'));
      assert.ok(csp.includes('font-src data: ' + cdn + ';'));
      assert.ok(csp.includes("script-src 'self'; style-src 'self'; connect-src 'self';"));
      assert.match(html, level === 'public' ? /data-mmd-world="public"/ : /data-mmd-world="sigil"/);
    }
  }
  assert.match(await kenjiAsset('/member/kenji/client.js').text(), /\/api\/member\/kenji\/chat/);
  assert.match(await kenjiAsset('/member/kenji/skin.css').text(), /@font-face/);
  assert.equal(kenjiAsset('/member/kenji/other'), undefined);
});

test('entry delta matches the actual live module when provided', { skip: !process.env.KENJI_BASE_MODULE }, async () => {
  const base = await readFile(process.env.KENJI_BASE_MODULE);
  const candidate = await readFile(new URL('./kenji-live.mjs', import.meta.url));
  verifyEntry(base, candidate);
  assert.throws(() => verifyEntry(base, Buffer.from(candidate.toString().replace('length-12', 'length-14') + '// edited')));
});
