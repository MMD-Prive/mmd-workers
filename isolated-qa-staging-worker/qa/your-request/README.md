# Kenji / By Your Request — two-account real LINE Login QA

**SEND_LOCKED.** This is the follow-up acceptance path for #3639, not a LINE OA webhook. The existing QA LIFF Login has two explicitly configured subjects. The isolated BFF does not provide a separate Messaging API channel and secret; actual LINE OA message and image-event delivery is not tested by this path. Do not attach the production OA to QA.

## Deployment scope (approval required)

- Current baseline: mmd-isolated-qa-staging version b5201224-1fba-4193-ac98-702afb74668d at 100% (15 Dec 2026). Read live version again before any upload. Preserve all other modules, bindings, routes, assets and traffic. #3640 payment QA is separate; never overwrite its release.
- Export current modules and run `python3 isolated-qa-staging-worker/qa/your-request/compose.py <export> <new-delta-dir>`. It pins exact existing entry, existing private reader and two-account identity helper; outputs only three deltas. Overlay on a verified current export and run tests. No deploy functionality in the composer.
- Existing Admin worker route gains an Owner-only QA mode, including an image GET on its existing API. Admin deploy is a separate explicit Owner approval; no production data or customer-facing UI writes. Existing private service binding KENJI_PAYMENT_QA_EVIDENCE is reused; no new resources or permissions.
- No changes to #3639 production candidate or existing real Inbox. This fixture uses QA_STORAGE under kenji-your-request/v1/, two pre-defined QA requests, strict account-bound session and prompt reference, actual uploaded image bytes and an atomic conditional answer object. The original request is retained. Do not use personal or customer photos, receipts, or real customer requests in QA.

## Actual acceptance — currently NOT RUN

1. Open existing QA LIFF https://liff.line.me/2012247942-w3oDpgpB, authenticate approved primary LINE account. Open the same staging host at /qa/kenji-cta/resume/member/your-request. Must show only QA-C. Open test request, send distinctive answer and a harmless JPG/PNG/WebP test image (max 3 MiB).
2. In separate approved secondary LINE session, repeat. Must show only QA-A. Use different text and image. Attempt a swapped request/prompt and replay; confirm denial and unchanged records. Signed-out access must fail.
3. Owner opens https://mmdbkk.com/internal/admin/my-mmd/your-request?qa_followups=1. Verify exact text, original request references, both actual thumbnails and click-through, distinct photo bytes, no unknown-account data, no customer message. A status label alone is not a pass. Read proof for both accounts before acceptance.
4. Recheck normal By Your Request, Kenji MY STATUS/payment/promotion and send lock. Record version/deployment and anonymized evidence. Do not enable live follow-up without a dedicated signed QA OA webhook, actual message delivery and explicit Owner approval.

## Local tests
`QA_MODULES=<delta-overlay-directory> node --test isolated-qa-staging-worker/qa/your-request/contracts.mjs`
The overlay must contain private-handoff/customer-identity.mjs from the verified baseline. Local tests substitute QA sessions and R2, use actual image bytes, and invoke the existing Admin handler; they are not proof of live LINE Login.
