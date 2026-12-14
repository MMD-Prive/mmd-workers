# Production LINE recovery and stored membership history — 14 December 2026

## Scope and current state

The owner requested Production readiness after accepting the QA signup/old-receipt flow on v290 ([#3597](https://github.com/MMD-Prive/mmd-workers/pull/3597)). This candidate prepares the existing Production paths for that accepted behavior. It reuses the bounded expired-token recovery proven by [#3592](https://github.com/MMD-Prive/mmd-workers/pull/3592) and [#3594](https://github.com/MMD-Prive/mmd-workers/pull/3594) in the actual current Production handlers.

The LINE recovery source was merged in [#3603](https://github.com/MMD-Prive/mmd-workers/pull/3603) while preparation was ongoing. The stored-history addition is a successor change; the release procedure below composes both into one final Pages artifact and one Home artifact.

This is preparation only. No Production version has been uploaded or activated by this work. Production customer entry remains on LIFF `2010862595-yT4DCEMc`; the accepted QA app remains `2012247942-w3oDpgpB`.

## Concrete gap and correction

The serving Production signup and existing 2027 Home Verify shell reused the LINE SDK's cached ID token after an expired-token rejection. The active Pages verifier collapsed expiration into the generic invalid-token code.

The candidate classifies expiration only from LINE's verifier response and keeps it HTTP 401. Both existing clients then offer a user-requested, bounded fresh login. Same-tab and LINE-to-external-browser recovery retain the original allowed entry/ref context. The navigation-only recovery marker is removed before OAuth. Cancellation, invalid identity and network failures do not start a redirect loop or trigger package/payment actions.

Reachability was verified on the exact Pages export: ordinary start enters `runtime_index_default2 → worker → index_default → handleStart`, and the existing assignment binds `handleStart` to `IdentityPatch.handleStart3`. The active verifier is `verifyLineIdToken3`. The maintained standalone verifier receives the same classification for source parity; replacing that separate deployed module alone would not fix the active signup path.

## Original membership terms through the existing History page

The active pinned Next LV origin `my-mmd-next-lv-prod-cfc4d4d3160f9ae8` remains v1 `44805950-3c05-4e08-9762-c38b73ebfc01`. Its serving `_ssr/history-D1TxAWYX.mjs` already renders server-owned `detail` as React text, and `_ssr/app-shell-Dd4rnWPi.mjs` preserves that field from `/api/member/app/history`.

The existing owned payment-history reader already has the original payment reference but returned a null detail. The candidate fills only that existing field from a uniquely matching stored entitlement: canonical resolver member ID, exact payment reference, and `source_ref=payment:<ref>` must agree. It displays recorded term, start date and expiry, with the reference. It neither calculates historical terms from the current promotion nor invents an additional bonus when the stored term only says two years.

Missing, duplicate, incomplete or conflicting records retain their original output. Existing details and rows without a matching reference are retained. A bounded owner GET reuses the existing Airtable adapter; no payment, receipt or entitlement is written and no payment flag is enabled.

The exact live owner is the **first** inline history reader/bridge. Later duplicate copies remain unchanged. The history-only identity consistency guard runs before the new lookup and existing session refresh. The final primary-first merge receives only the verified detail for otherwise matching items, preserving amount, status, reference and merge priority.

See [history detail evidence](history-detail.md) and [full dispatch manifest](history-detail-manifest.json).

## Frozen runtime inputs

| Worker | Active baseline | Runtime delta | Preserved scope |
|---|---|---|---|
| member-pages-worker | v622 / `4d199266-9b74-4f82-b2eb-f87b3450b1df` | One module: active entry verifier/signup client plus existing history reader/bridge | 64 other modules; 62 bindings; service-only routing |
| member-dashboard-chat-worker | v868 / `7a929856-c1ad-47f7-af0a-c53fa44068a9` | One module: existing Home Verify shell | 21 other modules; 119 bindings; all 68 routes |

`baseline.json` contains the module, full-inventory and configuration fingerprints. `dry-run.json` records read-only composition against the live exports for the combined candidate at 23:16:10 Asia/Bangkok. Large live/generated bundles are not repository inputs.

The current Next LV origin, return allowlists, first Verify page, AD, assets, policy, prices, payment/ref ownership, settlement and stored entitlements are retained.

## Verification

- Focused tests passed 10/10 with exact live exports, including the actual public start dispatch.
- The portable CI portion covers 9 tests; the additional full-export test runs when `MMD_LINE_RECOVERY_LIVE_DIR` is supplied.
- The full-dispatch expiry test confirms no resolver call, session issuance, gateway write or payment write occurs after the rejected identity.
- Separate-browser tests cover a cached SDK login and an existing app profile; nested encoded return targets are preserved.
- An independent review closed both findings: external-browser recovery state and nested return-value decoding.
- Read-only Cloudflare composition matched both reviewed output hashes, all 87 module inputs, the binding snapshots and the route snapshots.
- History helper tests passed 5/5. The full compiled default-export history verifier passed on both v622 and the combined candidate, including original-detail preservation, missing-reference collisions and owner mismatch before reads/refresh.
- The combined verifier confirmed the reviewed LINE verifier, start handler and signup shell remain unchanged by history composition.
- Real Production Login or history acceptance after activation is not claimed.

Existing policy/payment work is reused: [#3312](https://github.com/MMD-Prive/mmd-workers/pull/3312), [#3314](https://github.com/MMD-Prive/mmd-workers/pull/3314), [#3335](https://github.com/MMD-Prive/mmd-workers/pull/3335) and the [existing Production payment acceptance](../../docs/ops/MMD_MEMBER_PAYMENTS_PRODUCTION_ACCEPTANCE_20260919.md). The current backend already handles server-owned package selection, signed checkout, same-reference matching, duplicate proof intake and stored entitlement replay. Job deposit/balance and separate renewal evidence gates are outside this correction.

## Activation procedure after owner sign-off

1. Re-read active/latest versions, module/config/route fingerprints and the exact approved commit; stop on drift.
2. Apply `rewritePages` to the Pages entry, verify the auth intermediate hash, then apply `rewriteProductionHistoryOwner` with the reviewed `historyRuntimeHelpers()`. Apply `rewriteHome` to the Dashboard Home module. Verify the two **final combined** output hashes and both candidate inventories in `baseline.json`; do not activate the intermediate auth-only Pages output.
3. Upload code-only versions with strict binding inheritance and preserved runtime/settings/assets. Do not rebuild from all of main.
4. Read back the complete uploaded inventories and configuration before activating either version.
5. Activate the Pages backend and then its existing Home client; confirm the exact deployed versions and preserved routes.
6. Record one targeted real Production LINE acceptance and the resulting owned history display. Existing QA acceptance is retained.
7. Rollback targets are the two baseline versions in the table.
