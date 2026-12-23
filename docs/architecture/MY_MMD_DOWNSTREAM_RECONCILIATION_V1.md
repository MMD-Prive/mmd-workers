# My MMD Downstream Reconciliation V1

Status: implementation contract.

## Authority

`MMD — Member Entitlements` is resolved by `my_mmd_entitlement_resolver_v1`. The resolver snapshot is the only authorization input for new Telegram or Drive access.

Google Drive and Telegram are downstream enforcement / observation systems. Their existing permissions or room membership never create, upgrade, renew, or reactivate an MMD entitlement.

## Lifecycle

- Active / Expiring Soon: current resolver capabilities may produce downstream grants.
- Grace: existing compatible downstream grants may be retained; no new Drive or Telegram grants are created.
- Expired / Blocked / Suspended / Revoked / unknown: downstream private/protected access is reconciled closed.
- Guest Pass, Public Member and Red Card alone never create private Drive access or protected Telegram room access.

## Drive

Only the known Standard and Premium package folders are managed by this reconciler. Drive permissions are inspected to calculate current state, then changed to match the resolver plan. Legacy Drive-to-membership bootstrap is disabled by default and both caller and auth endpoint fail closed unless an explicit migration-only flag is enabled.

## Telegram

Identity is `telegram_user_id`, not username/display name. Protected room mapping is capability-driven. Black Card maps to the configured Black Room; SVIP maps to the configured Inner Chamber. VIP has no default room ID and fails closed until its room canon/configuration is explicitly approved. No room ID is guessed.

## Reconciliation flow

1. Auth reads canonical entitlement records.
2. Auth runs `resolveMemberEntitlements`.
3. Auth asks Drive/Telegram only to observe current downstream state.
4. Auth builds `my_mmd_downstream_reconciliation_v1`.
5. Auth sends explicit grant/retain/revoke actions to downstream workers.
6. Missing bindings, secrets, identity, or downstream observation fail closed; no inferred entitlement is written.

## Lifecycle safety extension (draft, 22 Dec 2026)

Existing Worker: auth-worker, entrypoint `src/my-mmd-line-identity-bridge.js`.
Existing `scheduled` trigger remains minute 07 each hour; existing 500-member cap is a hard ceiling (no partial first-500 action; >500 returns a review/blocking error before any downstream call). Hosted execution/subrequest budget at that ceiling still needs QA. No new Worker, Cron, table or entitlement writer.

### Read-only QA

Existing authenticated `POST /__internal/member-access/reconcile` accepts:
- `{"mode":"dry_run","scope":"lifecycle_batch"}`: read-only candidate list, even with scheduled sweep disabled.
- `{"mode":"dry_run","member_email":"qa@example.com"}`: one exact subject, using the existing shared service secret (do not copy real user data or secrets to logs).
- scheduled mode defaults dry_run unless the explicit apply flag is true.

Dry Run reads paginated canonical entitlements and applicable existing Payments data, observes Drive/Telegram (provider observation only), and returns bounded existing audit preview and review reason. It does not create System — Access Log rows, change entitlements/Points, send invites, delete Drive permissions, or send HYPE messages. Aggregate logs contain counts, not raw identifiers. Candidate IDs remain restricted to the authorized internal response. Local integration uses only synthetic provider fixtures.

### Implementation and explicit limitations

- Canonical resolver stays the authority, terms and Points are not recalculated. Missing/conflicting identity, missing date, unknown or pending entitlement, or protected legacy VIP/SVIP early expiry before 31 July 2028 enter Review; do not infer a 6-month Points privilege ending equals membership expiry. Black Card retains recorded term, not a rewritten 3-year/2-year date. Existing active rights prevent an overlapping grace entitlement from removing a compatible Drive layer.
- For a proposed Drive change, observe exact identity and known managed folders. Revoke candidates require a single direct reader permission, complete exact-email membership Payments evidence, no pending/unknown/newer payment, repeated payment read, and re-read of complete entitlement content immediately before dispatch. Reader role/inheritance rechecked inside the receiver. Owner/editor/writer/commenter, ambiguous permissions, missing folder or unobservable permission stay in Review.
- An approved canonical active entitlement can restore missing Drive access. If canonical renewal appears after a revoke dispatch, a fresh read and observation may restore only the previously removed layer now authorized. Partial/unknown outcomes stay Review; next sweep re-observes instead of replaying stale operations. There is **no transactional cross-provider lock or Airtable conditional write**: pre/post rechecks narrow the race but do not eliminate it. Verify delayed write and payment-intake coverage; retain revoke gate OFF until independent proof of accepted safety.
- Telegram uses current Black Room and SVIP/Inner Chamber policy separately. Inspect both exact rooms. Existing DO independently verifies identity/eligibility, and invite remains queued, not confirmed access. Automatic Telegram removal is deliberately NOT introduced: the existing contract sends removal to owner review. Do not broaden Telegram policy without separately approved design and QA.
- In apply only, existing System — Access Log records the result and review evidence; optional aggregate HYPE alert reuses the configured Telegram target/flow. Alert remains OFF and real delivery and retry/idempotency not verified. Existing non-lifecycle callers remain on the existing route contract.

### Release gates

All new flags default false in source and staging: `LIFECYCLE_RECONCILIATION_APPLY_ENABLED`, `LIFECYCLE_RECONCILIATION_REVOKE_ENABLED`, `LIFECYCLE_HYPE_ALERT_ENABLED`. No release was performed.

Before any proposed QA upload/deploy, read back exact serving versions and bindings and obtain separate approval; existing staging must use synthetic identities/providers only. Before any apply release, establish exact canonical payment stage/status/identity coverage (including LINE slip approval and in-flight writes), legacy rights/expiry ledger, Drive receiver version and direct/inherited role evidence, Telegram room configuration and owner-review acceptance, candidate count and execution-time budget; then review actual read-only results. The source receiver must be updated before allowing the guard to apply; older receivers do not supply permission_safety and are held. A production revoke/notification requires a separate gate and owner approval; rollback/disable flags stop new lifecycle writes, not an undo of any prior external action.

### Evidence

Local exact-source Node tests 52/52: resolver, downstream planner, lifecycle (including actual auth Worker boundary and Drive adapter using synthetic HTTP), audit. All simulated. No bank, Airtable, Drive/Telegram production record touched. No hosted smoke or Production rollout. See Draft PR for GitHub CI state.

## Follow-up: protect legacy Drive permissions (24 Dec 2026)

- An implicit trusted request may not dispatch any Drive removal; the receiver also refuses a revoke without the guarded lifecycle request marker. Explicit apply routes to the existing lifecycle gate instead of the implicit historical branch. A proposed removal is logged for review, never reported as applied.
- Directness requires explicit provider metadata. Omitted or inconclusive inheritance information remains review-only; do not equate a visible reader with authority to delete it. This is intentionally conservative for My Drive. Group rows are not individual grants and never authorize membership recovery or removal. Canonical active entitlements still govern missing individual grants; Google Group membership/permissions are not changed.
- Reject repeated permission pagination tokens and incomplete observations rather than treating failure as an empty ACL. No new Worker, scheduled job, member row, or production activation; apply/revoke remain separately gated.
- The recent 409 attempts do not prove deletion or explain unrelated access requests. Current individual/group permissions, exact requested folder ID, identity and latest entitlement must be reconciled before any real grant or revoke.


## HYPE Telegram Membership Desk (owner decision 24 Dec 2026)

Owner approved HYPE Bot as operational membership desk: hourly status/expiry
review, compare existing Drive and Telegram access, automatically restore
verified missing access, and send owner-only exceptions. MY MMD's canonical
entitlement resolver remains the authority; the Telegram Bot does not
create, renew, change, or infer member entitlements, payments or Points.

- Reuse the existing auth hourly :07 cron, Access Log, Telegram service binding,
  protected-room DO and configured MY MMD alert topic. No parallel registry,
  new cron, new worker or bot token. The opt-in
  `LIFECYCLE_HYPE_MEMBERSHIP_REGRANT_ENABLED` is false in Production & staging
  source. When enabled, the cron selects explicit `grant_only`, independently
  of the old Apply/Revoke flags. Auth service authentication still applies.
- A current, exact, verified entitlement and fresh identity/state recheck
  authorize only missing compatible Drive or Telegram access. Existing Payment
  Approval Flow remains the only way to authorize newly paid/renewed membership.
  Missing/conflicting/pending/legacy evidence remains review-only. Grace, expired
  or blocked membership creates no new protected access. If any removal is
  proposed, grant-only produces Review without dispatching a removal, even
  if another flag permits old apply-mode revocation. No Telegram ban.
- Drive grants are counted as verified only after provider re-inspection of
  every granted layer and a new canonical read; if either differs, retain the
  audit and review, never claim success or replay a stale mutation. Telegram
  invitations are independently re-resolved by the existing protected-room
  bot and marked **queued**, not confirmed room admission. Review outcomes
  do not cause an immediate replay of the grant batch. Later cron re-observes.
- Existing `LIFECYCLE_HYPE_ALERT_ENABLED` is a separate, default-off report
  gate. The scheduled 09:07 Bangkok round sends one aggregate status to the
  existing configured owner alert topic: counts of current, near expiry,
  inactive/blocked, Drive access verified, Telegram invitations queued,
  review and failures; link to existing Internal Admin. No raw names, emails,
  Telegram IDs, payment details, record IDs or customer messages. It is a
  **current round** report, not 24-hour historical statistics. Failed cases
  remain in the Access Log; no immediate alert repeat for every hourly review.
  Manual/scheduled dry_run remains strictly zero external writes, including
  no Telegram sends; QA simulates the actual grant-only path with test identities.
- The release is not an activation approval. Before enabling real grant-only
  or alerts, confirm exact Production versions, configured owner topic (not
  customer rooms), provider access, payment-entitlement coverage, member cap and
  hosted budget, observe a real read-only batch, then get separate Owner approval.
  Both generic Apply and Revoke remain OFF; no bulk member/permission edits,
  no changing Google Groups or creating a member from observed downstream access.
