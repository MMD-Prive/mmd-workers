# LIFF 2027 · 22 Scenes — Production RC: Signup, Renewal and MY STATUS presentation port

Status: **Draft. Not merged. Not deployed.** Merge and deploy need Per's separate approval.

## Scope
- Presentation port of the v316 (Owner Accepted, QA `d3c5b4c7`, commit `a7fe6665`) scenes 01–09 and 22 into the live `member-pages-worker`: signup, renewal (07, CARE BACK 08, Black Card 09) and MY STATUS.
- Data layer is the existing Production API. The only POST is LINE verification; everything else is a GET read:
  - `POST /member/api/liff/start` with `{ id_token, liff_intent }` (`signup` / `renew` / `status`)
  - `GET /member/api/liff/public-membership/catalog` (public `mmd_member` price)
  - `GET /member/api/liff/private-membership/catalog` (**new, read-only**, see below)
  - `GET /member/api/liff/renewal/offer` (existing renewal offer with its eligibility and price-policy gate)
  - `GET /api/member/app/membership` (existing membership snapshot)
- **Payment OFF.** No call to `/package`, `/payment-intent`, `/public-membership/purchase`, `/renewal/purchase` or any checkout. No grants.
- No QA handler, fixtures, simulated checkout or QA bindings. No MY MMD routing. No new bindings.

## New read-only route
`GET /member/api/liff/private-membership/catalog`, inserted at the head of the live `worker.fetch`:
- reads the existing LINE session with `authenticateSession` (no rotation, no cookie, no write);
- requires the existing private signup rule `isPrivateSignupPackage` (`liff_intent=signup`, `member_exists=false`, `hall_audience_context=unknown`);
- returns prices from the existing reader `readKenjiPrivateSignupCatalog` (authority `canonical_private_signup_catalog_v1`);
- 401 without session, 403 when the rule fails (catalog not read), 503 when the catalog is unavailable, 405 for non-GET.
Verified through the real RC bundle with a local KV and seeded sessions: `private-catalog-result.json`.

## Baseline
Plan baseline is now live Production `member-pages-worker` version `a58c8ed3-58f5-4078-8665-92ad1f581e86` (deployment `f3ce1b6e-3745-4e4d-b041-f79424e70966`, 2026-12-17). The measurements below were taken on `5a1b2c89-9229-4d19-9eeb-29170faa2383`; between the two only `member-flush-discovery.mjs` changed (`659ae6c6…` → `cacaacbf…`). The RC entrypoint was recomposed on the a58c8ed3 export (entrypoint bytes equal 5a1b2c89; export verified 66/66 against the live hashes) with the current `signup22-client.js`; `BASELINE_VERSION` in `compose-signup22.mjs` still names 5a1b2c89 because the entrypoint hash is the same. Exported read-only; 65 code modules + source map verified against `owned-job-3552-release/member-module-manifest.json`. Only `model-console-live-entrypoint.js` changes. The other 64 code modules are unchanged.

| | SHA-256 |
|---|---|
| Before | `fe74f9c36aaa0c802f993f24eeea3bf2f4692f30ae62229bf675069a9e4e971b` |
| After | see `composition-receipt.json` → `after_sha256` |
| Inverse (insertion removed) | equals Before |

The insertion is one contiguous block at the head of `handleLiffMemberShell` (the shell copy that the live `/member/liff` route reaches through `runtime_index_default2` → `worker`). The duplicate `handleLiffMemberShell2` copy is not on the live route and is untouched.

## Entries
`/member/liff?intent=signup&view=signup22`, `?intent=renew&view=renew22`, `?intent=status&view=status22` (also through `liff.state`). Existing live entries (`view=signup`, `intent=renew`, `intent=status`) are **unchanged** and keep their current flows. Making the 22 Scenes pages the default entries (`LIFF_SIGNUP22_ENTRIES`) would hide today's live online purchase and renewal payment while Payment is OFF, so it needs Per's decision.

## Assets
- Heroes 02, 03, 04, 07, 08: existing Webflow CDN from the owner mapping (`docs/design/liff-payment-2027-hero-assets.json`, identical to v316).
- Hero 01 and unmapped heroes (05, 06, 09, 22 and private variants): v316 images, unchanged, served by the same handler at `/member/liff?signup22_asset=…` with immutable caching. If a CDN hero fails to load, its v316 hero is shown, as in v316.
- MY STATUS, unresolved screens only (recovery form and no verified package): `hero-my-status/my-status-hiro.webp`, 640×256, cropped from the owner-approved photo. If it fails to load, the v316 recovery hero is shown.
- Only the signup/renewal/status subset of `assets22.mjs` is embedded (28 files, ≈0.96 MB raw). No payment-scene images. The whole `assets22.mjs` is not inlined.
- Hero 02 WebP (approved conversion): `hero-02-webp/liff-2027-hero-02-public-membership.webp`, 1122×1402 like the original, q95, PSNR 41.7 dB vs the original PNG, 479 KB (was 2.68 MB). Uploaded to the existing Webflow asset `6b23a4f6bbaf6095bf54eb06` (S3 201, ETag = MD5 `0764df174d2cfdc69ff4e6dce3f97cc5`; CDN serves the same 479,226 bytes). The mapping entry for 02 now points to it.

## Known gaps
- Scene 03 (before LINE verification) shows names and terms only; Private prices appear after verification (scene 05), because the private catalog requires a verified session.
- Scene 07 was designed in v316 for the Private world only. A Public-world renewal keeps the same layout and uses the `MMD PRIVÉ` label from scene 02 instead of `SĪGIL`.
- MY STATUS depends on `/api/member/app/membership` answering after `start`; confirm on real LINE.

## Preview upload (version only, no deployment)
`upload-preview-version.mjs` + `preview-upload-plan.json` upload the RC as a new `member-pages-worker` version and never create a deployment. Guards (same as `owned-job-3552-release`): active deployment `f3ce1b6e…` = a58c8ed3 at 100% before and after, latest uploaded version = a58c8ed3 (so `inherit` copies its 62 bindings), all 66 module SHA-256 match the plan, runtime `compatibility_date 2026-06-20`, no flags, `usage_model standard`. Credentials come from `CLOUDFLARE_API_TOKEN` or the local wrangler login and are never printed.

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
- `artifact-regression.json`: **Production Artifact Regression.** Baseline vs RC in Miniflare with outbound network blocked; 31/31 existing routes identical; 22 Scenes pages, assets and the private catalog served through the real routes and decorators.
- `private-catalog-result.json`: private catalog through the real RC bundle (seeded sessions): 200 / 401 / 403 / 403 / 401, session rotation unchanged.
- `signup22.test.mjs`: 21 tests (server, private catalog route, jsdom client flows for signup, renewal and MY STATUS).
- Source Regression Baseline (separate, repo source = `main`, not the Production bytes): `npm run test:member-pages-liff` 760/760.
- `screens-390/`: 16 screenshots at 390px (LIFF stubbed; public catalog = live Production response 690 THB / 365 days; other reads are test data).

## Renewal spend gate overlay (PR #3718 on top of Production)
`renewal-spend-overlay/` holds the four modules that carry the 365-day spend rule onto the Production artifact. Production's `liff-renewal-card.js`, `liff-renewal-eligibility.js` and `direct-renewal.js` differ from `main`, so the #3718 changes were re-applied to the Production bytes instead of copying `main`. `renewal-offer.js` is identical to `main`. `apply-renewal-spend-overlay.mjs` refuses to write unless each input matches the recorded Production SHA-256 (`manifest.json`). `artifact-regression-with-renewal-overlay.json`: the same 31-route comparison with the four overlay modules in the RC side (31/31 identical, no outbound hosts). The upload plan's candidate entrypoint now matches the recomposed RC; the four overlay modules are listed as candidates.
