# LIFF 2027 · 22 Scenes — Production RC, step 1: Signup presentation port

Status: **Draft. Not merged. Not deployed.** Merge and deploy need Per's separate approval.

## Scope
- Presentation port of the v316 (Owner Accepted, QA `d3c5b4c7`, commit `a7fe6665`) signup scenes 01–06 and 22 into the live `member-pages-worker`.
- Data layer is the existing Production API, used for exactly two things:
  - LINE verification: `POST /member/api/liff/start` with `{ id_token, liff_intent: "signup" }`
  - Public package read: `GET /member/api/liff/public-membership/catalog` (`mmd_member` price and duration)
- **Payment OFF.** No call to `/member/api/liff/package`, `/member/api/liff/payment-intent`, `/member/api/liff/public-membership/purchase` or any checkout. No grants.
- No QA handler, fixtures, simulated checkout or QA bindings. No MY MMD routing. Renewal and MY STATUS are not in this step.

## Baseline
Live Production artifact `member-pages-worker` version `5a1b2c89-9229-4d19-9eeb-29170faa2383`, exported read-only; 65 code modules + source map verified against `owned-job-3552-release/member-module-manifest.json`. Only `model-console-live-entrypoint.js` changes. The other 64 code modules are unchanged.

| | SHA-256 |
|---|---|
| Before | `fe74f9c36aaa0c802f993f24eeea3bf2f4692f30ae62229bf675069a9e4e971b` |
| After | see `composition-receipt.json` → `after_sha256` |
| Inverse (insertion removed) | equals Before |

The insertion is one contiguous block at the head of `handleLiffMemberShell` (the shell copy that the live `/member/liff` route reaches through `runtime_index_default2` → `worker`). The duplicate `handleLiffMemberShell2` copy is not on the live route and is untouched.

## Entry
`/member/liff?intent=signup&view=signup22` (also through `liff.state`). The existing live entry `?intent=signup&view=signup` is **unchanged** and keeps its current purchase flow. Making the 22 Scenes page the default signup entry is a one-line change (`LIFF_SIGNUP22_ENTRY_VIEWS`) that would hide today's live online signup purchase while Payment is OFF, so it needs Per's decision.

## Assets
- Heroes 02, 03, 04: existing Webflow CDN from the owner mapping (`docs/design/liff-payment-2027-hero-assets.json`, identical to v316).
- Hero 01 and unmapped heroes (05, 06, 22, private 04/05/06/22): v316 images, unchanged, served by the same handler at `/member/liff?signup22_asset=…` with immutable caching. If a CDN hero fails to load, its v316 hero is shown, as in v316.
- Only the signup-scope subset of `assets22.mjs` is embedded (25 files, ≈0.84 MB raw). No payment-scene images. The whole `assets22.mjs` is not inlined.

## Missing Production API (blocks prices on SĪGIL scene 03)
There is no read-only LIFF endpoint for private Standard/Premium prices. Today's Production shell also shows those cards without a price. The private catalog is only read inside Kenji's service-authenticated `handleKenjiLineMemberTruth` (`readKenjiPrivateSignupCatalog`). Needed: a read-only GET such as `/member/api/liff/private-membership/catalog` that returns `{ code, price_thb, duration_days }` for `standard` and `premium`. Until then, scene 03 shows names and terms only.

## Reproduce
```sh
node scripts/liff-2027-production-rc/compose-signup22.mjs \
  --baseline <export>/modules/model-console-live-entrypoint.js \
  --out /tmp/rc/model-console-live-entrypoint.js --receipt /tmp/rc/receipt.json
node --test scripts/liff-2027-production-rc/signup22.test.mjs          # unit + jsdom client flow
npm i --no-save miniflare@4                                             # artifact regression tooling
node scripts/liff-2027-production-rc/verify-artifact.mjs --modules <export>/modules \
  --rc /tmp/rc/model-console-live-entrypoint.js --out /tmp/rc/artifact-regression.json
```

## Results recorded here
- `composition-receipt.json`: Before / After / Inverse hashes, asset list with hashes.
- `artifact-regression.json`: **Production Artifact Regression.** Baseline vs RC in Miniflare with outbound network blocked; 25/25 existing routes identical; signup22 page and assets served through the real route and decorators.
- `signup22.test.mjs`: 14 tests.
- Source Regression Baseline (separate, repo source = `main`, not the Production bytes): `npm run test:member-pages-liff` 760/760.
- `screens-390/`: 390px screenshots of every signup scene (LIFF stubbed; catalog = live Production response 690 THB / 365 days).
