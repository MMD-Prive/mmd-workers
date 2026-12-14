# Existing Job Board → MY MODEL r5

Prepared on 15 December 2026 (Asia/Bangkok). This change is implemented and tested on the PR branch; it has **not been released or accepted on native LINE**.

## Result

- The existing r5 Fold and Jobs page open the existing Job Board through `/sigil/model/dashboard/r5-qa/job-board`.
- LINE verification retains the selected Job Board job and language. Board details, the existing interest form, receipt and Update Photos return to r5 using bounded destinations.
- An expired form retains its inputs and selected files while a separate verification tab restores the existing session. It does not automatically resubmit.
- A fresh signed Model handoff replaces an older Board gate. An application already bound to one Model requires that same Model for resume, receipt, upload and submit. A different account receives an explicit hold with account-change recovery rather than a redirect loop.
- A LINE account still awaiting identity review remains on the existing review hold. It is not silently sent to a Board session belonging to an older account. Anonymous Public applications retain the existing explicit owner-review and binding process.
- Applications become work only through the existing owner review, Curated selection, canonical Create Job and signed confirmations. An interest record alone never becomes a Console job.
- The canonical Create Job flow now records the owner's explicit `public_model` / `private_model` compensation lane. The previous missing value made r5 reject an otherwise valid confirmed Session. Existing Sessions retain their assigned lane on reissue; conflicting changes return 409. Missing values from older callers remain `needs_review`.

The original r5 images, fonts, four-item dock and operational Console are reused. This change adds no new app, data store, Airtable schema or permissions.

## Verification

| Scope | Result | Evidence |
| --- | --- | --- |
| Console, r5 Stage, retained account pages and pinned live-baseline contracts | 218 / 218, no skips | Existing suites plus `model-r5-staging-worker/test/job-board-navigation.test.mjs` and `job-board-to-console.test.mjs` |
| Canonical Create Job and Payments contracts | 130 / 130, no skips | `npm run test:create-job-runtime` |
| Public Job Board, forms, attachments, Curated, Telegram and handoff contracts | 122 / 122, no skips | Public suite plus Admin handoff and shared Board links tests |
| Integration and r5 Public tests after rebasing onto Curated #3618 (`ef949e6b`) | 14 / 14, no skips | `job-board-to-console.test.mjs` and `model-r5-navigation.test.mjs` |
| Curated checkout and compensation-lane follow-up | 23 / 23, no skips | Explicit approved-lane mint fixture plus rejection of review-required/unknown lanes |
| Existing workerd/R2 runtime | 1 / 1, no skips | Runtime module manifest includes the two new navigation modules |

These suites overlap; their counts are not a claim of distinct end-to-end cases. Test commands and build digests are recorded in `validation.json`.

The integration test invokes the actual application, owner-review/binding, Curated, Create Job, Payments confirmation, Model API and r5 browser handlers with synthetic in-memory data. It covers photo submission, signed customer/Model acknowledgements, the correct Session in Console, and rejection of another Model or an application ID used as a Session selector. Low-level network calls fail closed before handler imports; no live Airtable, LINE, payment, applicant, client or Session record is created by this test.

The actual live Create Job renderer was inspected read-only and matches `admin-worker/src/create-job-worker-page.js` under the current Worker entrypoint. The new selector is not live yet. Native LINE callbacks, deployed positive-job acceptance and updated 390px/mobile/desktop visual checks remain release acceptance steps. Local DOM integration is not evidence of those live checks.

## Release scope and order

Repository `AGENTS.md` requires Per's explicit approval before merge or deploy. **Merge itself can trigger Public Access production deployment**, so this PR must remain a draft until the scoped release is approved.

Re-read current deployments and preserve their current code, bindings, variables, routes, secrets and service wiring. Do not replace a newer shared-service release with an older full-main bundle. Use the existing code-only release process and validate its inherited baseline.

Admin deployment is manual and owner-gated. The Payments main-push workflow is also triggered by these paths, but its existing confirmation-scope guard currently requires the owner-approved release workflow; preserve that guard. Do not use the legacy automatic Payments pipeline as the code-only release, since it also rotates a service secret and sends a transport message. Those actions are outside this change.

Public's approved merge may release its compatible adapter first. The required dependency is Payments before Admin's new selector, and all three shared-service updates plus the runtime asset before enabling the new Stage entry.

1. **Payments:** canonical writer in `payments-worker/canonical-confirm-link.js`, through `payments-worker/wrangler.merged.toml` (`index.session-paid-projection-wrapper.js`). The plain Payments wrangler file uses an older entrypoint and is not the release target.
2. **Admin:** existing Create Job renderer and API forwarding, through `admin-worker/wrangler.toml` (`src/admin-login-hero-worker.js`). These routes serve the current Worker page; no Webflow publish is needed.
3. **Public Access:** the existing Board/form renderer and signed-identity corrections. r5 navigation is opt-in through `model_ui=r5`; account-ownership corrections also protect existing entry points.
4. **r5 runtime asset:** upload and read back the one new immutable generated Fold runtime key below, retaining all existing keys.
5. **r5 Stage:** update only `model-r5-staging-worker` under the existing `/sigil/model/dashboard/r5-qa*` route. Preserve its live enabled flags and `MODEL_R5_ASSETS` binding. Its checked-in wrangler intentionally has `routes=[]` and disabled flags; plain deployment from that file would close Stage.

The Stage Worker imports the reused Console modules directly. **No release of production `model-console-page-worker` or `model-dashboard-presentation-worker` is required.** No route, namespace, schema or credential migration is part of this change.

Generated `r5-fold-runtime.js`: 54,119 bytes, SHA-256 `d9bd8dd1967ee6604b7641a445985780b928b1798600e024577faf55333bda03`, KV key `r5/d9bd8dd1967ee6604b7641a445985780b928b1798600e024577faf55333bda03`.

## Observed baselines / rollback references

Read-only observations during preparation; re-read before releasing because other work is active.

| Worker | Observed version, serving 100% | Deployment created (UTC) |
| --- | --- | --- |
| `model-r5-staging-worker` | `698354e2-7530-47f7-b00c-4fe1e3fa1b67` | 2026-12-14 16:36:37 |
| `public-access-worker` | `66200e0e-eeb0-45ae-9661-f2b2d70bc8c7` | 2026-12-14 17:30:40 |
| `admin-worker` | `1ec0e471-52f6-401c-964e-e497ea847be8` | 2026-12-14 21:12:31 |
| `payments-worker` | `1d17c9e7-7074-4049-87a9-9130ccf80b18` | 2026-12-13 11:07:34 |

Record the actual versions immediately preceding any approved rollout. Roll back the affected Worker to that recorded version if acceptance fails; retain immutable r5 asset keys for previous versions. The new compensation value uses an existing single-select field (`fldzYGziqLqTQaoaK`); no destructive migration or automatic data backfill is introduced. Reissue validation uses the existing Airtable read/PATCH path and does not claim atomic concurrency protection.

## Acceptance after approved release

- From r5 on LINE, open the Board, select a Public job, confirm LINE and return to that same job. Repeat for Private access and an expired session.
- Resume an existing draft, update photos and return without losing the job target. Verify that a different LINE account cannot read or submit a bound application; confirm the original account restores it.
- Check an unlinked account remains in the existing review state until explicitly bound.
- Using an approved QA job, complete the existing review/selection/Create Job process, choose the compensation lane, and acknowledge as customer and Model. Verify the resulting Session and payout in r5 Console, including no-work and wrong-account states.
- Capture the existing r5/Board/form/Console at 390px and desktop after release. Confirm no route falls back to LV15 and the original assets remain intact.
- Record deployed version IDs, evidence and the actual live result. Do not mark these steps passed from the offline test suite.
