# Stored membership terms in the existing history page

Preparation only. This change reuses the existing **MY MMD → History** page and its
existing `detail` text field. It does not add a page, checkout, payment action,
storage schema, entitlement grant, or feature-flag change. No Production deployment
or real payment/login request was performed for this preparation.

## Confirmed serving and data contracts

- Pinned NextLV release: `cfc4d4d3160f9ae804ef8c0d2b78dc1394e4901b0011a08d0bf3dc45a91d37b1`.
  Origin `my-mmd-next-lv-prod-cfc4d4d3160f9ae8`, active v1
  `44805950-3c05-4e08-9762-c38b73ebfc01`.
  Its actual exported `_ssr/history-D1TxAWYX.mjs` renders `e.detail` as React text;
  `_ssr/app-shell-Dd4rnWPi.mjs` preserves it from
  `GET /api/member/app/history`. No frontend change is required.
- Actual Payments v437 `reviewed-membership-write-through.js` stores
  `member_id`, `payment_ref`, `source_ref=payment:<ref>`,
  `package_code`, `capability`, `membership_term`, `start_at`, and
  `expire_at` in the existing Member Entitlements table.
  The new reader uses Pages' existing paginated Airtable GET adapter and the same
  existing table/binding convention.
- The stable member ID comes only from the canonical resolver for the signed LINE
  session. A browser-supplied owner, display name, or email is not a join key.
  Each displayed term also requires the exact original payment reference,
  payment-origin provenance, one unambiguous entitlement row, and valid stored dates.
- `membership_term: "2_years"` proves a stored total of two years. It does **not**
  prove the original bonus component. No bonus is inferred from today's promotion,
  current membership, amount, expiry subtraction, or package label.
- Pending or legacy payments without these stored fields remain unknown. This
  enrichment does not reconstruct an unpaid offer snapshot or unblock checkout.

## Scope and preservation

The helper adds only `detail` to an existing verified payment event. It preserves
the event ID, reference, amount, status, currency, order, and source. An existing
detail is retained. Missing terms, duplicate references/rows, invalid dates,
conflicting owners, and incomplete reads stay unchanged.

One owner-scoped GET reads at most 101 entitlement rows. Hitting that sentinel
withholds enrichment because completeness is unknown. No entitlement/payment row
is written. The existing canonical route's session refresh is unchanged; the
verifier checks that this change adds zero session refreshes.

The existing primary-first history merge is preserved. A detail-only overlay
requires the same ID, payment reference, source, date, amount, currency, and status.
A dashboard row missing its reference stays unchanged even if its fingerprint
collides with a recovered row.

## Actual Production owner

Pages active v622 is `4d199266-9b74-4f82-b2eb-f87b3450b1df`.
The serving path is:

`model_console_live_entrypoint_default → runtime_index_default2 → worker →
fetchBaseWithRenewal → index_default → prepareMyMmdCanonicalEntitlementContext →
readClientBackedHistoryResult`

The special `member-reads-3522.mjs` branch excludes history. The composer therefore
patches the **first** inline reader/bridge and their merge stage. It does not patch
the unused later `...2` copy. The older active bridge gains only the history-specific
session/resolver/profile owner consistency guard needed for this new read.

The maintained source also contains prior unrelated `readVerifiedLineServiceDates`
guards already on main. Those are preserved in source; the composer does not copy
them into the runtime.

## Verification

Portable focused gate:

```sh
node --test member-pages-worker/tests/member-history-receipt-detail.test.mjs
```

Reproducible local live-owner verification (synthetic data only):

```sh
node scripts/verify-production-history-detail.mjs \
  <exact-v622-model-console-live-entrypoint.js> \
  <reviewed-line-recovery-candidate.js> \
  <local-output-directory>
```

The finite verifier executes the complete default-export dispatch with mocked
identity/data boundaries. It checks the final HTTP response when the primary
history already contains the same payment with `detail:null`; cross-owner and
profile mismatches; existing detail and missing-ref collisions; GET-only
entitlement reads; unchanged session refresh count; untouched inactive duplicates;
and byte-for-byte preservation of the reviewed LINE verifier, start handler, and
signup shell.

Input/output SHA-256 pins:

| Input | Before | After |
| --- | --- | --- |
| v622 owner | `dff5f64c9d9df5c33cc47db42c891e0b4248cabafbe85cc77ac90480dc3484ab` | `f09510d768c980d5598e0e848070b510ee9f5e6beb20f57e98c0fb8efdd2976e` |
| LINE recovery candidate | `cf3bb87dfbf2ce0958e08e190cfb93e9caec3e499b1773bcc7b2fb53ecf814a0` | `8fa5a6464001319ca3270d676466f8c53bb0263da339a65f3360ba3e302dd438` |

Runtime helper source SHA-256:
`ab1f4b9b1700df3612c54a71bbf5025e219e2015dabbb3d10ea3470c935eccba`.

The full worker outputs in the local verification directory are temporary evidence
and must not be committed. Commit the maintained source, focused test, small
composer/verifier, this note, and sanitized manifest.

## Existing source references

- [Existing history reader](https://github.com/MMD-Prive/mmd-workers/blob/b9ca3f538997e5f3fbec05584be3481527041cec/member-pages-worker/src/member-app-client-history.js)
- [Existing canonical entitlement bridge](https://github.com/MMD-Prive/mmd-workers/blob/b9ca3f538997e5f3fbec05584be3481527041cec/member-pages-worker/src/my-mmd-canonical-entitlement-bridge.js)
- [Existing stored-term writer](https://github.com/MMD-Prive/mmd-workers/blob/b9ca3f538997e5f3fbec05584be3481527041cec/payments-worker/reviewed-membership-write-through.js)
