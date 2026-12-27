# MY MODEL r5 same-origin staging

This Worker serves the original r5 presentation under a dedicated child path of
the existing Published MY MODEL LIFF endpoint. It uses the existing LINE SDK and
canonical Model exchange. It contains no QA identity adapter, API proxy, session
issuer, operational action endpoint, database binding or permission override.
An explicit same-origin account-change POST resets browser-session cookies only.

## Release metadata

| Setting | Value |
| --- | --- |
| Worker | `model-r5-staging-worker` |
| Staging routes | `mmdbkk.com/sigil/model/dashboard/r5-qa*` and `mmdbkk.com/sigil/model/dashboard/r5-qa/*` |
| Verify root | `https://mmdbkk.com/sigil/model/dashboard/r5-qa` |
| Fold root | `/sigil/model/dashboard/r5-qa/fold` |
| Fold views | root, `/job`, `/tart` |
| Retained account views | `/jobs`, `/profile`, `/availability`, `/photos`, `/support`, `/more` |
| Asset prefix | `/sigil/model/dashboard/r5-qa/assets/` |
| Enable variable | `MODEL_R5_FOLD_ENABLED="true"` |
| Asset binding | `MODEL_R5_ASSETS`, the reviewed r5 KV asset namespace |
| Published MY MODEL LIFF | `2010864854-N34SgCqq` |

`wrangler.toml` has no routes, workers.dev URL or preview URL. Its default flag is
off. Deployment metadata must explicitly supply the reviewed KV namespace and
enable the stage. Keep the existing Dashboard, Console and `/v1/model/*` route
owners unchanged when attaching the new, more specific stage route. No `www`
route is needed: the existing model session cookie is host-only, and this
preview deliberately accepts only the apex origin.

## LINE and identity

Open `https://mmdbkk.com/sigil/model/dashboard/r5-qa` for the direct staging LINE
test. This existing HTTPS route initializes the Published MY MODEL app using
the same primary SDK options as the production candidate. After initialization,
the stage checks `isLoggedIn()`. If the account is logged out in an external
browser, it calls `liff.login()` with
`https://mmdbkk.com/sigil/model/dashboard/r5-qa?flow=verify` as its fixed
`redirectUri`, then returns before reading a token or exchanging identity. It
never starts explicit external login inside the LINE client. Missing SDK methods
or an unavailable in-client identity show a safe retry state.

The Published Mini App's `concat` redirect mode rewrites that return URI through
the configured primary Dashboard endpoint, with `/r5-qa?flow=verify` nested in
`liff.state`. The existing primary route needs both that Verify flow and an
absent `mmd_liff_boot` navigation hint to run its LINE SDK. Each enabled,
canonical staging Verify GET or HEAD response expires only that host-only hint
using its original `Path=/`, `Secure` and `SameSite=Lax` attributes. It does not
clear authentication or selected-job cookies. Fold, assets, disabled routes,
errors and other methods do not set cookies. Verify remains `private, no-store`.

The unchanged primary SDK follows the secondary redirect to the stage before
its initialization resolves. After LINE returns to the stage, the shared Fold bootstrap
exchanges the LINE ID token at `/v1/model/liff/exchange`. Only a successful
canonical response allows navigation to the fixed stage Fold. Review-required
and failed responses retain the existing verification error gates. The retry
link uses the same direct HTTPS stage root.

The original Published Mini App staging URL,
`https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify`, starts at the
unchanged primary endpoint before this Worker can reset the hint. An existing
hint can therefore still send that entry to the legacy Webflow home pending the
production release. Start the staging test at the direct HTTPS Verify route;
passing that route does not establish that the original Mini App link passed.
Record the original link as a separate unresolved acceptance check.

The Fold browser adapter reads `/v1/model/profile` and
`/v1/model/session/current` on that same origin. The browser sends the existing
`mmd_model_session_v1` cookie at its existing `/v1/model` path. The staging
Worker does not receive or forward that cookie, read its value, alter its domain
or path, or change the API Origin allowlist. Normal canonical login can record
its existing identity audit; this staging presentation adds no writes.

The stage keeps the generic primary Verify script from the production candidate.
Its only script changes are the stage-owned external-login guard immediately
after SDK initialization and the fixed staging Fold destination. Both insertion
anchors must occur exactly once; an unexpected template fails closed. The
production generator and primary routing remain unchanged. Neither query
parameters nor cookies supply the login return URI.
The existing bounded-fetch helper limits headers and JSON parsing to 15 seconds.
Review-required and all 202 responses remain blocked, including conflicting
`ok:true` replies. Late responses cannot navigate after a timeout. Query
parameters, remembered job cookies and user-agent values cannot choose a
different destination within the stage Worker.

## Acceptance and existing primary-context caveats

### Retained account pages

The six account views reuse public HTML captured from the exact saved Production
`digitalDashboardResponse` factory, SHA-256
`9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b`.
`scripts/build-retained-account-pages.mjs` pins that input and records each view's
hash. It does not request a backend or include account data. The Stage renderer
changes only fixed presentation links and the expired-session reverify path.
The canonical `/v1/model/*` scripts and authorization stay unchanged.

Fold uses a fixed Stage account root for these links. Work history and earnings
open the existing `/more#history` view. The original operational Console remains
at `/sigil/model/console`. Ordinary document requests are GET/HEAD, with only an
absent query or one bounded `lang=th|en|zh`; unsupported paths and queries fail
closed. The separate Verify account-change POST is not an operational API proxy.

On 14 December 2026, the real owner-provided LINE session opened Fold, Profile,
Jobs, More/history and the original Console, and returned to Fold. The visible
account had no assigned job or linked history. The expected Model identity still
requires owner confirmation; these empty states do not establish positive job,
Public/SĪGIL lane or income acceptance. Current receipts and PR #3575 are in
`release/my-model-r5-restore/`.

The unchanged primary endpoint has `mmd_liff_boot` navigation state for 120
seconds and selected-job navigation state for 180 seconds. The stage only
expires the former on its dedicated Verify response. Test the direct stage
entry in a fresh context and again after reopening it, including remembered job
state. Record the actual landing path after LINE login; a redirect to the
previous job or normal Dashboard is not a passed stage check. The stage never
interprets remembered job state or uses it to choose a return URI.

Verify the real LINE account reaches the stage Fold, and that its visible lane,
job, profile and earnings links match the existing account. Check invalid or
expired session handling separately. No current session must remain a neutral
empty state; an authorization, review or lookup error must remain an error.
The automated fixtures cover additional Public/SĪGIL and failure cases, but do
not establish that every state was exercised with a real account. Do not trigger
operational job or payout actions merely to test the presentation.

Before any production promotion, keep the production Worker version IDs,
deployment IDs, source artifacts and binding metadata from the release baseline.
The existing Console HTML must remain byte-identical to its saved live artifact;
only the reviewed r5 wrapper and assets may be added. Removing the exact stage route restores its prior
Dashboard route owner; it does not roll back or modify either production Worker.

## Focused local check

```sh
node --test model-r5-staging-worker/test/*.test.mjs
```

This local check verifies route isolation, cookie scope, callback selection and
canonical bootstrap behavior with test doubles. Set `MODEL_R5_LIVE_BASELINE` to
the pinned production `entry.js` to run the same callback transition against the
downloaded live module. Real LINE, deployed assets and production identity
readback remain separate release requirements.
