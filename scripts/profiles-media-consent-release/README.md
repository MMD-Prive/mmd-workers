# Profiles media consent release

Offline release tooling for [PR #3619](https://github.com/MMD-Prive/mmd-workers/pull/3619), merged as `1354f7967b57144cfef5f2eb33e74edb5435fd20`. The source change makes direct profile-photo requests recheck current nonmember consent before reading R2, while preserving the existing verified-member exception and Model/media restrictions.

## Deployment compatibility

The retained SIGIL deployment predates parts of current main. `compose-sigil.mjs` therefore applies the reviewed, exact replacement of `servePublicModelMedia` from `sigil-patch.json` to that pinned artifact. It preserves every byte outside that function and verifies the inverse replacement. `sigil-proof.json` records the source pins, helper comparisons and scope.

The adapter makes **one** private expanded viewer request. Its verified `memberRef` feeds the existing Model visibility gate, and the same response's `public_member` tier supplies the member consent exception. Nonmembers use the existing canonical application consent helpers with a bounded read. The adapter does not introduce the newer travel or global visibility behavior that is absent from this deployment.

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| Retained baseline, version `7fd55753-7711-4bd0-9125-ca563e9985a5` | 255,476 | `2b96779d96f28a431db744863811d64298255b0fbd503bc3b040b432cb50cdda` |
| Tested SIGIL candidate | 258,435 | `b1cf8191d78007e9c76f30307f451f470c714a08a3b39d58b5ec2549474f1482` |

## Member ingress release dependency

The Member deployment must route only `GET /__internal/booking/discovery-viewer?context=identity&tiers=1` to its existing current reader. That reader supplies verified identity and current tiers. The legacy identity-only handler does not provide the verification marker required by this adapter.

The SIGIL release depends on the coordinated Member ingress change. Its composed runtime proof is recorded separately. The SIGIL QA below uses the existing fictional membership-service fixtures; it does **not** establish that the Member route works in production or that either artifact has been deployed.

## Offline reproduction

Use Node 24 (recorded run: 24.24.0). From the repository root, enter this directory and place the already retained baseline at `baseline/runtime-index.js`. The baseline and generated candidate are release inputs/outputs, not included here. The commands do not download or deploy anything.

```sh
cd scripts/profiles-media-consent-release
node compose-sigil.mjs baseline/runtime-index.js candidate.mjs
PROFILES_MEDIA_CANDIDATE_SHA256=b1cf8191d78007e9c76f30307f451f470c714a08a3b39d58b5ec2549474f1482 \
  node --test --test-reporter=tap compiled-media-consent.test.mjs > reproduced-media-tests.tap
```

The composer rejects baseline or patch drift. The tester verifies the candidate hash, imports its actual `default.fetch`, and blocks external fetches. It uses synthetic Airtable/R2 data and fictional membership responses; no credentials, production records or notifications are involved.

## Recorded result

`compiled-media-qa-receipt.json` and `compiled-media-tests.tap` record **3/3 passing groups**, one run, no failures or skips:

- An emitted approved URL works; consent withdrawal then blocks GET, HEAD and Range before any R2 read.
- Client claims, identity-only responses, empty/invalid tiers, invalid identity verification and unavailable membership service cannot grant the exception.
- Verified fictional `public_member` access works with exactly one expanded read, while Model restrictions, registry revocation and later membership loss still deny access.

The tester is copied unchanged from the reviewed run (SHA256 `9f9f702349eabe5153a01d73a3d9698a247373ee0c0fe229dc6626baebad67d2`). Only local path strings were made relative in the copied receipt; hashes and results are unchanged. Rerun TAP timings may differ. These are offline results, with no live-test claim.
