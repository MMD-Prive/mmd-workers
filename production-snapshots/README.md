# Production snapshots: MY MMD

Byte-exact, read-only exports of the Worker versions serving Production on 2027-01-01 (Bangkok), taken from Cloudflare directly, not from GitHub. Each folder has `modules/`, `SHA256SUMS` and `manifest.json` (binding names, types and targets only; no secret, plain-var or JSON-var values).

These folders are a record for comparison. Nothing deploys from here.

## member-pages-worker `06d56875-04cb-4467-aa5e-8871ffcac28d`

- Deployed 2026-12-31 12:51 UTC ("#4012 CURATED read-only member check"), 100% traffic before and after export. Main module `model-console-live-entrypoint.js`. 68 modules.
- Compared with `main` at the same path (or `member-pages-worker/src/<name>`): **43 same, 22 differ, 3 not in git.** "Differ" means the file in git is not what Production serves; it can be newer unreleased work in git or a change made outside git.

| Status | Module | Git path | Bytes |
|---|---|---|---:|
| differs | `events-worker/src/customer-aftercare-v2.js` | `events-worker/src/customer-aftercare-v2.js` | 16,791 |
| differs | `member-pages-worker/src/direct-renewal.js` | `member-pages-worker/src/direct-renewal.js` | 12,161 |
| differs | `member-pages-worker/src/fixed-tier-expiry.js` | `member-pages-worker/src/fixed-tier-expiry.js` | 700 |
| differs | `member-pages-worker/src/liff-gateway-airtable.js` | `member-pages-worker/src/liff-gateway-airtable.js` | 21,755 |
| differs | `member-pages-worker/src/liff-identity-foundation.js` | `member-pages-worker/src/liff-identity-foundation.js` | 123,084 |
| differs | `member-pages-worker/src/liff-payment-binding.js` | `member-pages-worker/src/liff-payment-binding.js` | 15,602 |
| differs | `member-pages-worker/src/liff-renewal-card.js` | `member-pages-worker/src/liff-renewal-card.js` | 14,579 |
| differs | `member-pages-worker/src/liff-renewal-eligibility.js` | `member-pages-worker/src/liff-renewal-eligibility.js` | 6,577 |
| differs | `member-pages-worker/src/line-id-token-verification.js` | `member-pages-worker/src/line-id-token-verification.js` | 2,086 |
| differs | `member-pages-worker/src/member-app-api-runtime.js` | `member-pages-worker/src/member-app-api-runtime.js` | 58,894 |
| differs | `member-pages-worker/src/member-app-api.js` | `member-pages-worker/src/member-app-api.js` | 9,364 |
| differs | `member-pages-worker/src/member-app-client-history.js` | `member-pages-worker/src/member-app-client-history.js` | 21,054 |
| differs | `member-pages-worker/src/member-email-recovery.js` | `member-pages-worker/src/member-email-recovery.js` | 49,359 |
| differs | `member-pages-worker/src/member-history-recovery.js` | `member-pages-worker/src/member-history-recovery.js` | 53,152 |
| differs | `member-pages-worker/src/renewal-offer.js` | `member-pages-worker/src/renewal-offer.js` | 3,891 |
| differs | `model-console-live-entrypoint.js` | `member-pages-worker/src/model-console-live-entrypoint.js` | 7,261,630 |
| differs | `payments-worker/care-back-premium90-authority.mjs` | `payments-worker/care-back-premium90-authority.mjs` | 8,301 |
| differs | `scripts/care-back-phase2-premium-preview.mjs` | `scripts/care-back-phase2-premium-preview.mjs` | 5,468 |
| differs | `shared/membership-promotion-policy.mjs` | `shared/membership-promotion-policy.mjs` | 9,071 |
| differs | `shared/model-travel-eta.mjs` | `shared/model-travel-eta.mjs` | 4,270 |
| differs | `shared/model-travel-store.mjs` | `shared/model-travel-store.mjs` | 23,949 |
| differs | `shared/payment-notification-outbox.mjs` | `shared/payment-notification-outbox.mjs` | 8,334 |
| not in git | `member-flush-discovery.mjs` | — | 532,969 |
| not in git | `member-reads-3522.mjs` | — | 2,586,528 |
| not in git | `tmib-hima-gallery.mjs` | — | 3,354 |

## member-dashboard-chat-worker `3ddb1838-289b-4c8f-9fbc-f3a3d35b8279`

- Deployed 2026-12-31 11:47 UTC ("#4009 Keep Home 2027 navigation on pending CURATED R5 gallery"), 100% traffic before and after export. Main module `guide-notification-entry.js`. 25 modules.
- Compared with `main` at the same path (or `member-dashboard-chat-worker/src/<name>`): **1 same, 1 differ, 23 not in git.** "Differ" means the file in git is not what Production serves; it can be newer unreleased work in git or a change made outside git.

| Status | Module | Git path | Bytes |
|---|---|---|---:|
| differs | `my-mmd-production-next-lv.js` | `member-dashboard-chat-worker/src/my-mmd-production-next-lv.js` | 18,876 |
| not in git | `care-back-poster.mjs` | — | 381,404 |
| not in git | `cast-portraits.mjs` | — | 199,816 |
| not in git | `curated-releases.mjs` | — | 5,354 |
| not in git | `entry-brand.mjs` | — | 2,142 |
| not in git | `guide-notification-entry.js` | — | 9,219,441 |
| not in git | `home-art.mjs` | — | 4,915,424 |
| not in git | `kenji-discovery.mjs` | — | 2,125 |
| not in git | `kenji-home-link.mjs` | — | 1,706 |
| not in git | `kenji-last-day-offer.mjs` | — | 7,151 |
| not in git | `kenji-live-skin.mjs` | — | 7,338 |
| not in git | `kenji-live.mjs` | — | 9,805 |
| not in git | `kenji-lock-assets.mjs` | — | 572,015 |
| not in git | `kenji-locked-page.mjs` | — | 6,721 |
| not in git | `kenji-sourcing-return.mjs` | — | 1,464 |
| not in git | `liff-home-return-shell.mjs` | — | 114,837 |
| not in git | `locale-art.mjs` | — | 397,832 |
| not in git | `locale-fonts.mjs` | — | 649,466 |
| not in git | `member-flush-presentation.mjs` | — | 144,929 |
| not in git | `member-home.mjs` | — | 17,193 |
| not in git | `member-locale.mjs` | — | 39,338 |
| not in git | `my-mmd-home-return.mjs` | — | 6,249 |
| not in git | `my-mmd-next-lv-pinned-origin.js` | — | 4,049 |
| not in git | `payment-center-locale.mjs` | — | 3,323 |

## Notes
- The two real-format LINE user IDs inside `member-reads-3522.mjs` / `model-console-live-entrypoint.js` are already present in `main`; no new personal data is published here. No tokens or keys were found.
- Static assets: neither Worker has an assets binding.
