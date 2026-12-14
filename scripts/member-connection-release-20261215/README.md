# Existing member connection fixes

Deploy only the already merged member reader TTL fix from PR #3556 and the already merged transient network-error retry fix from PR #3529 over the currently serving approved release. Keep the existing UI, first LINE Verify, AD, ownership rules, payment routes and old receipt data.

## TTL reader evidence

The candidate changes only member-reads-3522.mjs: the physical KV retention has a60-second floor, application expiry/read-grace markers are retained, and expiry during lookup never writes a refreshed record. The complete compiled reader reproduces four baseline failures and passes all ten original #3556 cases after composition. See the pinned manifest and patch. The compositor requires an externally exported exact baseline module; it never fetches customer data or uploads/deploys anything.

The previous user's 503 lacks a branch-specific error log; this is a separately proven missing guard, not a claim that every 503 has this cause. A fresh real LINE sign-in reached the existing6366 Home on15 Dec2026 Bangkok; dashboard/membership reads returned200 and missing unlinked profile404 was handled without granting membership.

Retry candidate and final hosted acceptance will be recorded after the sealed artifact and backward-compatible HTML entry checks complete.
