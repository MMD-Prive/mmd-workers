# Production LINE recovery preparation — 14 December 2026

## Scope and current state

The owner requested Production readiness after accepting the QA signup/old-receipt flow on v290 ([#3597](https://github.com/MMD-Prive/mmd-workers/pull/3597)). This candidate reuses the bounded expired-token recovery proven by [#3592](https://github.com/MMD-Prive/mmd-workers/pull/3592) and [#3594](https://github.com/MMD-Prive/mmd-workers/pull/3594) in the actual current Production handlers.

This is preparation only. No Production version has been uploaded or activated by this work. Production customer entry remains on LIFF `2010862595-yT4DCEMc`; the accepted QA app remains `2012247942-w3oDpgpB`.

## Concrete gap and correction

The serving Production signup and existing 2027 Home Verify shell reused the LINE SDK's cached ID token after an expired-token rejection. The active Pages verifier collapsed expiration into the generic invalid-token code.

The candidate classifies expiration only from LINE's verifier response and keeps it HTTP 401. Both existing clients then offer a user-requested, bounded fresh login. Same-tab and LINE-to-external-browser recovery retain the original allowed entry/ref context. The navigation-only recovery marker is removed before OAuth. Cancellation, invalid identity and network failures do not start a redirect loop or trigger package/payment actions.

Reachability was verified on the exact Pages export: ordinary start enters `runtime_index_default2 → worker → index_default → handleStart`, and the existing assignment binds `handleStart` to `IdentityPatch.handleStart3`. The active verifier is `verifyLineIdToken3`. The maintained standalone verifier receives the same classification for source parity; replacing that separate deployed module alone would not fix the active signup path.

## Frozen runtime inputs

| Worker | Active baseline | Runtime delta | Preserved scope |
|---|---|---|---|
| member-pages-worker | v622 / `4d199266-9b74-4f82-b2eb-f87b3450b1df` | One module: active entry verifier and existing signup client | 64 other modules; 62 bindings; service-only routing |
| member-dashboard-chat-worker | v868 / `7a929856-c1ad-47f7-af0a-c53fa44068a9` | One module: existing Home Verify shell | 21 other modules; 119 bindings; all 68 routes |

`baseline.json` contains the module, full-inventory and configuration fingerprints. `dry-run.json` records read-only composition against the live exports at 22:59:17 Asia/Bangkok. Large live/generated bundles are not repository inputs.

The current Next LV origin, return allowlists, first Verify page, AD, assets, policy, prices, payment/ref ownership, settlement and entitlements are retained.

## Verification

- Focused tests passed 10/10 with exact live exports, including the actual public start dispatch.
- The portable CI portion covers 9 tests; the additional full-export test runs when `MMD_LINE_RECOVERY_LIVE_DIR` is supplied.
- The full-dispatch expiry test confirms no resolver call, session issuance, gateway write or payment write occurs after the rejected identity.
- Separate-browser tests cover a cached SDK login and an existing app profile; nested encoded return targets are preserved.
- An independent review closed both findings: external-browser recovery state and nested return-value decoding.
- Read-only Cloudflare composition matched both reviewed output hashes, all 87 module inputs, the binding snapshots and the route snapshots.
- Real Production Login acceptance after activation is not claimed.

Existing policy/payment work is reused: [#3312](https://github.com/MMD-Prive/mmd-workers/pull/3312), [#3314](https://github.com/MMD-Prive/mmd-workers/pull/3314), [#3335](https://github.com/MMD-Prive/mmd-workers/pull/3335) and the [existing Production payment acceptance](../../docs/ops/MMD_MEMBER_PAYMENTS_PRODUCTION_ACCEPTANCE_20260919.md). The current backend already handles server-owned package selection, signed checkout, same-reference matching, duplicate proof intake and stored entitlement replay. Job deposit/balance and separate renewal evidence gates are outside this correction.

## Activation procedure after owner sign-off

1. Re-read active/latest versions, module/config/route fingerprints and the exact approved commit; stop on drift.
2. Apply the reviewed pure rewrite functions to each current export. Verify the two output hashes and both full candidate inventories.
3. Upload code-only versions with strict binding inheritance and preserved runtime/settings/assets. Do not rebuild from all of main.
4. Read back the complete uploaded inventories and configuration before activating either version.
5. Activate the Pages backend and then its existing Home client; confirm the exact deployed versions and preserved routes.
6. Record one targeted real Production LINE acceptance. Existing QA acceptance is retained.
7. Rollback targets are the two baseline versions in the table.

The Production history original-term projection is being checked separately against the existing owned history contract and active pinned renderer; this auth-only candidate does not claim that additional projection is implemented.
