// Browser-only fixture runner, shared by local Playwright and Cloudflare Browser Rendering.
// No Node imports, no live requests, and no application-source mutation.
export async function runProfilesBrowserTests(browser, source, options = {}) {
  const cases = [];
  function test(name, fn) { cases.push({ name, fn }); }
  function failure(message, actual, expected) {
    throw new Error((message || 'Assertion failed') + ' | actual=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected));
  }
  const assert = {
    equal(actual, expected, message) { if (!Object.is(actual, expected)) failure(message, actual, expected); },
    deepEqual(actual, expected, message) { if (JSON.stringify(actual) !== JSON.stringify(expected)) failure(message, actual, expected); },
    ok(actual, message) { if (!actual) failure(message, actual, true); },
    match(actual, pattern, message) { if (!pattern.test(actual)) failure(message, actual, String(pattern)); },
    doesNotMatch(actual, pattern, message) { if (pattern.test(actual)) failure(message, actual, 'must not match ' + pattern); },
  };
  const pageUrl = 'https://www.mmdbkk.com/profiles';
  const apiOrigin = 'https://sigil.mmdbkk.com';
  const searchPath = '/sigil/api/models/search';
  const mediaPrefix = '/sigil/api/models/media/';
  const imageSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="#ddd"/></svg>';
  const publicPolicy = 'approved_public_service_matrix_v1';
function media(id) {
  return { media_id: id, media_source: 'mmd_model_media_assets', kind: 'photo' };
}

function model(gender = 'male', overrides = {}) {
  const suffix = gender === 'female' ? 'Female' : 'Male';
  const cover = media(`media_fixture_${gender}_cover`);
  return {
    model_id: `recPublic${suffix}00001`,
    display_name: `Fixture ${suffix}`,
    scope: 'public',
    accepted_customer_genders: [gender],
    approved_roles: ['everyday_companion', 'nightlife_companion', 'bangkok_companion'],
    booking_mode: 'request_only',
    audience_visibility: 'non_member_consented',
    media_source: 'mmd_model_media_assets',
    primary_media_id: cover.media_id,
    approved_media: [cover],
    gallery_media: [],
    height_cm: 180,
    weight_kg: 72,
    ...overrides,
  };
}

function payload(gender = 'male', items = [model(gender)], overrides = {}) {
  return {
    ok: true,
    blocked: false,
    discovery_scope: 'public',
    visibility_enforced: true,
    asset_policy: 'approved_media_registry_v1',
    customer_gender: gender,
    customer_gender_enforced: true,
    public_audience_policy: publicPolicy,
    items,
    ...overrides,
  };
}

function deferred() {
  let release;
  const promise = new Promise(resolvePromise => { release = resolvePromise; });
  return { promise, release };
}

async function fixture(apiReply = ({ gender }) => ({ body: payload(gender) }), { shortenTimeout = false, width = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
  if (shortenTimeout) {
    // Test scheduler only: keep the runtime intact while exercising its 25 s timeout.
    await context.addInitScript(() => {
      const nativeSetTimeout = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => nativeSetTimeout(callback, delay === 25000 ? 60 : delay, ...args);
    });
  }
  const queries = [];
  const requests = [];
  const writes = [];
  const errors = [];
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(request.url());
    if (request.method() !== 'GET') {
      writes.push({ method: request.method(), url: request.url() });
      await route.abort();
      return;
    }
    if (request.isNavigationRequest() && url.origin === new URL(pageUrl).origin && url.pathname === '/profiles') {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${source}</body></html>` });
      return;
    }
    if (url.origin === apiOrigin && url.pathname === searchPath) {
      const gender = url.searchParams.get('customer_gender');
      const query = { url, gender, index: queries.length };
      queries.push(query);
      const reply = await apiReply(query);
      try {
        await route.fulfill({ status: reply.status || 200, contentType: 'application/json', body: JSON.stringify(reply.body), headers: { 'access-control-allow-origin': new URL(pageUrl).origin, 'access-control-allow-credentials': 'true', 'cache-control': 'no-store' } });
      } catch (error) {
        // A superseded or timed-out request is allowed to disappear before delivery.
        if (!/cancel|closed|disposed|intercept|invalid/i.test(String(error))) throw error;
      }
      return;
    }
    if (request.resourceType() === 'image' || url.pathname.startsWith(mediaPrefix)) {
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: imageSvg });
      return;
    }
    // No external network: fonts/brand assets and every other request stay in this fixture.
    await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });
  return {
    page, queries, requests,
    async close() {
      await context.close();
      assert.deepEqual(writes, [], 'Profiles must never attempt POST or other writes');
      assert.deepEqual(errors, [], 'runtime must not throw in the browser');
      for (const { url, gender } of queries) {
        assert.ok(['male', 'female'].includes(gender), 'query carries explicit customer gender');
        assert.equal(url.searchParams.get('scope'), 'public');
        assert.equal(url.searchParams.get('profile'), '1');
        assert.equal(url.searchParams.has('customer_lane'), false, 'gender must not be inferred into orientation');
      }
    },
  };
}

async function choose(page, gender = 'male') {
  await page.locator(`[data-gender="${gender}"]`).click();
}

async function waitForCards(page, count = 1) {
  await page.locator('.pmx-card').first().waitFor({ state: 'visible' });
  assert.equal(await page.locator('.pmx-card').count(), count, 'only the expected approved cards are rendered');
}

test('Public discovery uses explicit gender; approved result preserves model, activity and language handoff', async () => {
  const f = await fixture();
  try {
    assert.equal(f.queries.length, 0, 'does not fetch before a customer audience is selected');
    const disclosure = f.page.locator('[data-package-disclosure]');
    assert.equal(await disclosure.isVisible(), false, 'no packages are shown for the unselected role');
    assert.equal(await f.page.locator('[data-role]').count(), 5, 'the four existing roles and undecided choice are preserved');
    assert.equal(await f.page.locator('#mmdProfilesV8').count(), 0, 'the retired catalog root is not restored');
    await f.page.locator('[data-role="sport_activity"]').click();
    assert.equal(await disclosure.isVisible(), true);
    assert.equal(await disclosure.getAttribute('open'), '');
    assert.equal(await f.page.locator('[data-sport-packages] .mp8-driver-package').count(), 3);
    assert.equal(await f.page.locator('[data-sport-packages] .mp8-driver-package__price').first().innerText(), '฿4,000');
    assert.equal(f.queries.length, 0, 'static packages do not trigger discovery or imply model availability');
    await f.page.locator('[data-role=""]').click();
    assert.equal(await disclosure.isVisible(), false);
    await choose(f.page);
    await waitForCards(f.page);
    const packageGroups = [
      ['nightlife_companion', 'nightlife', [['night_out', '฿4,500'], ['dinner_to_midnight', '฿6,500'], ['own_the_night', '฿8,900']]],
      ['everyday_companion', 'dayoff', [['day_off_short', '฿3,500'], ['day_off_half_day', '฿5,500'], ['day_off_full_day', '฿8,500']]],
      ['bangkok_companion', 'bangkok', [['bangkok_with_me', '฿5,900'], ['local_bangkok', '฿7,900'], ['your_bangkok_day', '฿10,500'], ['licensed_guide', 'QUOTE']]],
      ['sport_activity', 'sport', [['move_with_me', '฿4,000'], ['game_day', '฿5,500'], ['active_day', '฿8,500']]],
    ];
    for (const [role, group, expected] of packageGroups) {
      await f.page.locator(`[data-role="${role}"]`).click();
      assert.equal(await disclosure.getAttribute('open'), '', 'choosing a role exposes its matching cards');
      assert.equal(await disclosure.locator('.mp8-driver-packages:not([hidden])').count(), 1);
      const section = disclosure.locator(`[data-${group}-packages]`);
      assert.equal(await section.isVisible(), true);
      assert.deepEqual(await section.locator('.mp8-driver-package__price').allTextContents(), expected.map(item => item[1]));
      assert.match(await section.locator('.mp8-driver-packages__rules').innerText(), /MY MODEL/);
      for (const language of ['en', 'zh', 'th']) {
        await f.page.locator(`[data-lang="${language}"]`).click();
        const links = await section.locator('.mp8-driver-package__cta').evaluateAll(nodes => nodes.map(node => node.href));
        assert.equal(links.length, expected.length);
        links.forEach((href, index) => {
          const target = new URL(href);
          const quote = expected[index][0] === 'licensed_guide';
          assert.equal(target.origin, new URL(pageUrl).origin);
          assert.equal(target.pathname, quote ? '/public/access' : '/booking');
          assert.equal(target.searchParams.get('from'), 'profiles');
          assert.equal(target.searchParams.get('role'), role);
          assert.equal(target.searchParams.get(quote ? 'brief' : 'package'), expected[index][0]);
          assert.equal(target.searchParams.get('lang'), language);
          assert.deepEqual([...target.searchParams.keys()].sort(), ['from', 'role', quote ? 'brief' : 'package', 'lang'].sort(), 'package handoff adds no model, rate or budget authority');
        });
      }
      assert.equal(f.queries.length, 1, 'role and language changes must not start new API requests');
      assert.equal(await f.page.locator('.pmx-card').count(), 1, 'package cards never become profile cards');
    }
    await disclosure.locator('summary').click();
    await f.page.locator('[data-lang="en"]').click();
    assert.equal(await disclosure.getAttribute('open'), null, 'language preserves the user-collapsed disclosure');
    await f.page.evaluate(() => {
      const button = document.querySelector('[data-role="sport_activity"]');
      button.dataset.role = 'unknown_role'; button.click(); button.dataset.role = 'sport_activity';
    });
    assert.equal(await disclosure.isVisible(), false, 'unknown roles cannot expose another group');
    await f.page.locator('[data-role=""]').click();
    assert.equal(await disclosure.isVisible(), false);
    assert.equal(await disclosure.locator('.mp8-driver-packages:not([hidden])').count(), 0);
    await f.page.locator('[data-role="nightlife_companion"]').click();
    await f.page.locator('[data-lang="en"]').click();
    await f.page.evaluate(() => { (0, eval)(document.querySelector('[data-profiles-package-adapter]').textContent); });
    assert.equal(await f.page.locator('[data-package-disclosure]').count(), 1, 'the adapter can boot only once');
    const href = await f.page.locator('.pmx-card-actions a').getAttribute('href');
    const target = new URL(href, pageUrl);
    assert.equal(target.pathname, '/booking');
    assert.equal(target.searchParams.get('from'), 'profiles');
    assert.equal(target.searchParams.get('model'), 'Fixture Male');
    assert.equal(target.searchParams.get('role'), 'nightlife_companion');
    assert.equal(target.searchParams.get('lang'), 'en');
    assert.equal(target.searchParams.has('model_id'), false, 'a display-name preference must not be promoted to authority');
    assert.equal(f.queries.length, 1, 'activity and language are presentation/handoff state, not duplicate discovery requests');
    for (const width of [320, 390, 1280]) {
      await f.page.setViewportSize({ width, height: 844 });
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      assert.equal(await disclosure.locator('.mp8-driver-packages:not([hidden]) .mp8-driver-package-grid').evaluate(grid => grid.scrollWidth <= grid.clientWidth + 1), true, 'packages use a wrapping grid, never a horizontal slider');
    }
    assert.equal(f.requests.some(url => url.includes('/search/public-catalog')), false, 'the legacy catalog stays inactive');
  } finally { await f.close(); }
});

test('pending audience change never re-renders the prior audience during language/activity switches', async () => {
  const pending = deferred();
  const f = await fixture(async ({ gender }) => {
    if (gender === 'female') await pending.promise;
    return { body: payload(gender) };
  });
  try {
    await choose(f.page);
    await waitForCards(f.page);
    await choose(f.page, 'female');
    await f.page.waitForFunction(() => /กำลัง|Checking|正在/.test(document.querySelector('[data-status]').textContent));
    await f.page.locator('[data-lang="en"]').click();
    await f.page.locator('[data-role="everyday_companion"]').click();
    assert.equal(await f.page.locator('.pmx-card').count(), 0);
    assert.match(await f.page.locator('[data-status]').innerText(), /Checking|loading/i);
    assert.doesNotMatch(await f.page.locator('[data-results]').innerText(), /Fixture Male|No approved profiles match/);
    pending.release();
    await waitForCards(f.page);
    assert.equal(await f.page.locator('.pmx-card h3').innerText(), 'Fixture Female');
  } finally { pending.release(); await f.close(); }
});

test('unavailable state survives language/activity changes and retry can recover', async () => {
  let fail = true;
  const f = await fixture(({ gender }) => fail ? { status: 503, body: { ok: false, error: 'public_audience_unavailable' } } : { body: payload(gender) });
  try {
    await choose(f.page);
    await f.page.locator('[data-retry]').waitFor({ state: 'visible' });
    await f.page.locator('[data-lang="en"]').click();
    await f.page.locator('[data-role="bangkok_companion"]').click();
    assert.equal(await f.page.locator('[data-bangkok-packages]').isVisible(), true, 'static package terms stay available without claiming an approved model');
    assert.equal(await f.page.locator('[data-bangkok-packages] .mp8-driver-package').count(), 4);
    assert.equal(await f.page.locator('.pmx-card').count(), 0);
    assert.match(await f.page.locator('[data-status]').innerText(), /cannot|unavailable|verify/i);
    assert.doesNotMatch(await f.page.locator('[data-results]').innerText(), /No approved profiles match/);
    fail = false;
    await f.page.locator('[data-retry]').click();
    await waitForCards(f.page);
  } finally { await f.close(); }
});

test('an inverted height range can be corrected and the next request uses the corrected range', async () => {
  const f = await fixture();
  try {
    await choose(f.page);
    await waitForCards(f.page);
    await f.page.locator('.pmx-tools .pmx-more summary').click();
    await f.page.evaluate(() => {
      document.querySelector('[data-filter="min_height_cm"]').value = '190';
      const max = document.querySelector('[data-filter="max_height_cm"]');
      max.value = '180';
      max.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(f.queries.length, 1, 'invalid range must not reach the API');
    assert.equal(await f.page.locator('[data-filter="max_height_cm"]').evaluate(input => input.validity.valid), false);
    await f.page.locator('[data-filter="max_height_cm"]').fill('200');
    await f.page.locator('[data-filter="max_height_cm"]').press('Tab');
    await f.page.waitForFunction(() => document.querySelector('[data-filter="max_height_cm"]').validity.valid && document.querySelectorAll('.pmx-card').length === 1);
    await f.page.waitForTimeout(30);
    assert.equal(f.queries.at(-1).url.searchParams.get('min_height_cm'), '190');
    assert.equal(f.queries.at(-1).url.searchParams.get('max_height_cm'), '200');
  } finally { await f.close(); }
});

test('absent or mismatched authoritative audience metadata fails closed', async t => {
  const cases = [
    ['missing customer gender', { customer_gender: undefined }],
    ['gender mismatch', { customer_gender: 'female' }],
    ['missing enforcement', { customer_gender_enforced: undefined }],
    ['enforcement false', { customer_gender_enforced: false }],
    ['missing audience policy', { public_audience_policy: undefined }],
    ['wrong media policy', { asset_policy: 'legacy' }],
    ['private discovery', { discovery_scope: 'private' }],
  ];
  for (const [label, overrides] of cases) {
    await t.test(label, async () => {
      const f = await fixture(() => ({ body: payload('male', [model()], overrides) }));
      try {
        await f.page.locator('[data-role="sport_activity"]').click();
        assert.equal(f.queries.length, 0);
        await choose(f.page);
        await f.page.locator('[data-retry]').waitFor({ state: 'visible' });
        assert.equal(await f.page.locator('.pmx-card').count(), 0);
        assert.equal(await f.page.locator('[data-sport-packages]').isVisible(), true);
        assert.equal(f.requests.some(url => new URL(url).pathname.startsWith(mediaPrefix)), false);
      } finally { await f.close(); }
    });
  }
});

test('mixed payload excludes Private, unapproved audience and wrong-gender rows', async () => {
  const items = [
    model(),
    model('male', { model_id: 'recPrivateModel0001', display_name: 'Private fixture', scope: 'private', primary_media_id: 'media_private_forbidden', approved_media: [media('media_private_forbidden')] }),
    model('female'),
    model('male', { model_id: 'recMembersOnly00001', display_name: 'Members-only fixture', audience_visibility: 'mmd_members', primary_media_id: 'media_members_forbidden', approved_media: [media('media_members_forbidden')] }),
  ];
  const f = await fixture(() => ({ body: payload('male', items) }));
  try {
    await choose(f.page);
    await waitForCards(f.page);
    assert.deepEqual(await f.page.locator('.pmx-card h3').allTextContents(), ['Fixture Male']);
    assert.equal(f.requests.some(url => /media_private_forbidden|media_members_forbidden|media_fixture_female/.test(url)), false);
  } finally { await f.close(); }
});

test('profile/gallery image sources use only canonical approved photo media IDs', async () => {
  const second = media('media_fixture_male_second');
  const item = model('male', {
    image_url: 'https://forbidden.example/private.jpg',
    photo_url: 'https://forbidden.example/portrait.jpg',
    approved_media: [media('media_fixture_male_cover'), second, { ...media('media_unapproved_source'), media_source: 'unreviewed_upload' }],
    gallery_media: [second, { ...media('media_private_clip'), kind: 'clip' }, { ...media('media_missing_source'), media_source: undefined }],
  });
  const f = await fixture(() => ({ body: payload('male', [item]) }));
  try {
    await choose(f.page);
    await waitForCards(f.page);
    await f.page.locator('.pmx-card-actions button').click();
    await f.page.locator('[data-gallery]').waitFor({ state: 'visible' });
    const srcs = await f.page.locator('.pmx-card img, [data-gallery-body] img').evaluateAll(images => images.map(image => image.src));
    const allowed = new Set(['media_fixture_male_cover', 'media_fixture_male_second'].map(id => apiOrigin + mediaPrefix + id));
    assert.ok(srcs.length >= 3, 'cover and gallery photos are rendered');
    assert.ok(srcs.every(src => allowed.has(src)));
    assert.equal(f.requests.some(url => /forbidden\.example|media_unapproved_source|media_private_clip|media_missing_source/.test(url)), false);
    await f.page.locator('[data-close]').click();
    assert.equal(await f.page.locator('[data-gallery-body] img').count(), 0);
  } finally { await f.close(); }
});

test('a hung discovery request times out and exposes retry without writing anything', async () => {
  const pending = deferred();
  const f = await fixture(async ({ gender }) => { await pending.promise; return { body: payload(gender) }; }, { shortenTimeout: true });
  try {
    await choose(f.page);
    await f.page.locator('[data-retry]').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await f.page.locator('.pmx-card').count(), 0);
    assert.match(await f.page.locator('[data-status]').innerText(), /ไม่สามารถ|cannot|unavailable|无法|timed|เวลา/i);
  } finally { pending.release(); await f.close(); }
});

  const results = [];
  for (const entry of cases) {
    if (options.only && !options.only.some(part => entry.name.includes(part))) continue;
    const subcases = [];
    const started = Date.now();
    try {
      await entry.fn({ test: async (name, fn) => {
        try { await fn(); subcases.push({ name, passed: true }); }
        catch (error) { subcases.push({ name, passed: false, error: String(error.message || error) }); throw error; }
      }});
      results.push({ name: entry.name, passed: true, durationMs: Date.now() - started, ...(subcases.length ? { subcases } : {}) });
    } catch (error) {
      results.push({ name: entry.name, passed: false, durationMs: Date.now() - started, error: String(error.message || error), ...(subcases.length ? { subcases } : {}) });
      if (options.stopOnFailure !== false) break;
    }
  }
  return { passed: results.filter(item => item.passed).length, failed: results.filter(item => !item.passed).length, checks: results.reduce((sum, item) => sum + (item.subcases?.length || 1), 0), cases: results };
}
