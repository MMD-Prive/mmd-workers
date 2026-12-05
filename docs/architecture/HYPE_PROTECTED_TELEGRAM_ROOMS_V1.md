# HYPE protected Telegram rooms

The Member Entitlements resolver is the membership authority. The protected room check uses the exact verified Telegram user ID, a consumed Client binding, the linked LINE identity and the canonical member ID. It reads only Airtable. Telegram presence is an observation.

| Room | Key | Production chat ID | Membership rule |
|---|---|---|---|
| The Black Room | black | -1003348473234 | Active VIP or Black Card |
| Inner Chamber | svip | -1003578473671 | Active SVIP with explicit Owner source |

An Owner-approved SVIP who has an authorized VIP history can retain existing Black Room access. An active SVIP alone gives no Black Room grant. The source value `manual` alone leaves SVIP approval in review. Ambiguous identities, grace, blocked/revoked status, and expired entitlements cannot produce a new grant. Protected room exceptions go to Owner review. The Telegram worker has no automated ban, unban, removal, or decline path for these rooms.

## Dry-run and Stage

1. From the authenticated HYPE Console, use **Scan Airtable** for aggregate eligibility and identity states. Use the existing owner room preview to compare observed Telegram presence. The scan is bounded and reports partial coverage.
2. Use an isolated Telegram bot credential and two private Staging rooms whose IDs differ from both production chat IDs. Use staging-only Airtable data and an isolated admin binding with a synthetic Client, LINE and member identity. Give the bot the Telegram `can_invite_users` right and configure the Staging webhook to include `chat_join_request`.
3. On the isolated Telegram Worker, bind a separate HypeProtectedRoomState Durable Object and set the staging chat IDs, the specific room switches and `HYPE_PROTECTED_ROOM_TEST_USERS` to the approved test identities. Both room switches default to false. The runtime rejects action requests against both production chat IDs.
4. Bind the test Client and verify a single delivered join-request link. Forward it to a different account and verify the request stays pending. Verify the intended account is approved once. Replay the update and check that Telegram sees no second approval. Repeat with an Owner-approved SVIP and confirm existing Black Room access stays intact.
5. Observe expiry, missing provider data, revoked identities and a disabled room switch. These conditions should neither add nor remove room members. The same invitation link can only be approved for the exact intended, currently verified Telegram user ID.

The existing entitlement lifecycle entry point can enqueue the Telegram check and accepts a Telegram-only scope. A successful Client binding can also enqueue it. The Durable Object performs a daily follow-up for enrolled test identities and records the latest outcome per room. It reserves an invitation before calling Telegram to avoid duplicate sends when a transport outcome is unclear. After invitation expiry or an ambiguous delivery, recovery requires Owner review.

## Rollback

Turn off both protected-room switches first. New requests and daily alarms stop issuing protected room mutations while the switches are off. Keep production actions gated. Roll back the Worker versions using the existing release workflow after Owner approval. The Durable Object migration should remain available until retained staging state is reviewed. Existing room membership is preserved.

The dry-run is an Airtable scan. It does not establish the membership count of either Telegram room. The Owner console shows policy review reasons, the latest 100 access-state transitions per enrolled Staging subject, and outstanding exceptions. Set the same dedicated HYPE_ROOM_OWNER_SECRET on the Staging admin and Telegram Workers for the owner service binding. Only the authenticated Owner console can acknowledge cases or request a recheck. Rechecks go through the same identity, production-room and entitlement gates. A stale decision returns HTTP 409.

The canonical payment approval, reviewed payment and signed renewal writers notify the Telegram service after materialization. Configure TELEGRAM_ROUTER and the matching existing caller secret in Staging. The status of a payment is independent of Telegram availability.

For approvals or VIP-to-SVIP transitions made directly in Airtable, use a Staging-only automation on the canonical Member Entitlements table. Trigger on updates to capability, source, lifecycle, access status or validity dates. Send POST /hype/entitlement-changed to the Staging Telegram Worker with JSON { "recordId": "<trigger record ID>" } and the dedicated HYPE_AIRTABLE_CHANGE_SECRET as a bearer token. Configure HYPE_AIRTABLE_CHANGE_HOST as the exact staging hostname. The endpoint re-reads the record and binding and accepts no caller-supplied eligibility. The automation must never include member names, invite links or Telegram IDs. Both production room IDs are independently excluded from action. A live controlled-account evidence packet is still required before release.
