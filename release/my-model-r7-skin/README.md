# MY MODEL r5 Skin from the supplied R7 package

This restoration uses the MY MODEL server-rendered Fold from the user-supplied R7 archive. The canonical integration supplies authenticated data to the retained renderer. The source files, artwork, typography and layout are copied without modification.

## Source and exactness

- Archive: `MY_MODEL_r5_QA270_VFINAL_2a2ee7a24eb5_P1_R7_LOCAL.zip`
- Archive SHA256: `1e416a53457932b68162f7315261f380017aa679876530cb40dfe721cbfe3f85`
- Source review: `REVIEW-QA270.md`, dated 13 December 2026, marked `LOCAL_TESTED / HOLD / MODEL_API OFF`.
- All **420/420** entries in the supplied `SHA256SUMS.txt` match. This is a read-only integrity check; the package's reported functional test results were not replayed.
- **Five modules and all 33 Worker assets** match the R7 bytes exactly. Complete entry paths, sizes, hashes and prior hashes are in [source-receipt.json](source-receipt.json).
- The existing `r5/r5-lock.json` already matches R7. Repository-only `r5-profile.css` and `r5-original.css` remain available for retained routes.
- `git diff --check` reports one existing R7 formatting detail: a blank line at EOF in `admin-welcome-lane.mjs`. It is preserved so the supplied source hash remains exact.

## Presentation source

`r5/worker/fold-job-pages.mjs` selects the view and verified job rows. `r5-ui.mjs` renders the original masthead, TarT portrait, job card, Fold sections and dock. `fold-copy.mjs` supplies the original three-language copy, including `payout_pending`; `job-diagnostics.mjs` preserves distinct empty, identity and unavailable states. The `verifiedPublicOnly` predicate is provided by the exact R7 `admin-welcome-lane.mjs`; it validates existing evidence and does not grant a job.

The active stylesheet order is `r5-home.css`, `r5-console.css`, `r5-worker.css`, then `r5-language.css`. The language stylesheet restores the compact masthead and original locale controls. The eight TarT images, logos and fonts are the supplied assets.

| R7 view | Source route |
|---|---|
| Dashboard | `/sigil/model/console/fold` |
| Console | `/sigil/model/console/fold/job` |
| TarT | `/sigil/model/console/fold/tart` |

R7's dock links Jobs to `#jobs` and You to `#account`. Retained account-page links and the canonical operational Console are integration concerns outside these exact source files.

## Jobs, empty state and TarT

R7 displays the first verified assigned job from `profile.model.jobs`. Its dashboard portrait remains when that authorized row is closed and still returned by the source. The supplied `QA270/proof/*-03-dashboard.png` and `*-09-dashboard-closed.png` show that persistent portrait after the opening dialog has been dismissed.

An empty verified jobs list uses R7's existing neutral `no_jobs` diagnostic. No persistent empty-state portrait, synthetic job, permission, payout or session is introduced. Binding failures and unavailable job evidence retain their separate diagnostics.

The opening remains unchanged: a 3.2-second dialog using `tart.r5.opening.{world}` in session storage. It is separate from the persistent job portrait. R7's presentation job buttons remain disabled; operational actions continue to require the existing canonical integration.

## Verification scope

The source receipt records archive integrity and exact copying. The exact `admin-welcome-lane.mjs` module supplies the pure predicate; the integration does not wire its QA resolver factories or change runtime authority. No R7 QA Worker or mock service entrypoint, binding or migration was added.

The integration gate passes **189/189**, with no failures or skips, including reproduction of the saved live account factory. Source commit `faf0b85126270b601fb65aeb8dda4927b32ee415` also passes all four CI checks. Direct comparisons against the R7 renderer cover Public, SĪGIL and the neutral no-job view. The browser bridge retains canonical account/history links and the real Console for actions; it does not infer a work lane from history or query parameters.

## Dedicated Stage release

- PR: [#3601](https://github.com/MMD-Prive/mmd-workers/pull/3601)
- Worker: `model-r5-staging-worker` only
- Version: `b4d42054-b64b-4fed-b321-3bd2bc71b0f0`
- Deployed: **14 December 2026, 22:45:19 Asia/Bangkok**
- Source bundle readback: exact SHA256 `ac2a6b98863bdd165052f6457bb7ef2a81ac46b3386729a262205519ee076a91`
- Newly uploaded immutable assets: **11/11** readback hashes match; previous keys are retained
- Verify: <https://mmdbkk.com/sigil/model/dashboard/r5-qa>
- Published LINE entry: <https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify>

Current status: **STAGING_DEPLOYED_NATIVE_LINE_PENDING**. The cloud-browser Verify page reports `line_connection_failed` after one automatic retry. A fresh user LINE sign-in is required; the signed-in Dashboard and native mobile LINE were not accepted in this run. Supplied 390px screenshots remain source mock references, not current live acceptance.

Production Dashboard and Console deployments remain unchanged. Their exact version IDs and the previous Stage version are retained in [production-baseline.json](production-baseline.json). The deployed module, asset hashes, route readback and test status are in [staging-readback.json](staging-readback.json). Do not promote Production until the requested Stage and native LINE checks pass.
