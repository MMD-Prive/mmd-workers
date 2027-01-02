# Job Confirm → private owner Calendar v1 (draft contract only)

Owner decision 2 Jan 2027: put a Pending job in the owner's Calendar as soon as canonical Job Confirm is issued following official deposit/full-payment verification (not after the Model's LINE link or acceptance, and not dependent on PDF/page rendering); update the same event to Confirmed after authentic Model acceptance. Calendar view is operational, never payment/job truth.

## What has been changed / verified so far
- #4060 merged: owner-only job candidate on LINE slip review; not automatic binding, official money verification, new bill, or production deployment.
- #4061 merged as a release-preparation hold: scoped overlay pinned to production v909; 4/4 workflow, 6/6 job CI succeeded, 2 production jobs skipped. Manifest release_ready:false; official Code/Security Review quota failed. Production v909 verified at 100%, no production upload or deploy.
- Existing official payment flow: Canonical Payment + Proof verified, Session linked, new customer/model Job Confirm links use the active verified payment reference. Model LINE identity verified/linked is not acceptance. Model Job-Model response must show model pay only; customer amounts excluded.
- A single real owner-only Pending Calendar item was added via the authorized owner Calendar connector, no invite. Acceptance monitor updates this existing event; this is an interim operator action, not a production-wide Calendar sync.
- Existing Events Worker serves the D-1 reminder clock (12:00, 16:00 and 19:00 ICT); guard only sends to the assigned verified Model for Confirmed/Accepted jobs; missing acknowledgement never implies work acceptance or cancellation.

## Canonical sequence
1. Customer slip → bind to existing job/payment; ambiguity manual review. Official Verify re-reads paid/verified evidence; no duplicated charge or independent Calendar money authority.
2. Issue canonical Job Confirm pair with correct session/payment reference. Persist server-issued fact even if front-end document fails to render. Project private Pending event keyed by immutable Job ID.
3. Model LINE verification links identity; does not mark job accepted. Model explicit acceptance persists model_ack_at and model_session_state=confirmed/accepted. Update the same event to Confirmed and preserve current schedule.
4. Canonical date/time changes update same event. Cancel/decline/replacement routes to owner review; do not automatically delete a Calendar record. Keep canonical schedule and payment authority in Sessions.
5. Existing Events Worker schedules noon notice, 16:00 reminder, 19:00 owner escalation the day before; no duplicate sender and no customer reminder.

## Scope of this PR
Pure projection only; synthetic tests exercise fail-closed identity of job/session/payment/proof/confirmation, stable event key, no leaked customer details/rates/tokens, Pending -> Confirmed, reschedule/idempotency, cancellation review. This PR does not call Google or write Calendars, does not change existing Worker or flags, does not deploy. Calendar visibility private, no guests, no notifications or Meet links. Manual account link / Calendar credentials must not be copied into Worker or repo.

## Before production wiring
- Select owner-approved Google Calendar connection and confirm audience is owner-only; do not use Family/shared calendar. Use least-privilege credential via existing approved provider flow, no hardcoded token.
- Adapter in existing canonical Job Confirm issuance/verified deposit path and existing Events Worker/outbox. Read canonical session/payment/proof/confirmation, map only authorized fields; do not accept browser claims. Add immutable key -> Google event id mapping with lock/idempotency and lookup of existing event marker before insert; evidence readback after update, retry only safe idempotent operation. Calendar provider failure cannot roll back payments or booking. Require prompt owner escalation if document issuance missing.
- QA complete from verified synthetic payment through issue, provider mock, acceptance, reschedule, old intent, cancellation, reminder acknowledgement. Reuse existing test and guarded receipt/LINE branches. Real QA separate and owner-approved; no live customer record replay, no calendar messages to clients. Release requires Code/Security Review, owner approval, and scoped artifact.
