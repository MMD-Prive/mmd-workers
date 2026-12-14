# Public Profiles browser regressions

This explicitly invoked harness renders `profiles-live-api.html` in Chromium. Every document, API, image and other request is intercepted by fixture routes. All catalog rows and images are synthetic; any attempted non-GET request fails the test. The harness never submits Booking intake or contacts the live APIs.

## Run

Prerequisites: Node.js 24, the `playwright` package available to Node, and an installed Chromium browser. This harness intentionally uses `.browser.mjs` rather than `.test.mjs`, so the repository's normal Node test discovery does not acquire an implicit Playwright dependency. Missing prerequisites fail visibly; there is no silent skip.

```sh
node --test webflow/profiles/profiles-api.browser.mjs
```

Playwright uses its installed Chromium by default. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use another installed binary. A native `/usr/lib/chromium/chromium` is also recognized. Set `PROFILES_EMBED_FILE` to test a different full embed file; the default is the adjacent `profiles-live-api.html`.

The timeout case shortens only the browser's 25-second timer through a test scheduler installed before page load. It does not modify the runtime source.

## Shared browser runner

`profiles-api-browser-runner.mjs` exports `runProfilesBrowserTests(browser, html)`. It has no Node imports and can also run in Cloudflare Browser Rendering with its Playwright library. The local `.browser.mjs` wrapper invokes exactly the same runner. Callers should close the browser in a `finally` block.

The result contains each case, its duration, any nested metadata cases, and explicit pass/fail totals. It stops at the first failing group by default; `{ stopOnFailure: false }` runs every group, and `{ only: ['substring'] }` restricts a diagnostic run.

Example Browser Rendering function, after including the runner source without its `export` keyword:

```js
async ({ browser }) => {
  // Include runProfilesBrowserTests here and supply the exact embed HTML.
  try {
    return await runProfilesBrowserTests(browser, html);
  } finally {
    await browser.close();
  }
}
```

## Covered behavior

- Explicit `customer_gender` and `profile=1` requests, without gender-to-orientation inference.
- Preserved display-name, activity and language handoff to Booking.
- Isolation of prior results during audience changes and pending requests.
- Stable unavailable state through language/activity changes, with retry recovery.
- Correction of an inverted numeric range.
- Rejection of missing/mismatched audience and approved-media metadata.
- Exclusion of Private, member-only and wrong-audience rows.
- Canonical approved photo URLs only, including gallery cleanup.
- Bounded request timeout and absence of write requests.

These are browser fixture tests. Live API rollout and authenticated account acceptance remain separate checks.
