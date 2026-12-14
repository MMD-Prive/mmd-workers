# MY MODEL r5 same-origin staging

This Worker serves the original r5 presentation under a dedicated child path of
the existing Published MY MODEL LIFF endpoint. It uses the existing LINE SDK and
canonical Model exchange. It contains no QA identity adapter, API proxy, session
issuer, action endpoint, database binding or permission override.

## Release metadata

| Setting | Value |
| --- | --- |
| Worker | `model-r5-staging-worker` |
| Staging routes | `mmdbkk.com/sigil/model/dashboard/r5-qa` and `mmdbkk.com/sigil/model/dashboard/r5-qa/*` |
| Verify root | `https://mmdbkk.com/sigil/model/dashboard/r5-qa` |
| Fold root | `/sigil/model/dashboard/r5-qa/fold` |
| Fold views | root, `/job`, `/tart` |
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

Open `https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify` for the LINE
test. The existing primary endpoint receives `liff.state`. Its SDK initialization
performs the secondary redirect to the stage root. The stage initializes the
same Published app and runs the generic primary Fold bootstrap to exchange the
LINE ID token at `/v1/model/liff/exchange`. Only a successful canonical response
allows navigation to the stage Fold. Review-required and failed responses keep
the existing verification error gates.

The Fold browser adapter reads `/v1/model/profile` and
`/v1/model/session/current` on that same origin. The browser sends the existing
`mmd_model_session_v1` cookie at its existing `/v1/model` path. The staging
Worker does not receive or forward that cookie, read its value, alter its domain
or path, or change the API Origin allowlist. Normal canonical login can record
its existing identity audit; this staging presentation adds no writes.

The stage executes the same generic primary Verify script as the production
candidate; its only script difference is the fixed staging Fold destination.
The existing bounded-fetch helper limits headers and JSON parsing to 15 seconds.
Review-required and all 202 responses remain blocked, including conflicting
`ok:true` replies. Late responses cannot navigate after a timeout. Query
parameters, remembered job cookies and user-agent values cannot choose a
different destination within the stage Worker.

## Acceptance and existing primary-context caveats

The unchanged primary endpoint has `mmd_liff_boot` navigation state for 120
seconds and selected-job navigation state for 180 seconds. Start the first LINE
check in a fresh context or after those existing navigation hints expire, then
test reopening the link. Record the actual landing path; a primary endpoint
redirect to the previous job or normal Dashboard is not a passed stage check.
The stage itself neither clears nor interprets those cookies.

Verify the real LINE account reaches the stage Fold, and that its visible lane,
job, profile and earnings links match the existing account. Check invalid or
expired session handling separately. No current session must remain a neutral
empty state; an authorization, review or lookup error must remain an error.
The automated fixtures cover additional Public/SĪGIL and failure cases, but do
not establish that every state was exercised with a real account. Do not trigger
operational job or payout actions merely to test the presentation.

Before any production promotion, keep the production Worker version IDs,
deployment IDs, source artifacts and binding metadata from the release baseline.
Console candidate bytes must match the saved live `e7fb0ace…` artifact, not the
older repository candidate. Removing the exact stage route restores its prior
Dashboard route owner; it does not roll back or modify either production Worker.

## Focused local check

```sh
node --test model-r5-staging-worker/test/index.test.mjs
```

This local check verifies route isolation and canonical bootstrap behavior with
test doubles. Real LINE, deployed assets and production identity readback remain
separate release requirements.
