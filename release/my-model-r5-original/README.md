# Reconnect the original MY MODEL r5 application

## Problem and change

The recent no-job Home was assembled from Fold presentation pieces rather than
the approved r5 application. Its heading tags, frame, dock and extra hero differed
from the original. An account-page reverify callback also used
`source=model_dashboard_reverify`, which the Fold entry guard did not recognize
and could send back to the older Webflow Dashboard.

This candidate serves the original r5 React Home and its seven other routes from
the preserved `MY-MODEL-Login-r5-Fold.zip` artifact. It adds that one known reverify
source to the existing entry guard. Explicit job/application/Partner destinations
keep their current contracts.

No replacement Home, typography, dock, portrait or empty-state design is created.
Mobile feedback identified that the original no-job view selected a neutral skin.
The deployment now projects only that view's skin onto the existing Public preset,
and permits the existing Home opening/news after a successful profile read. It
keeps the no-job message, null job ID and empty actions; the job hero stays job-only.

## Source receipt

`r5/original/source-lock.json` pins the preserved app, stylesheet and all fourteen
font/brand/artwork files. The original app is retained unchanged at
`r5/original/app.original.js`, including its loopback-only QA bootstrap.

- Original JavaScript: 600,647 bytes; SHA-256
  `51a39b77cc528d496ea7dd1a5b5ea0031845c8030bcacd8a6e7598e92e32cd95`.
- Original stylesheet: 111,800 bytes; SHA-256
  `e42963e6d467cf75a0ea33baf078bc3d5683b7c05d3e1a4194a7f8701916c747`.
- Components/runtime before the QA bootstrap: 599,549 bytes; SHA-256
  `c87a68e18b20ac8bfd0513a47e16b3fcb5aae8f44626cb5ef72f231a6e3c3ea2`.

The full `MY_MODEL_LV_MAX_COMPLETE_TarT_r5_FINAL.zip` archive and TypeScript source
were not found in the available sources. The source claim here is the verified
compiled r5 artifact preserved in the Login Fold bundle, not that missing archive.

The deterministic build adapts ten asset URL literals and replaces only the QA
mounting entry with the deployment entry. One explicitly recorded Home visibility
gate now mounts the original opening/news without requiring an active job, while
requiring a successful profile that is not being fetched. Reversing that gate and
the ten URL edits recovers the exact original component/runtime prefix. The
original components, markup and visual rules are reused. The served CSS rebases its four
resource paths; its served bytes therefore differ from the archived CSS by those
paths only. No global `/assets/*` route is added.

Original routes: Home, Jobs, Profile, Availability, Photos, More, My Card, Support.
The operational Console remains the existing separate document and keeps the
backend-selected session ID.

## Data and account boundary

The deployment entry replaces the original network function with an adapter for
the same authenticated `/v1/model/*` endpoints. It does not create Model records,
change binding or eligibility, infer a private lane, send messages or transfer money.

- A complete canonical profile must load before profile writes are permitted.
  Partial responses and a failed reread cannot become blank editable data.
- Only the two recognized no-job 404 codes become the original empty state.
  Pending/error/malformed responses, conflicting lanes and a different selected
  session remain errors.
- Failed history/media reads cannot become an apparently empty history.
- Authenticated snapshots and pending reads are cleared on account changes and
  pagehide; a restored bfcache document reloads.
- A fresh Home document removes only stale router mask keys before constructing
  the router. Intentional child routes, language and other history state survive.
- The no-job Public visual preset does not assign a model lane, permission, job,
  payment amount or action. Authorized active-job Public/SĪGIL skins remain unchanged.
- Expired sessions return to the existing fixed Verify page. Fold does not start
  a second LINE SDK/token exchange. Published/Review/Developing selection is
  retained on the Production path; the existing Stage Verify stays Published.

The attached `MY-MODEL-r5-Flow-Review.md` remains the broader acceptance reference:
same job across roles, permissions, confirmed payment state, closeout and private
review. This change does not claim those whole-system tests have been rerun.

## Reproduce

Use esbuild **0.25.4** for the original deployment artifacts (the repository's
general esbuild dependency is a different version). Set `MODEL_R5_ESBUILD` to that
binary and run:

```sh
node model-console-page-worker/scripts/build-r5-assets.mjs
node --test model-console-page-worker/test/*.test.mjs model-r5-staging-worker/test/*.test.mjs model-dashboard-presentation-worker/model-r5-fold-entry.test.mjs model-dashboard-presentation-worker/model-account-recovery.test.mjs model-dashboard-presentation-worker/model-r5-account-pages.test.mjs model-dashboard-presentation-worker/model-profile-readiness.test.mjs
```

The pinned Dashboard bundle test additionally requires the previously saved live
baseline via `MODEL_R5_LIVE_BASELINE`; it must be run before a Production release.
The source receipt is emitted to `.build-r5/original-source-receipt.json`.

The recorded local run in `validation-20261214.log` passed **182 tests, 0 failed,
0 skipped**, including the actual original React entry and the pinned live
Dashboard baseline. This is simulated/browser-DOM evidence, not native LINE or
mobile layout evidence.

## Release boundary

`MODEL_R5_ORIGINAL_ENABLED` defaults off. Enable it only on the dedicated
`model-r5-staging-worker` for the current acceptance run. This uses the existing
`/sigil/model/dashboard/r5-qa` route, bindings and canonical APIs. Immutable KV
assets are added by content hash; existing asset keys are not replaced.

At the preflight read, Production remains:

| Worker | Active version kept for rollback |
| --- | --- |
| model-dashboard-presentation-worker | `55cbd82c-e517-427d-8714-8aecf1c0fab2` |
| model-console-page-worker | `d1b856e0-fe27-47c9-9746-039abac5fb40` |

Prior dedicated Stage version:
`54dfd253-3211-43ea-90f7-f07bd95d0837`.

Do not deploy the generic Dashboard rebuild workflow: its live artifact contains
additional retained Fold code. Use the pinned Dashboard patch and preserve ASSETS
when an approved Production release follows successful Stage/mobile/LINE review.
Native LINE and mobile screenshot evidence must be recorded separately from the
simulated tests. No Production release is claimed by this source change.
