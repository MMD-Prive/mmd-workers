# Existing approved Flush profiles inside MY MMD

The customer Home had no route to the existing #3526/r5 thumbnail and profile
presentation. This change connects that presentation to the canonical Models
record used by MY MODEL #3601, through the existing Flush approval/release proof.
The owner's final scope is MY MMD only; MY MODEL code, its deployment and model
approval/publication records are unchanged.

## Behavior

- Verified Curated and SĪGIL Home gain one **New models** link, using the current
  runtime world and retained language. Existing Home artwork and booking remain
  in their original components.
- `/my-mmd/profiles?scope=public|private` lists at most nine approved releases.
  A thumbnail and its detail page use the same canonical Models record ID.
- Existing discovery/profile/photo deep links resolve to these same routes.
  The member's own `view=profile` page keeps its original route.
- LINE verification retains a strictly bounded profile return path. Customer
  identity and grants still come from the existing verified session, canonical
  member binding, entitlement resolver and discovery policy.
- Standard/Premium folder rules use the existing discovery authority. The
  booking submission policy is not used to redefine read access.
- Each photograph checks the current Model, Flush run, receipt, approved review,
  linked approved asset, R2 metadata and actual byte hash. It checks them again
  after reading the bytes. Revoked or replaced proof makes the old photo URL
  unavailable. Responses are private and not cached.
- The original r5 rendering/CSS/fonts are reused. Production cards contain only
  approved customer fields and the existing Kenji link. Mock reviews, payment
  grants, cart actions and the QA image registry are absent from the live bundle.

## Observed live data, 15 December 2026, 04:24 Bangkok

The live `mmd-private-model-media` bucket contained **zero** objects under
`new-model-production/v1/main-photo-releases/` (complete listing).

The media registry had three `profile_main` assets: one approved public photo
and two active assets. The approved public photo had no linked Flush review.
All **805 media review records** with `mmd.new_model_production.v1` payloads were
`pending_review`. This is a count of media reviews, not people.

Consequently there is no approved published Flush main photo to use as a real
customer acceptance case. The new reader returns an honest empty list until the
existing approval and publication prerequisites are present. This patch does
not create approval decisions, publication pointers or model records.

## MY MODEL baseline

- #3601 merged as `64ffc824ca0645f30b848f03c1e0e722339220a9`; it restores R7 Fold
  and retains `/v1/model/profile` and `/v1/model/session/current` with the same
  canonical model record.
- The current dedicated MY MODEL Stage has the later #3605 Console correction,
  version `698354e2-7530-47f7-b00c-4fe1e3fa1b67`. This change does not replace that
  worker or promote the model application.

## Deployment composition

The maintained source contains the new dispatch in both `runtime-index.js` and
the actual Wrangler entry `model-console-live-entrypoint.js`. Live production
also contains retained compiled fixes; redeploying the repository wholesale
would not preserve their exact contents.

`build.mjs` therefore composes only the new route over an exact, externally
captured live snapshot, guarded by version and SHA-256. Pages starts from
`506ede7c-a27b-4085-b929-0dccb8cf6533` (v627), Gateway from
`3be3b906-5676-416e-8f76-3cb672baeeac` (v871). All other modules are copied
byte-for-byte. Existing bindings, settings, routes, schedules and durable object
classes must be retained when uploading. Any moved live baseline must be
recaptured and reviewed; the compositor refuses it.

The V Final origin remains
`d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45`.
Only the authenticated Home response gains an external navigation script; the
sealed origin files and membership response remain unchanged. The current
Verify/recovery shell and the Care Back cookie fix are preserved in the live
Gateway composition.

```sh
node scripts/build-member-flush-assets.mjs --check
node scripts/member-flush-profile-link/build.mjs /path/to/snapshot/workers /path/to/candidate
```

The builder emits a manifest of changed, added and byte-identical modules and
rejects mock/fixture dependencies. It does not upload or deploy. The focused
CI workflow covers current discovery rules, approval withdrawal, same-ID media,
Home rerenders, old links, LINE returns, original r5 behavior and live composition.

Local focused gate: **106 tests passed, zero failures/skips**, Node 24.24.0.
All four reused CSS/font files match their original bytes. Candidate composition
preserves 64 Pages modules and 19 Gateway modules byte-for-byte; see
`candidate-manifest.json` for each changed/new module hash. These are code and
synthetic-data checks; a real approved Flush photo acceptance case remains pending.

Mobile smoke passed six offline synthetic cases at 390×844: Public/Private
empty, list and detail; full-screen opening/closing, browser back and language
navigation retained the same Model/scope. There was no horizontal overflow or
browser error (`mobile-validation.json`).

The reader is lazy-loaded only on its bounded route in both source entrypoints.
This avoids pulling the additional discovery graph into unrelated Node 18
contract tests. The original Attention/payment entrypoint tests passed unchanged
under strict module resolution (8 cases); runtime policy logic was not changed.

## Release baseline refresh

Pages advanced from v626 to v627 during the release review. The live readback
confirmed one 215-byte addition in the main module for the existing expanded-tier
discovery-viewer dispatch; all 64 other modules and 62 bindings were unchanged.
The composition now pins that exact v627 module and retains the dispatch before
adding the MY MMD read route. Gateway remains pinned to its current v871 baseline.
This refresh changes release guards and evidence only; the customer feature is
the reviewed #3621 implementation.
