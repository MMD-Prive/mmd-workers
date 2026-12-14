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
| Implementation regression tests | LOCAL: 73/73 focused restoration tests and 70/70 existing presentation regressions passed; fixture evidence only |
| Staging candidate deployment and readback | Deployed `58c79f5a-0691-4dfb-b212-1673f53ff5c5`; source bytes matched; 20/20 assets and unsigned HTTP/browser gate passed |
| Actual LINE Login → Verify → Dashboard Fold | Failed expected landing in the first user-reported LINE attempt: screenshot shows the legacy Webflow workspace, not r5 Fold; identity exchange and full landing URL remain unverified |
| Public / SĪGIL account isolation; jobs, profile and income | Pending Staging/actual-account evidence; retain existing backend authority |
| Production traffic change | Held until the required Staging and actual LINE evidence passes |

The coordinating task should append its completed validation and candidate receipts here without replacing the original baseline or describing mocks as real-account evidence.

## Staging candidate — 14 December 2026

- PR: https://github.com/MMD-Prive/mmd-workers/pull/3565
- Original Published MY MODEL test entry (failed legacy landing): https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify
- Direct Verify entry for the corrected Staging attempt: https://mmdbkk.com/sigil/model/dashboard/r5-qa
- Fold: https://mmdbkk.com/sigil/model/dashboard/r5-qa/fold
- Stage is a separate Worker on only the exact root and its child paths. Production Login, Dashboard, Console and API route owners remain unchanged.
- Stage source and KV assets were read back; all 20 served assets match the pinned source bytes (CSS path relocation verified). Unsigned browser entry showed the existing LINE verification gate without account/job data.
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

The corrected Staging handoff must therefore preserve `flow=verify` in its fixed return URI and expire only the short-lived `mmd_liff_boot` navigation hint on its Verify GET/HEAD response. The original hint uses host-only `Path=/`; the Staging expiry uses the same scope. Model authentication and selected-job cookies remain untouched. The old primary can then initialize the SDK and restore the Staging secondary path. The public SDK waits indefinitely after successful secondary navigation, so the old generic continuation cannot race it. This remains subject to actual LINE verification.

The direct Staging entry uses the original SDK and canonical exchange; neither caller query parameters nor cookies choose its destination. Already authenticated LINE clients do not receive a manual login call. Missing identity, review-only responses and backend failures retain the existing gates. Production routes, Worker versions and APIs remain unchanged. The unprepared original Mini App URL still passes through the original primary behavior and must not be reported as fixed.

References: [LINE login redirect URI](https://developers.line.biz/en/reference/liff/#login), [primary/secondary redirects](https://developers.line.biz/en/docs/liff/opening-liff-app/), `published-liff-public-metadata.json` and the public SDK observations in `line-redirect-diagnostic.json`. These explain source behavior; they do not substitute for actual account acceptance.

To remove this staging surface, remove only its two exact route records after verifying their current Worker owner. Do not remove or repoint the existing Dashboard wildcard. Preserve both original Production version IDs above.
