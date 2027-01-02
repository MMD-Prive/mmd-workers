import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync, mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digests, localFiles} from '../isolated-qa-staging-worker/next-lv/next-lv-assets.mjs';
import {buildCareBackCandidate, buildOrigin, skinDigests, moduleFiles, write, workerName, MOUNT, STAGING_MOUNT, SKIN_WORKER, SKIN_HOST} from './build.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const fakeFiles = () => moduleFiles();

test('skin files the staging modules do not carry are pinned by digest and read from the same skin Worker', () => {
  const skin = skinDigests();
  assert.ok(Object.keys(skin).length > 90);
  for (const [key, digest] of Object.entries(skin)) {
    assert.ok(!Object.hasOwn(localFiles, key), key);
    assert.equal(digest, digests[key]);
  }
  assert.equal(SKIN_WORKER, 'my-mmd-skin-qa-20261117');
  assert.throws(() => buildCareBackCandidate(moduleFiles(), {...skin, 'next-lv.css': skin[Object.keys(skin)[0]]}), /shadows a module file/);
  assert.throws(() => buildCareBackCandidate(moduleFiles(), {...skin, '../x.webp': 'a'.repeat(64)}), /unsafe skin path/);
  const changed = {...skin}; changed[Object.keys(skin)[0]] = 'f'.repeat(64);
  assert.notEqual(buildCareBackCandidate(moduleFiles(), changed).release, buildCareBackCandidate().release);
});

test('V Final skin from staging is what ships: SĪGIL palette, Kenji booking cover, Thai dates', () => {
  const {files} = buildCareBackCandidate(fakeFiles());
  const css = files.get('next-runtime.css').toString();
  assert.match(css, /background:#0d0b0a/, 'SĪGIL warm-black palette (#3439)');
  assert.ok(files.has('kenji-booking/private-booking-cover.webp'), 'Kenji booking cover (#3440)');
  const runtime = files.get('next-runtime.js').toString();
  assert.match(runtime, /TH_MONTHS = \['ม\.ค\.'/, 'Thai short dates (#3441)');
  assert.match(runtime, /isCustomerApp = \['https:\/\/mmdbkk\.com'/, 'customer mode on the canonical host');
});

test('every staging mount is rebased onto the release mount; release is stable and content-addressed', () => {
  const a = buildCareBackCandidate(fakeFiles()), b = buildCareBackCandidate(fakeFiles());
  assert.equal(a.release, b.release);
  assert.match(a.release, /^[a-f0-9]{64}$/);
  assert.equal(a.base, MOUNT + a.release + '/');
  const html = a.files.get('index.html').toString();
  assert.ok(html.includes(`<base href="${a.base}">`));
  assert.ok(html.includes(`<script src="${a.base}sigil-lv15-hero.js" defer></script>`));
  for (const [key, bytes] of a.files) if (/\.(?:html|js|css)$/.test(key)) assert.ok(!bytes.toString().includes(STAGING_MOUNT), key);
  assert.ok(!a.files.has('index.live.html'));
  const changed = fakeFiles(); changed.set('next-lv.css', Buffer.from(changed.get('next-lv.css').toString() + '\n/* x */'));
  assert.notEqual(buildCareBackCandidate(changed).release, a.release);
});

test('origin serves the two pages and pinned files only, always with the release header', async () => {
  const built = buildCareBackCandidate(fakeFiles());
  const out = mkdtempSync(join(tmpdir(), 'vfinal-'));
  write(out, built);
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.worker, workerName(built.release));
  assert.match(readFileSync(join(out, 'wrangler.toml'), 'utf8'), /workers_dev = false[\s\S]*service = "my-mmd-skin-qa-20261117"[\s\S]*run_worker_first = true/);
  const {default: worker} = await import(pathToFileURL(join(out, 'worker.mjs')).href);
  const skinKey = 'brand/mmd-2027.webp', good = Buffer.from('fixture-bytes');
  const skinBytes = {[skinKey]: good};
  // The pinned digest is replaced by the fixture's own digest; a wrong body must fail closed.
  const {SKIN} = await import(pathToFileURL(join(out, 'release.mjs')).href);
  SKIN[skinKey] = sha(good);
  const env = {ASSETS: {fetch: async req => {
    const key = new URL(req.url).pathname.slice(1);
    return built.files.has(key) ? new Response(built.files.get(key)) : new Response(null, {status: 404});
  }}, SKIN: {fetch: async req => {
    // The skin Worker 404s any other hostname; staging calls it with this one.
    assert.equal(new URL(req.url).hostname, SKIN_HOST);
    assert.equal(SKIN_HOST, 'my-mmd-skin-qa-20261117.malemodel-bkk.workers.dev');
    assert.equal(new URL(req.url).pathname, STAGING_MOUNT + skinKey);
    return new Response(skinBytes[skinKey]);
  }}};
  const get = (path, method = 'GET') => worker.fetch(new Request('https://origin.internal' + path, {method}), env);
  for (const path of ['/', '/membership']) {
    const res = await get(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-mmd-next-lv-release'), built.release);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(sha(Buffer.from(await res.arrayBuffer())), sha(built.files.get('index.html')));
  }
  const css = await get('/next-runtime.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('cache-control'), /immutable/);
  for (const path of ['/index.live.html', '/../secret', '/nope.js', '/manifest.json']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get('x-mmd-next-lv-release'), built.release);
  }
  const skinRes = await get('/' + skinKey);
  assert.equal(skinRes.status, 200);
  assert.equal(skinRes.headers.get('content-type'), 'image/webp');
  assert.equal(sha(Buffer.from(await skinRes.arrayBuffer())), sha(good));
  skinBytes[skinKey] = Buffer.from('tampered');
  assert.equal((await get('/' + skinKey)).status, 503, 'digest mismatch fails closed');
  assert.equal((await worker.fetch(new Request('https://origin.internal/' + skinKey), {ASSETS: env.ASSETS})).status, 503, 'no binding fails closed');
  assert.equal((await get('/', 'POST')).status, 405);
  assert.equal((await get('/', 'HEAD')).body, null);
});

test('CARE BACK stays reproducible as an isolated review fixture', () => {
  const fixture = JSON.parse(readFileSync(new URL('./care-back-fixture.json', import.meta.url)));
  assert.equal(buildCareBackCandidate().release, fixture.release);
  assert.notEqual(fixture.release, buildOrigin().release);
});

test('the offline build reproduces the pinned release, so the deploy can only ship what was reviewed', () => {
  const pin = JSON.parse(readFileSync(new URL('./release.json', import.meta.url), 'utf8'));
  const built = buildOrigin();
  assert.equal(built.release, pin.release);
  assert.equal(workerName(built.release), pin.worker);
});

test('production runtime patches: world from the verified LIFF profile, booking to the live pages, each anchored once', async () => {
  const {applyRuntimePatches, RUNTIME_PATCHES} = await import('./build.mjs');
  const runtime = buildOrigin().files.get('next-runtime.js').toString();
  assert.match(runtime, /fetch\('\/member\/api\/liff\/profile'/);
  assert.match(runtime, /x-mmd-brand-authority'\) === 'canonical_member_account_v1'/);
  assert.ok(runtime.includes("if (isCustomerApp) return rt.brand !== 'sigil' ? 'https://www.mmdbkk.com/profiles#profiles'"), 'Curated books from the public profiles');
  assert.ok(runtime.includes(": rt.membership?.data?.access === 'granted' ? 'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search' : location.pathname + '?view=membership&world=sigil';"), 'SĪGIL booking only for current members');
  assert.ok(!runtime.includes("return '/member/kenji'"), 'booking no longer opens the Kenji chat');
  assert.ok(!runtime.includes("if (isCustomerApp || isIsolatedQa) return w === 'sigil' ? '/sigil/booking' : '/booking';"));
  assert.match(runtime, /if \(isIsolatedQa\) return w === 'sigil' \? '\/sigil\/booking' : '\/booking';/, 'staging keeps its own booking');
  const twice = moduleFiles(); twice.set('next-runtime.js', Buffer.from(twice.get('next-runtime.js').toString() + RUNTIME_PATCHES[1].find));
  assert.throws(() => applyRuntimePatches(twice), /exactly once/);
  assert.equal(MOUNT, '/my-mmd/_vfinal/');
});

test('member overlay (owner review) ships after next-runtime.js and only reads live member endpoints', () => {
  const {files} = buildCareBackCandidate();
  const html = files.get('index.html').toString();
  const at = name => html.indexOf(`<script src="${name}" defer></script>`);
  assert.ok(at('next-runtime.js') > 0 && at('vfinal-production.js') > at('next-runtime.js') && at('vfinal-production.js') > at('next-intro.js'));
  assert.ok(html.includes('<link rel="stylesheet" href="vfinal-production.css">'));
  const overlay = files.get('vfinal-production.js').toString();
  const urls = [...overlay.matchAll(/'(\/[a-z0-9/_-]+)'/gi)].map(m => m[1]);
  assert.deepEqual([...new Set(urls)].sort(), ['/api/member/app/attention', '/api/member/app/session/current', '/promotion/6-years-care-back']);
  assert.ok(!/method:\s*'(PUT|POST|DELETE|PATCH)'/.test(overlay), 'the overlay only reads');
  assert.ok(!/personal-main|localStorage/.test(overlay), 'no primary-companion choice is kept anywhere');
  assert.match(overlay, /COMPANION_VIEWS = new Set\(\['companions', 'companion-saved'\]\)/);
  assert.match(files.get('vfinal-production.css').toString(), /\.next-worlds\{display:none!important\}/);
});

// Run the shipped bootstrap against the same normalized inputs as the member bridge.
// The browser owns rendering. These tests assert the state before a shell can open.
async function enterMemberApp({search = '', raw = 404, code = 'MEMBER_PROFILE_NOT_FOUND',
  profileStatus = 200, fields = {}, ready = false, privateMember = false, dashboardError = false,
  membershipError = false, recovery = 'review_required'} = {}) {
  const location = new URL('https://app.invalid/my-mmd/_vfinal/test/_home' + search);
  const calls = [];
  const window = {MMDBridge:{
    provider:{
      getDashboard: async () => { if (dashboardError) throw Error('offline'); return {}; },
      getMembership: async () => {
        if (membershipError) throw Error('offline');
        return {resolution:ready ? 'resolved' : 'unresolved', identityRecovery:ready ? 'linked' : recovery,
          access:ready && privateMember ? 'granted' : 'checking'};
      },
    },
    isMembershipResolved: m => m?.resolution === 'resolved',
    memberFailureKind: () => 'unavailable', isSessionRequiredError: () => false,
  }};
  const fetch = async (path, options) => {
    calls.push([path, options.method || 'GET', options.cache, options.credentials]);
    if (path === '/member/api/liff/profile') {
      const payload = raw === 200 ? {ok:true, data:{brand_audience:privateMember ? 'sigil' : 'public'}}
        : {ok:false, error:{code}};
      return Response.json(payload,{status:raw,headers:{'x-mmd-brand-authority':'canonical_member_account_v1'}});
    }
    const pending = {line_connected:true,match_state:'checking',memberRef:null,
      identity_recovery:{state:'review_required'},actual_access:'checking',...fields};
    return Response.json(pending,{status:profileStatus});
  };
  const context = {window, fetch, location, URL, URLSearchParams, AbortSignal, state:{access:'unchecked'},
    current:location.searchParams.get('view') || 'home', world:'curated', history:{replaceState(){}}, render(){}};
  const codeText = buildCareBackCandidate().files.get('next-runtime.js').toString().split('const rtPriorContent =')[0];
  const rt = runInNewContext(codeText + '\nRT', context);
  await rt.boot();
  for (const [path,method,cache,credentials] of calls) {
    assert.ok(['/member/api/liff/profile','/api/member/app/profile'].includes(path));
    assert.deepEqual([method,cache,credentials], ['GET','no-store','same-origin']);
  }
  return {session: rt.rt.session, view:context.current, access:context.state.access, requests:calls.length};
}

test('waiting requires the current LINE review profile and never opens either member area', async () => {
  const waiting = await enterMemberApp({search:'?view=booking&world=sigil'});
  assert.equal(waiting.session, 'waiting');
  assert.equal(waiting.access, 'unchecked');
  assert.equal(waiting.requests, 2);
  for (const fields of [{line_connected:false}, {match_state:'matched'}, {memberRef:'other'},
    {actual_access:'granted'}, {identity_recovery:{state:'manual_required'}}, {identity_recovery:null}, {ok:false}]) {
    assert.equal((await enterMemberApp({fields})).session, 'error');
  }
});

test('expired sessions, lookup errors and unrelated missing routes stay out of waiting', async () => {
  for (const options of [{raw:401}, {profileStatus:401}]) {
    assert.equal((await enterMemberApp(options)).session, 'required');
  }
  for (const options of [{raw:503}, {code:'ROUTE_MISSING'}, {membershipError:true}, {dashboardError:true},
    {recovery:'linked'}, {profileStatus:503}]) {
    const result = await enterMemberApp(options);
    assert.equal(result.session, 'error');
    assert.equal(result.requests, options.profileStatus ? 2 : 1);
  }
});

test('a retry discards the error view and returns to the verified world only', async () => {
  for (const privateMember of [false,true]) {
    const result = await enterMemberApp({raw:200,ready:true,privateMember,
      search:'?view=network-error&world='+(privateMember ? 'curated' : 'sigil')});
    assert.equal(result.session,'ok');
    assert.equal(result.view, privateMember ? 'sigil-home' : 'home');
    assert.equal(result.access, privateMember ? 'active' : 'unchecked');
    assert.equal(result.requests,1);
  }
});

test('V Final renders account coupons without deriving eligibility or granting a second renewal', async () => {
  const RT = {rt:{session:'checking', brand:'sigil'}};
  const location = {search:'?view=coupon'};
  const {files} = buildCareBackCandidate();
  const calls = [];
  const fetch = async (url,options) => {
    calls.push(url);
    assert.equal(options.method,'GET');
    assert.equal(options.cache,'no-store');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.redirect,'error');
    return Response.json({ok:true,data:{resolution:'resolved',coupons:[receipt]}});
  };
  runInNewContext(files.get('vfinal-production.js').toString(), {
    RT, URLSearchParams, AbortSignal, fetch, window:{location,addEventListener(){}}, content(){}, bind(){}, render(){}
  });
  assert.equal(RT.readReceiptStatus(),null);
  const pair = {id:'care-back-1plus1',state:'eligible'};
  const premium = {id:'care-back-premium90',state:'issued',expiresAt:'2029-03-31'};
  const view = (items, resolution='resolved') => RT.couponView({items, resolution},
    rows => rows.map(item => item.id).join(','));
  const granted = view([premium, {id:'original-wallet'}]);
  assert.match(granted, /31 มี.ค. 2572/);
  assert.match(granted, /original-wallet/);
  assert.doesNotMatch(granted, /1\+1|ไปยืนยันยอด/);
  assert.doesNotMatch(granted, /ดูสิทธิ์ของฉัน|data-cb-status/);
  const receipt = {...premium,reference:'cb90-'+'a'.repeat(64),issuedAt:'2026-12-31T16:59:59.999Z'};
  const link = view([receipt]);
  assert.match(link,/ดูสิทธิ์ของฉัน/);
  assert.doesNotMatch(link,/data-cb-status|membership/);
  location.search = new URL(link.match(/href="([^"]+)"/)[1].replace('&amp;','&'),'https://test.invalid').search;
  const read = await RT.readReceiptStatus();
  assert.deepEqual(calls,['/api/member/app/coupons?status='+receipt.reference]);
  const status = view(read.items,read.resolution);
  assert.match(status,/MY STATUS[\s\S]*Premium[\s\S]*31 ธ.ค. 2569[\s\S]*31 มี.ค. 2572/);
  assert.doesNotMatch(status,/1\+1|Standard|ไปยืนยันยอด/);
  for (const stale of [[],[receipt,receipt],[{...receipt,state:'review_required'}],
    [{...receipt,reference:'cb90-'+'b'.repeat(64)}],[{...receipt,issuedAt:null}]]) {
    assert.doesNotMatch(view(stale),/เพิ่มสิทธิ์แล้ว|2572/);
  }
  assert.doesNotMatch(view([receipt],'checking'),/เพิ่มสิทธิ์แล้ว|2572/);
  location.search += '&ref='+receipt.reference;
  assert.match(view([receipt]),/ยืนยันใบรับนี้ไม่ได้/);
  assert.equal((await RT.readReceiptStatus()).items.length,0);
  assert.equal(calls.length,1);
  location.search = '?view=coupon';
  assert.match(view([pair]), /มีสิทธิ์รับ 1\+1/);
  for (const items of [[pair, pair], [{...pair,state:'issued'}], [{...pair,state:'unknown'}]])
    assert.doesNotMatch(view(items), /1\+1/);
  assert.doesNotMatch(view([pair, premium], 'checking'), /1\+1|เพิ่มสิทธิ์แล้ว/);
  assert.doesNotMatch(view([{...premium,expiresAt:'2029-02-31'}]), /เพิ่มสิทธิ์แล้ว/);
  for (const state of ['eligible','review_required','available']) {
    const html = view([{...premium,state,scopeLabel:'x',cta:{url:'https://example.invalid'}}]);
    assert.match(html, /กำลังตรวจสอบ/);
    assert.doesNotMatch(html, /ไปยืนยันยอด|example.invalid|เพิ่มสิทธิ์แล้ว|2572/);
  }
});

test('locked package rejects other inputs and modified Worker bytes before sealing', async () => {
  const {seal, verify} = await import('./artifact.mjs');
  const pin = JSON.parse(readFileSync(new URL('./release.json', import.meta.url)));
  assert.throws(() => buildOrigin(moduleFiles()), /alternate inputs/);
  const dir = mkdtempSync(join(tmpdir(), 'locked-origin-'));
  const source = 'a'.repeat(40);
  write(dir, buildOrigin());
  const digest = seal(dir, pin, source);
  verify(dir, pin, source, digest);
  appendFileSync(join(dir, 'worker.mjs'), ' ');
  assert.throws(() => verify(dir, pin, source, digest), /packaged files differ/);
  assert.throws(() => seal(dir, pin, source), /packaged files differ/);
});
