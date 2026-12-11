// Runs the reviewed member-home.mjs patch with stand-ins for its art and locale
// imports: with Production Next LV on, Home and its entry reach the inner
// gateway (the Next LV route); with it off, the original handler still answers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const here = new URL('.', import.meta.url);
const pins = JSON.parse(readFileSync(new URL('baseline.json', here)));
// Live since the Next LV release: the baseline's member-home.mjs is this file.
const patchedFile = new URL('live/member-home.mjs', here);
const originalFile = new URL('live/member-home.b4ea9d5a.mjs', here);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function load(file) {
  const dir = mkdtempSync(join(tmpdir(), 'member-home-'));
  const stubs = {
    'cast-portraits.mjs': 'export const replaceCastPortraits = h => h;',
    'entry-brand.mjs': "export const renderCareBackAd = () => '<html>care back ad</html>';",
    'payment-center-locale.mjs': 'export const withPaymentCenterLocale = r => r;',
    'locale-art.mjs': "export const door = ''; export const privateLogo = ''; export const curatedLogo = '';",
    'locale-fonts.mjs': "export const fonts = '';",
    'member-locale.mjs': "export const localeCss = ''; export const localeScript = () => '';",
    'home-art.mjs': "export const artwork = () => '<html><main id=\"home\">old home</main></html>';",
    'my-mmd-home-return.mjs': 'export const isMyMmdHomeLiffRequest = () => false;',
    'liff-home-return-shell.mjs': "export const renderLiffHomeReturnShell = () => new Response('shell');",
    'curated-releases.mjs': 'export const recentCurated = async () => ({}); export const addRecentSection = h => h;',
  };
  for (const [name, body] of Object.entries(stubs)) writeFileSync(join(dir, name), body);
  cpSync(file, join(dir, 'member-home.mjs'));
  try { return (await import(pathToFileURL(join(dir, 'member-home.mjs')).href)).withMemberHome; }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

const on = {
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true', MY_MMD_NEXT_LV_ORIGIN: { fetch: async () => new Response('origin') },
  MY_MMD_NEXT_LV_RELEASE: pins.origin.release,
};
const inner = { fetch: async request => new Response('inner ' + new URL(request.url).pathname, { status: 299 }) };
const anonymous = async () => ({ ok: false, status: 401 });

test('the patch is the pinned file and only adds the Next LV handoff to the original', () => {
  assert.equal(sha(readFileSync(patchedFile)), pins.modules['member-home.mjs']);
  assert.equal(sha(readFileSync(originalFile)), '80163fb3b52acbb3111b15b1bcd289316aa085f6b8317229326def11d0169b97');
  const original = readFileSync(originalFile, 'utf8').split('\n');
  const patchedLines = readFileSync(patchedFile, 'utf8').split('\n');
  assert.deepEqual(patchedLines.filter(line => !original.includes(line)).length, 6);
  assert.ok(original.every(line => patchedLines.includes(line)), 'no original line removed');
});

test('flag on: Home, its entry and bare /my-mmd reach the Next LV route; stories and payments do not change', async () => {
  const handler = (await load(patchedFile))(inner, anonymous, async () => null);
  for (const path of ['/my-mmd/', '/my-mmd', '/my-mmd/home', '/my-mmd/entry']) {
    const response = await handler.fetch(new Request('https://mmdbkk.com' + path), on, {});
    assert.equal(response.status, 299, path);
  }
  const story = await handler.fetch(new Request('https://mmdbkk.com/my-mmd/story/about-sigil'), on, {});
  assert.equal(story.status, 303);
  assert.equal(story.headers.get('location'), '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry');
  const careBack = await handler.fetch(new Request('https://mmdbkk.com/my-mmd', { headers: { cookie: 'mmd_care_back_wish_link=1' } }), on, {});
  assert.equal(careBack.status, 299, 'care back deep link keeps going to the inner gateway as before');
});

test('flag off, missing origin or a malformed release: the original Home handler answers', async () => {
  const handler = (await load(patchedFile))(inner, anonymous, async () => null);
  for (const env of [{}, { ...on, MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'false' }, { ...on, MY_MMD_NEXT_LV_ORIGIN: undefined }, { ...on, MY_MMD_NEXT_LV_RELEASE: 'x' }]) {
    const response = await handler.fetch(new Request('https://mmdbkk.com/my-mmd/'), env, {});
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry');
  }
  const original = (await load(originalFile))(inner, anonymous, async () => null);
  const before = await original.fetch(new Request('https://mmdbkk.com/my-mmd/'), on, {});
  assert.equal(before.status, 303, 'the live original ignores the flag, which is what the promote smoke saw');
});
