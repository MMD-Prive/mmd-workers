# CARE BACK Phase 2: Premium +90 days

Draft only. This PR adds an offline planner and synthetic contracts. It does not read
production records, activate a route, add a privileged workflow, update any expiry,
change payment truth, publish copy or send LINE messages. Do not deploy this PR as
a fulfillment release.

## Existing evidence

The serving Payments version 13198cf8-ff02-474a-a2c5-0e487e9a77ad was verified
at 100% traffic on Nov 28. Its extracted settlement helpers return the original
two-year combined benefit and zero extra bonus days in eligible October and November
synthetic cases. Public campaign copy already advertises the separate 90-day
adjustment. No historical grant receipt was confirmed.

## Launch gates for the next patch

1. Use the same server-owned grant path after verified Premium signup or
   renewal and for historical reconciliation. Final Call covers payments
   starting 27 Nov 2026 00:00 and confirmed before 11 Dec 2026 00:00, Bangkok
   time. Treat payment and confirmation as different evidence; a submission
   date or a new retry timestamp alone cannot qualify. Preserve previously
   earned grants and the earlier renewal-only rules. Keep Premium base terms,
   Standard +180, the separate 1+1 offer and Wish coupons unchanged. Leave
   unknown, reversed, blocked or protected cases out of automatic adjustment.
2. Use one grant per canonical member and campaign, not per payment. Apply
   a revision-guarded effective-expiry update with atomic grant ownership or a
   proven durable retry protocol. Prove no partial write can create a lost or
   double bonus, including a concurrent ordinary renewal. Preserve the original
   paid row and replay evidence; do not post a second paid entitlement, even
   with a different payment reference. The intended adjustment augments the
   current effective Premium expiry, not a sequential row that introduces grace.
3. Before a write, compare a read-only authoritative cohort preview with control
   counts and expiry before/after. Include already-adjusted, ambiguous, skipped
   and recoverable cases. Report counts only in engineering logs; keep member
   identifiers/dates in a restricted operator review, not public artifacts.
4. Stage end-to-end against a verified historical fixture and a newly confirmed
   fixture; check exact expiry in My Status, reruns, split writers and future
   renewals. Read actual downstream access decisions at old expiry +1 second,
   +14 days inclusive and +14 days +1 second. Control cases must preserve
   unrelated grace, blocked and protected access. Verify before production
   approval; keep historical application opt-in by separate guarded operation.

Run: node --test scripts/care-back-phase2-premium-preview.test.mjs

## Final Call implementation boundary

The revised offline cohort planner and evidence adapter are safe to run on a
complete restricted export; they do not apply a bonus. Do not deploy a
paid-date-only change in the shared ordinary promotion policy. The reviewed
proof writer, legacy Premium term adapter and canonical web renewal path can
all interact with term rows. The production gate is no-go until an
authoritative, account-wide grant and expiry update is atomic (or all writers
use a proven equivalent), including retries following an uncertain response.
Airtable Update Record does not offer conditional writes or a timeout commit
lookup; a negative readback is not permission to retry an ambiguous write.
Require separate controlled QA and owner approval before applying historical
changes.
