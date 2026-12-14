# Restore the completed r5 operational Console

The restored R7 Dashboard still linked to the canonical Console, whose current
Production release displayed the previous skin. The R7 SSR Console is a preview
with disabled actions; using that page alone would remove working controls.

This change reuses the completed full Console from the earlier r5 source
package. Its action controller tail is byte-identical to the pinned Production
Console. The original forms, same-origin APIs and backend permission checks
remain in place. The archived Console skin is byte-identical to R7's CSS.
See `source-receipt.json` for the exact source, scripts, styles and asset hashes.

## Routing and behavior

- Stage `/sigil/model/dashboard/r5-qa/fold/job` serves the complete operational
  document before the Fold client renderer can strip its scripts.
- Dashboard, retained Jobs, account menus and Console dock use the same Stage
  route. Selected jobs retain their validated session ID.
- Console recovery uses Stage Verify with bounded `return_to=console`,
  `session_id` and `lang`, then returns to the same job after LINE verification.
  Changing account discards the previous account's job target.
- The original skin stays neutral while loading, without a job, on an unknown
  lane or on an error. This does not grant a Public or SĪGIL entitlement.
- Page exit detaches the view so a late action response cannot restore stale
  authenticated content. BFCache return reloads fresh state without replaying
  any action. The original action-controller tail is unchanged.
- Production code is prepared behind the existing Fold flag. An explicit
  `CONSOLE_HTML_RELEASE=rollback` continues to serve the pinned rollback page.
  No Production Worker or API was deployed for this change.

## Verification

`local-validation.json` records 203 passing integration/runtime tests and 81
passing existing action, travel, decline, payout and backend contract tests.
No tests were skipped. The actual archived inline scripts are executed against
mock APIs for the selected-job action sequence, duplicate submission, backend
payment denial, missing permissions, failures, mismatch and late responses.
No real job, model profile, payment or identity was mutated.

Actual LINE mobile acceptance remains required before Production promotion.
The prior Stage version and both current Production versions are recorded for
rollback. Deployed Stage readback will be recorded separately after upload.
