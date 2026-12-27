# Member connection release follow-up

This release reuses only the existing fixes from PR #3556 and PR #3529 over the active Production snapshot. The existing UI, first LINE Verify page, AD, ownership rules, payment routes and old receipts are preserved.

## Reader

The exact deployed `member-reads-3522.mjs` is composed with the merged #3556 delta. Physical KV retention has a 60-second floor; application expiry and read-grace markers retain their original values. Expiry during lookup performs no write. The complete compiled reader reproduced four original regression failures, then passed all ten #3556 cases after composition. See the pinned manifest, patch and TAP records. The compositor takes an externally exported exact baseline module; it does not fetch customer data or deploy anything.

The previous user's 503 lacks a branch-specific error log, so the missing guard is independently proven rather than a claim about every 503. A fresh real LINE sign-in reached the existing 6366 Home on 15 December 2026 (Bangkok): dashboard/membership returned 200, and the unlinked profile's 404 was handled without granting membership.

## Retry artifact

Download the original sealed artifact 16550741663 from build run 48835602723 and unpack its contents to `retry/original/`. The original ZIP and artifact-lock hashes are pinned in `retry/build-retry.mjs`. Run that script with Node to reproduce all 66 original assets and package files byte-for-byte before applying only the two-line transient-error fix from merged #3529. The original builder and sealer are included with their source provenance. The script emits the new content-addressed candidate; all 109 skin digests and CSS/artwork remain the same. The original 6366 artifact is not overwritten.

## Existing open pages

The maintained gateway source and exact v870 compositor pin the sealed new release. Only the two previous 6366 HTML entries redirect to the current mount, after the existing host/method/feature/binding and cookie-navigation guards. The query string is preserved for real deep links. The authenticated member APIs remain the authority for access. Unknown releases and old static assets do not receive an alias. Other route helpers and the first LINE page are unchanged.

## Deployment boundaries

Pages: one reader module, with all 64 other modules and 62 bindings unchanged. Gateway: one module and the two existing V Final origin/release binding values, preserving 117 other bindings and all 68 routes. New origin: the existing unbundled worker package with its real ASSETS and unchanged SKIN binding; no public workers.dev endpoint or custom routes. Record version IDs, active deployments and hosted acceptance in PR #3612. Rollback restores each captured prior version and its matching bindings together.
