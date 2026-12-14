# MY MODEL r5 restoration

Owner request: reconnect the existing r5 FINAL presentation to the Production Worker, preserve LINE identity and Public / SĪGIL access, jobs, profile and income, verify Staging and actual LINE first, and retain the current Production versions for rollback.

## What needs restoration

Production `/sigil/model/login` already serves the approved **Login r5 Fold**. The live response captured on **14 December 2026, 15:36:11 Bangkok** contains all four current approved Webflow fragments byte for byte: `webflow/head.html`, `footer.html`, `guide-a.html` and `guide-b.html`. The embedded 57,007-byte PDF also matches its approved hash. Preserve the existing Webflow proxy and Login design.

The approved Login runtime sends unauthenticated users to Published MY MODEL LIFF `2010864854-N34SgCqq`, reads `/v1/model/profile`, and points a verified user to `/sigil/model/dashboard?lang=…`. Restoration belongs at that Worker destination and its existing r5 Fold routes. Reuse the original r5 assets and layout; this is not a new design version.

Identity and business data remain owned by the existing backend. `/v1/model/liff/exchange` and `/v1/model/liff/activate` remain routed to `admin-worker`. Public / SĪGIL presentation follows server-resolved, subject-bound account/job context. Preserve existing operational console actions, profile/media updates, income and history endpoints, and their authorization. This restoration does not require an Admin deployment, credential changes, data migration, Webflow publish or changes to customer MY MMD LIFF IDs.

## Original Production rollback references

The read-only deployment snapshot was captured on **14 December 2026, 15:31:42 Bangkok** (`2026-12-14T08:31:42.986Z`). These are the original saved references, not a guarantee that traffic remains unchanged later.

| Worker | Saved version | Traffic | Purpose |
| --- | --- | ---: | --- |
| `model-dashboard-presentation-worker` | `2da317d0-e3c3-40f4-b66f-44ce4aa8297f` | 100% | Production presentation rollback |
| `model-console-page-worker` | `d93af1c0-4537-4b10-9ea9-c221285fd754` | 100% | Production console rollback |
| `admin-worker` | `d8f02cc3-bd4f-42d7-9c60-e40b2c4de711` | 100% | Reference only; do not roll back for this presentation change |
| `my-model-developing-console-qa` | `34b4e651-4756-4059-9cd5-8a6d9fb17d8d` | 100% | Existing QA reference only |
| `mmd-isolated-qa-staging` | `a5a0c8dd-42e1-4a4b-b8ed-5bbe68bf8183` | 100% | Existing shared Staging reference only |

`production-baseline.json` records deployment IDs, compatibility settings, service bindings and the observed route mappings. Account IDs, route IDs, secret values and personal identifiers are omitted.

### Rollback procedure — recorded, not executed

1. Re-read both Production targets immediately before a release or rollback. If another deployment has changed either target, record it and reconcile that change before replacing traffic; do not undo unrelated work.
2. For a rollback of this restoration, set `model-dashboard-presentation-worker` to **100%** of saved version `2da317d0-e3c3-40f4-b66f-44ce4aa8297f` using the existing deployment mechanism. This returns new entries to the original routing.
3. Set `model-console-page-worker` to **100%** of saved version `d93af1c0-4537-4b10-9ea9-c221285fd754`.
4. Read back the active deployment versions and percentages. Check Login, Dashboard, Console and authentication failure behavior against the saved route inventory. Preserve any more-specific Partner routes.
5. Record and restore only route/binding changes made by this restoration. Version rollback does not reverse route changes or external data writes. Shared Admin, auth and other applications are outside this rollback.

Retain these original versions until the release has passed its agreed checks. Hash receipts for the original live Worker modules are in `source-receipt.json`; the raw live sources are not added to this release folder.

## Source provenance

| Reference | Verification |
| --- | --- |
| `MY-MODEL-Login-r5-Fold.zip`, saved revision 1 | 23,388,999 bytes; SHA-256 `a1e08922268b723d54b5d70627819174843a836bf10af219f4e73c12ba0c7d0c`; all 47 manifest entries matched |
| Live Login HTML | 218,384 bytes; SHA-256 `b6b2d7e642de757d4faa6afa2867c2336240585db23b57322b88c70587f94a8c`; all four approved Webflow fragments embedded unchanged |
| Live embedded guide PDF | 57,007 bytes; SHA-256 `c29a0f02110b95027f2e5f5999a36913a76ead3428deee1734a2d3d20c7f6a4b` |
| `r5/r5-lock.json` | References `MY_MODEL_LV_MAX_COMPLETE_TarT_r5_FINAL.zip`, SHA-256 `19d4d2b5c9849f993c00f8865b6962bf51b715ffcf58fdf72508f21b46061574` |
| `r5/worker/assets/` | All eight TarT r5 portraits and both brand assets matched that lock |
| Existing Fold source | Reused from `r5/worker/r5-ui.mjs`, `fold-job-pages.mjs` and `fold-layout.mjs`; the full referenced archive was not independently materialized in this session |

The Login bundle's `preview/` pages show offline dashboard screenshots. Its `qa/mock.mjs` uses invented accounts and in-memory jobs; `qa/dist` has an explicit loopback-only guard. They are reference material, not Production artifacts. Keep those guards intact. The original server Fold includes read-only presentation controls; operational work must remain connected to the existing server-validated services.

## Release evidence and current status

The owner made Production release conditional on **Staging and actual LINE verification**. Record the deployed candidate version, Bangkok timestamp, account role and observed result for each check. Local or fixture success does not satisfy the actual LINE gate.

| Check | Status in this handoff |
| --- | --- |
| Approved Login/source identity | Verified against saved source and a live public HTTP capture; exact hashes above |
| Original Production versions and traffic | Captured read-only; refresh before any release |
| Implementation regression tests | Latest focused suites passed 157/157 locally with the actual saved Production baseline and no skips. Hosted CI on code head `6493c543a1f81be052eebb99581421965b11f033`: 10 successful checks, deploy skipped, no failures. Later evidence-only heads are separate |
| Staging candidate deployment and readback | Current saved-profile recovery Stage `54dfd253-3211-43ea-90f7-f07bd95d0837` matches its 694,273-byte source readback. Runtime and CSS match their immutable KV hashes. Readback completed at 19:26:46 Bangkok; previous versions and asset keys are retained |
| Actual LINE Login → Verify → Dashboard Fold | Earlier real LINE authentication and authenticated browser navigation were observed. The updated profile controls and TarT frame have not yet passed a fresh native LINE check; the reporting user is unavailable for another capture |
| Public / SĪGIL account isolation; jobs, profile and income | Existing API boundary unchanged. Read-only review confirms the saved canonical profile and linked media still exist. Real assigned-job, cross-account and non-empty earnings acceptance remains pending |
| Production traffic change | Held until the required Staging and actual LINE evidence passes |

The coordinating task should append its completed validation and candidate receipts here without replacing the original baseline or describing mocks as real-account evidence.

## Staging candidate — 14 December 2026

- Current follow-up PR: https://github.com/MMD-Prive/mmd-workers/pull/3582
- Current code and Stage receipt: `profile-read-recovery.json`. The entries below retain the earlier attempts and their separate evidence.
- Original restoration #3565 merged at 17:02:44 Bangkok; account-recovery #3571 merged at 17:37:48 Bangkok. The retained-navigation patch was added after those merges and is reviewed separately in #3575.
- Original Published MY MODEL test entry (failed legacy landing): https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify
- Direct Verify entry for the corrected Staging attempt: https://mmdbkk.com/sigil/model/dashboard/r5-qa
- Fold: https://mmdbkk.com/sigil/model/dashboard/r5-qa/fold
- Stage is a separate Worker on the reserved `/sigil/model/dashboard/r5-qa*` prefix; its handler allows only its Verify, Fold, asset paths and six captured existing account views. Production Login, Dashboard, Console and API route owners remain unchanged.
- The earlier Staging handoff correction source SHA-256 `970977ed02306c778aa85aaaad2ec8015974153f4b2682b65d5955b150cb22eb` (48,612 bytes) matched its deployed readback. The 20 KV assets are unchanged from the previous successful served-byte checks (CSS path relocation verified).
- The official LINE endpoint displayed its smartphone QR handoff. The user then reported scanning that entry in LINE and supplied the screenshot described below. The expected r5 Fold landing failed; Public/SĪGIL work, profile and income acceptance remains pending. Do not promote based on the unsigned checks.
- Ten CI checks passed on implementation commit `dad548ef4367f4225bdbea9292d28840fbf886d3` and evidence commit `f01baece404f224a81a57e69306efd3bedf16eee`; the deployment job was skipped. The later Staging entry correction below requires its own readback and actual LINE evidence.

Acceptance after opening the link in the mobile LINE app: verify the same model account reaches Fold, confirm its current Public/SĪGIL job lane and job details, open the original Console, all-jobs list, Profile, and work history/earnings, and reopen the link. Keep evidence of the actual account and observed landing paths privately; do not add credentials or customer details to this public repository. Canonical operational actions need not be submitted just to inspect the presentation.

### Actual LINE attempt 1 — incorrect landing

On 14 December 2026 the user reported scanning the official Staging miniapp entry and supplied a mobile screenshot. It shows `mmdbkk.com`, the title **MY MODEL · พื้นที่ของคุณ**, a cream **DIGITAL MODEL WORKSPACE** page and a **Made in Webflow** badge. This is the legacy workspace presentation, not the expected r5 Fold. Record the landing check as **failed** and keep Production release held.

The screenshot is WebP, **591 × 1,280 px**, **37,350 bytes**, SHA-256 `a4ef85dc1ad65648725f9e48a2b08c4954e02e439542bce41eaa0f6fae81b11f`. The visible device clock reads `15:59`; the screenshot itself does not establish its capture date or timezone. Only this metadata and observation are recorded here; the raw user screenshot remains outside the public repository.

The full URL, candidate version, model identity, token exchange and API responses are not visible. The on-screen account-connected message does not independently verify authentication or ownership. Do not count LINE verification, Public/SĪGIL permissions, cross-account isolation, job access, profile or income checks as passed from this image. Those checks remain pending a corrected end-to-end attempt with suitable evidence. The image alone does not identify the redirect or cache mechanism responsible for the wrong landing.

### Routing diagnosis and Staging entry correction

The saved Production source reproduces a routing defect: a primary callback with `liff.state=/r5-qa?flow=verify` and the short-lived `mmd_liff_boot` navigation hint selects the Webflow proxy without the LIFF bootstrap. The same synthetic request without that hint selects the bootstrap. `line-redirect-diagnostic.json` records this offline source replay. It proves the router behavior, not the exact cookies or full path on the user's phone.

The first correction was scoped to the existing Staging Verify document: explicit external login with a fixed Staging return URI. It was deployed as `5cd5c3ba-df3a-47b7-bcef-28d40078040b` from commit `01d4170e7954cb7a3a9f4349228dba5d21e3896a`; source SHA-256 `a28c9cc9f49f1137320f1afeb059b3600df354b56680f315641dd767f58888b7` matched the deployed readback. All ten CI checks passed, with the deployment job skipped. Actual browser verification then exposed the additional callback behavior below.

In actual LINE attempt 2, the cloud browser continued an existing LINE account login. The Published MINIAPP normalized the explicit return URI into `/sigil/model/dashboard?liff.state=/r5-qa`. With no nested `flow=verify`, the old primary served the same legacy Webflow page. Canonical Model exchange and r5 Fold were not verified. Only non-sensitive paths and parameter names are retained in `validation.json`; no OAuth values or account details are saved.

That deployed Staging handoff correction preserves `flow=verify` in its fixed return URI and expires only the short-lived `mmd_liff_boot` navigation hint on its Verify GET/HEAD response. The original hint uses host-only `Path=/`; the Staging expiry uses the same scope. In that correction, Model authentication and selected-job cookies remain untouched. The old primary can then initialize the SDK and restore the Staging secondary path. The public SDK waits indefinitely after successful secondary navigation, so the old generic continuation cannot race it. Fifteen local Staging checks passed. Ten CI checks passed for code commit `8f72e877e64d96b94121ea30f156ac89c03cb6c9`, with deployment skipped. Actual account acceptance remains separate. The account-recovery POST described below is a later addition, separate from this earlier GET/HEAD correction.

The direct Staging entry uses the original SDK and canonical exchange; neither caller query parameters nor cookies choose its destination. Already authenticated LINE clients do not receive a manual login call. Missing identity, review-only responses and backend failures retain the existing gates. Production routes, Worker versions and APIs remain unchanged. The unprepared original Mini App URL still passes through the original primary behavior and must not be reported as fixed.

References: [LINE login redirect URI](https://developers.line.biz/en/reference/liff/#login), [primary/secondary redirects](https://developers.line.biz/en/docs/liff/opening-liff-app/), `published-liff-public-metadata.json` and the public SDK observations in `line-redirect-diagnostic.json`. These explain source behavior; they do not substitute for actual account acceptance.

### Actual LINE attempt 3 — correct Staging gate, Model account still required

After Staging version `5f27a630-ab05-4637-8828-74412dd80224` was deployed, the direct entry remained at `/sigil/model/dashboard/r5-qa` and showed the existing canonical `identity_review_required` hold: **MMD กำลังตรวจสอบการเชื่อมข้อมูลเดิม ไม่ต้องสมัครซ้ำครับ**. It did not display the legacy Webflow home and did not grant Model access or enter Fold. This attempt reused the existing LINE browser context, so it does not prove a new full OAuth round trip.

The owner clarified that the earlier test used that browser account and is preparing a different account already used for MY MODEL. Do not link accounts by display name, bypass the review hold, or treat the held account as evidence of a broken Fold. The owner confirmed this is a real Model account already in use, not a test identity. The next acceptance check must use that existing Model account, then verify its Fold, current lane/job, original Console, all jobs, profile and history/income. Production remains unchanged and this PR stays draft until the required evidence is available.

### Account recovery addition — candidate and test status

The existing Verify page now has a candidate for **ใช้ LINE บัญชีอื่น · อีเมล / QR**. The fixed Verify URL with `account=change` opens a chooser that waits for a user gesture before starting LINE initialization or identity exchange. In native LINE, this action opens the fixed chooser in an external browser. In that browser, the button resets the browser's Model session, signs out of the LIFF browser session and starts LINE login with the fixed Verify return URL. LINE supplies its own **Log in to another account**, email or QR choices; the application does not collect LINE credentials or change an account's email.

Document navigation remains GET/HEAD. The candidate adds a narrow POST at the configured Verify root, enabled only with the r5 feature flag and requiring the same origin plus `x-mmd-account-action: restart`. Only the explicit account-change action calls it. Its response expires four browser cookies: `mmd_model_session_v1`, `mmd_liff_boot`, `mmd_model_selected_job` and `mmd_model_selected_job_session`, at their existing paths. The POST makes no backend calls and does not mutate identity bindings, profile, jobs, permissions or income. Existing pending identity exchange is allowed to settle before reset; the reset request and JSON response have a 15-second timeout. Default flag-off behavior and explicit job flows remain byte-identical to the saved Production bundle.

The built candidate is `.build-r5/dashboard-entry-account-recovery.mjs`: **436,168 bytes**, SHA-256 **`c38c8b11e75f2be3e6d1a38f293869a7f1edf79961174ec59f74d591a32fa164`**. It applies **12 declared byte edits** to the saved 422,441-byte live bundle, SHA-256 `9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b`. All other bytes, including the existing live outer Fold overlay, are preserved. This artifact was patched from the pinned live source rather than rebuilt from the repository entrypoint.

| Local verification for account recovery | Result |
| --- | ---: |
| Shared recovery helper, including reset timeout and delayed-response handling | 14/14 passed |
| Production entry integration | 12/12 passed |
| Staging integration, including preserved live-router behavior | 17/17 passed |
| Pinned patch, source parity, reset headers/cookies and unchanged surrounding bytes | 9/9 passed |
| Exact focused CI command run locally: Console 47 + entry 12 + Staging 17 + helper 14 | 90/90 passed |
| Legacy presentation regressions | 70/70 passed |

These rows overlap and are not additive test totals. The CI workflow includes the helper suite and relevant path filters; this records the local command result, not a new hosted CI result. The candidate hash and size were read back locally on **14 December 2026, 17:11 Bangkok**. Whitespace validation passed.

The account-recovery addition is deployed as **`09a4f3a2-4336-4f87-9e5d-ad5826a1c04f`**, from code commit `2c42bf1773db5716058df1a36aec7281118ddb43`. Its 60,266-byte source matches the deployed readback, SHA-256 `e5459256e6ecd1106f7103a7dd65745dd3a0771757e49ae039c9d81880841f2b`. Production Worker versions remain unchanged.

The first query-bearing chooser request selected the Production parent route because the exact Staging route did not match query strings. Updating only that Stage route to `mmdbkk.com/sigil/model/dashboard/r5-qa*` corrected both `account=change` and `flow=verify`; both return HTTP 200 from `model-r5-staging-worker`. All other route records were read back unchanged. The Worker rejects paths outside its approved roots. See [Cloudflare route matching](https://developers.cloudflare.com/workers/configuration/routing/routes/#matching-behavior) and the sanitized route receipt.

**Live browser evidence:** [the account chooser](https://mmdbkk.com/sigil/model/dashboard/r5-qa?account=change) displays the new button. Clicking it opens the actual LINE email/password form; selecting **QR code login** displays the authentication QR, **Generate new QR code** and **Log in with email**. No credentials, OAuth values or QR bytes were recorded. This verifies access to provider email/QR choices; authentication and the return to Fold remain pending the owner.

The owner clarified that the next account is a **real Model account already in use**, not a test identity. After the owner authenticates, inspect its existing Fold, permissions, jobs, profile and income without submitting business-data changes. Production release remains held until these checks pass. All earlier actual LINE observations are retained as historical evidence.

To remove this staging surface, remove only its two exact route records after verifying their current Worker owner. Do not remove or repoint the existing Dashboard wildcard. Preserve both original Production version IDs above.

## Latest retained-navigation acceptance — 14 December 2026, 17:53 Bangkok

The owner completed actual LINE authentication. The authenticated browser reached
r5 Fold and reopened it. Initial Profile navigation returned to the generic Mini
App QR handoff; the original income link also pointed to Jobs instead of the
existing More/history view. Those failures remain recorded in attempt 5.

Stage **`53b104c8-5b9a-4c5a-ae1a-e4297e93134e`** corrects the presentation paths
using the existing UI. Its source is **688,650 bytes**, SHA-256
`61d3723591f692bb13887fc3e669dfd8b74d6d7033ff3ed16cd218ea3f965364`, and matches
Cloudflare source readback. No route was changed in this deployment.

The same signed-in real account then opened Profile, Jobs, More/history and the
original Console, and returned to Fold. Profile and Jobs displayed LINE VERIFIED;
More displayed a Model account name. Both jobs and linked history were empty.
The private identity label and financial fields are not committed here. A private
question asks the owner to confirm the expected identity and empty state before
release. No profile save, availability change, account relink, job action or payout
was submitted.

The production candidate bypasses only the legacy presentation handoff for six
exact static account shells when the r5 feature flag is enabled. It retains the
existing API session scope and 401/403 behavior. Stage serves public HTML captured
from the pinned live factory; it does not impersonate a LINE client or forward
sessions. Fold now points income to `/more#history` and maps account links through
its fixed Stage account root.

| Prepared item | Exact receipt |
| --- | --- |
| Dashboard pinned candidate | 436,870 bytes; SHA-256 `cb15c6d4ccba87e27444402f9aed833086c51c1831f7ae968ed09878e9ed9a10`; 13 declared edits; surrounding live bytes retained |
| Console candidate | 604,706 bytes; SHA-256 `040fc81884a930e0e070ae80359c22c7d9e1d8ef016a8ebfb94c5b655f3976af`; existing Console HTML retained |
| New Fold runtime | 40,977 bytes; SHA-256 `b0d6073098af3c3b99f413f2d748614960045531f9a8969390095a397a906294`; immutable KV readback exact; old key retained |
| Retained shell snapshot | SHA-256 `a6d331df44dc4bcdc519359e4a0201f6518a65469bb21b0ee39bdc5608dc2540`; six original public views; no account data |
| Current review | #3575; exact navigation blobs from source commit `f242bc5c55709f053ef3232ccf70ca62e914cc89` applied onto current main |

Hosted CI for code head **`5a46159df69550a544091b1fd664c4f2365d17f1`** completed
at **17:55:05 Bangkok**: **10 successful checks, deployment skipped, no failures**.
The PR remained open/draft with auto-merge unset. These results apply to that
code head, not automatically to a later evidence-only commit.

The focused local suites passed **107/107**, with **11/11** pinned patch checks
separately. The retained-page **8/8** suite is included in the focused total. A
fresh unsigned executor HTTP probe returned 403 on its first asset request; it is
recorded as incomplete, not as a successful served-byte test. The authenticated
browser navigation and Cloudflare/KV readbacks are separate evidence.

Production Presentation and Console were re-read after the Stage deployment at
**17:45:15 Bangkok** and still serve the original rollback versions at 100%.
Production release remains held pending owner identity confirmation and final
hosted CI. Assigned Public/SĪGIL jobs, real cross-account job isolation, non-empty
history/earnings and a fresh mobile in-client round trip have not been exercised
on this navigation revision; do not report these as passed from an empty account.

## Saved-profile read recovery — 14 December follow-up

After #3580, a real LINE user reached the original r5 Home but reported missing
saved profile data and a blank TarT frame. Read-only canonical data and identity
review confirmed that the saved profile and linked media still exist. The Home
had only displayed the name, and the retained edit form could remain blank and
editable when its profile read failed. The exact cause of that user's Profile
screen has not been reproduced from a live response; do not describe data as
deleted or claim a device check that was not performed.

The follow-up displays saved profile fields inside the existing account Fold,
restores Availability and Photos links, and waits for a complete canonical read
before enabling the existing edit controls. Failed, partial or timed-out reads
leave them locked with a retry message. Original portrait bytes remain unchanged;
the no-job image is anchored inside its existing aspect-ratio frame. Its actual
LINE appearance still requires device acceptance.

See `profile-read-recovery.json` for the updated candidate hashes and validation.
The focused suites, including the actual pinned Production baseline, pass
**157/157**. The Dashboard candidate is again a bounded patch of the saved live
bytes, with **15 declared edits**; it is not a full rebuild of current main.
This supersedes the prepared candidate hashes above, while preserving their
historical receipts. Production deployment remains separate and pending the
outstanding real LINE acceptance; no Model record, LINE binding, job or payout
was changed during this recovery.

At **19:26:28 Bangkok**, code commit
`6493c543a1f81be052eebb99581421965b11f033` was deployed to the isolated Stage as
version `54dfd253-3211-43ea-90f7-f07bd95d0837`, deployment
`00d789eb-2b10-4546-9705-23b61363a4ed`, at 100%. Readback at **19:26:46 Bangkok**
matched the 694,273-byte Worker, 46,495-byte runtime and 5,854-byte CSS hashes in
`profile-read-recovery.json`. Stage settings and bindings remain unchanged.
Both Production targets still serve the original saved versions at 100%.
Hosted CI on that code commit completed with **10 successful checks, one skipped
deploy, no failures**. This is a Stage deployment receipt, not evidence that the
pending native LINE or real job/earnings acceptance has passed. The owner said
the reporting user is working and cannot provide another capture; a later check
can use another authorized existing Model account.
