# Job-specific partner model selections

The Webflow page at `/partner/model-selection` displays one reviewed shortlist through a temporary link. It contains no model inventory or job data before validating that link.

The owner workspace is `/internal/admin/model-selections`. Its existing `mmd_admin_gate_v1` session is verified by the deployed admin worker through a service binding; this Worker holds no copy of the admin login secret. The owner reviews Airtable job history, selects exact photos, confirms they contain no private contact or payout details, and explicitly grants preview/download permissions for this job.

## Runtime

- `ADMIN`: service binding to `admin-worker`.
- `SHORTLIST_STORE`: existing private `mmd-private-model-media` R2 bucket, exclusively using `partner-shortlists/v1/` keys.
- `IMAGES`: Cloudflare Images binding, used once per imported photo to store an aspect-preserving preview bounded by 720 × 960 pixels. Import fails if the preview cannot be prepared.
- `BUILD_SHA`: release commit identifier for response verification.
- `src/worker.js`: entry point and owner-page gate.
- `src/index.js`: record, token, media, brief and selection API.
- `src/owner-page.js`: owner workspace.

The six narrow routes in `wrangler.toml` own only the shortlist APIs and owner workspace. Webflow continues to own the partner page. Existing Partner, Booking, payment, session, LINE and customer-discovery contracts are unchanged.

## Access and storage

The link uses `#s=<opaque-id>&t=<random-token>`. The page captures it before loading the app, removes the fragment from browser history, and keeps access only in that tab's session. API requests put the token in an Authorization header. Tokens are 256-bit random values; storage contains only SHA-256 hashes.

Every view, write, image preview and download rechecks the current record, token, state and expiry. Revocation and token rotation invalidate old access. Partner previews use private resized snapshots; original bytes are served only through the explicitly permitted download or owner route. Original source images and review flags remain unchanged. A previously downloaded file or screenshot cannot be recalled by closing its link.

Partner JSON has an explicit field allowlist. Owner payout caps, source/canonical IDs, contacts, slips and customer history are not included. Image approval must also inspect text inside the image itself: preserving authorized bytes cannot automatically remove printed private details.

Owner changes and partner submissions use R2 conditional ETags and revision numbers. Repeated identical selection submissions reuse their receipt. Replacing/removing selected photos clears the current selection while retaining private idempotency receipts.

## Validation and release

Run `npm test --prefix partner-shortlist-worker` and the adjacent Webflow DOM tests. The GitHub `Partner shortlist` workflow runs backend, owner and customer-page tests. Read back deployed bindings/version and verify the routes before publishing the Webflow page.

Generate the Webflow head/footer from the source in `webflow/partner/model-selection`. Update only page `6ae5a6835ffcb4a3740e0fdd` on site `68f879d546d2f4e2ab186e90`; use page-only publication when available. A full-site publish would include unrelated pending changes and is a separate decision.

Initial record provisioning may use exported `buildRecord(input)` through authenticated Cloudflare R2 management. Persist only its `record` at `PREFIX + 'records/' + record.id + '.json'`; return the separate raw token to the owner through the private delivery channel. Never commit job records, tokens or image bytes. There is no unauthenticated seed route.

### Explicit management import encoding

Authenticated owner-management tooling may import authorized image snapshots when its R2 transport supports ASCII bodies but cannot set custom metadata. This path is explicitly selected by `storageEncoding: "base64"` on each private original-photo or preview variant. Existing browser imports remain binary and retain all their size, content-type, hash-metadata and shortlist-association checks.

For this explicit encoding, store canonical padded RFC 4648 base64 with no whitespace at the existing private media or preview key and set R2 `httpMetadata.contentType` exactly to `application/x-mmd-base64`. The private variant's `bytes`, `contentType` and `sha256` describe the **decoded image**, not the transport text. Originals allow JPEG, PNG or WebP up to 10 MiB; partner previews require a separately prepared WebP image up to 2 MiB. Prepare previews with the same aspect-preserving 720 × 960 bound. The read path checks physical size, bounded input, canonical encoding, decoded length, image signature and actual SHA-256 before serving bytes, including for HEAD requests. Missing or invalid previews never fall back to originals.

Keep source provenance, the source-content hash, the basis for model identification, and the owner's job-specific photo/download grant in the private record. Preserve the actual review state; a supplied photo alone does not establish job history, availability, orientation or price. Upload and verify both variants before publishing the corresponding record change, and use the current revision/ETag to prevent overwriting concurrent updates. Neither provenance nor encoding details are projected to the partner. This compatibility adds no HTTP import route, authentication alternative or public asset URL.

## Operating the page

Create the job with the known brief, budget, private payout cap and expiry. Unknown time, location and duration remain empty until the partner supplies them. The partner may submit a brief while the owner reviews photos. Available model photos alone do not establish current availability, orientation, service scope or price.

From the owner workspace, select the job, search its reviewed model, select permitted images and display fields, and save. The existing temporary link receives those reviewed choices. Closing the link stops future access to its information and images.


## Curated Selection — standalone group presentation

Continues the existing Matching and Partner Shortlist work in PR #3560. The Owner selects exact reviewed applicant photos (up to 4 per model and 20 total), supplies a shared brief, and creates 3–5 named participant links. A participant opens the presentation directly in a browser; no MY MMD page, membership session, LIFF login, member service binding or V Final release is needed. The underlying active request remains the authority for the job and canonical client.

### Owner flow

1. Open the existing By Your Request queue, match candidates, review their exact photo slots and display names, and record permission to present every chosen model to the whole group. Only submitted, consented, reviewable Public recruitment applications qualify. Callback inquiries and Private profiles are excluded.
2. Set a shared title/brief, a maximum of 1–5 ranked choices per participant, and 3–5 participant labels and exactly one primary customer. Add each participant's specific brief when useful. Labels must be distinct. The form starts with 3 participants, with the first selected as primary until the owner changes it.
3. Generate once. Copy each person's separate invitation from the response. Invitations use the existing `/partner/models?curated=selection` route, with the presentation ID, participant ID and a random 256-bit token in the fragment. Store token hashes only; a link can be rotated for one participant without deleting her or his response.
4. Use **Presentation · ผลการเลือก** on the request card to inspect all participant statuses, ranked choices and notes, plus the number of distinct submitted participants selecting each model and choosing that model first. Drafts are explicitly labelled and excluded from totals. This control remains available after the request closes.
5. Closing a presentation stops participant access while preserving received responses for owner review. Links expire after 3 days. Expired/revoked presentations cannot be re-opened by retrying generation. No links or messages are sent automatically.

### Participant flow and isolation

- Each invitation controls exactly one participant, with the shared job brief and that participant's own instructions. Participants cannot see another person's identity, draft, response or token, issue links, inspect the owner's aggregate, or book. Only the owner-designated primary customer has the separately guarded payment step below.
- Select and rank up to the configured limit, add notes, save a draft, and submit. A participant can revise before expiry; the primary customer's payable selection locks once verified funds, applied credit or payment evidence exists. **ยังไม่มีคนที่ตรงโจทย์** is an explicit response and requires an explanation; it is distinct from pending or an empty draft.
- Writes use a participant revision and operation receipt. Bounded R2 ETag retries merge different participants' concurrent submissions without overwriting another response. An outdated tab for the same participant is rejected for review. Duplicate operations do not add votes.
- Only downscaled WebP previews are served. Source photo hashes/consent and the request binding/status are checked on every participant read, image load and write; unavailable authority fails closed. Original media, contact details, source provenance and private payout data are never projected.
- The page removes bearer fragments before loading assets, keeps recovery credentials in tab session storage scoped to the presentation **and participant**, revalidates on back/forward restore, and uses no third-party analytics. The bearer link is an invitation, not identity verification: anyone it is forwarded to can act as that participant. Already viewed images or screenshots cannot be recalled.

### Primary customer: 20% deposit, 80% balance and recovery

The owner may attach an **already issued job invoice** using its Session ID and the exact reviewed set of models it covers. The owner confirms that the invoice corresponds to this selection. The attachment stores only the Session ID, approved model IDs and review time. It is immutable; a different bill cannot silently replace it.

- The Admin service bridge re-reads the unique Session, its exact canonical Client, trusted customer confirmation URL, current Payments Client links, verified ledger and payment evidence. It uses read APIs only. It neither creates a bill nor changes existing deposit policies, activates payments or sends notifications.
- A quote qualifies only when its authoritative customer total and deposit satisfy **exactly 20% / 80%**. A public job's model compensation is not the customer price. Discount/travel cases, held jobs, ambiguous ownership, cancelled jobs, mismatched amounts or unavailable evidence do not receive a pay button.
- After the primary customer submits the approved model set, the presentation displays both the deposit and planned 80% balance immediately, with the remaining live balance separately when needed. Balance due timing follows the existing quote (`before_start` / `after_work`) and does not invent a calendar deadline.
- Only that primary invitation can read payment data. The existing signed `/sigil/pay?t=…` Checkout is opened only after a fresh payable-state read. Pending proof, verified payments and completed balances suppress repeat payment. The underlying Checkout remains the final payment authority.
- A signed `/sigil/recovery?t=…` link gives the primary customer an existing return/help path for the same job. Rotating an invitation preserves the bound invoice and response. Other participants can continue responding without seeing the payment amount or links.
- Without an issued invoice, or when the customer's selected set differs from its reviewed coverage, the page truthfully shows that the quote needs review. No amount is calculated from uploaded photos or the recruitment listing. Selecting a model alone never charges money.

### Integration and validation

Reuses `SHORTLIST_STORE` and the existing Images transform under `partner-shortlists/v1/curated/`, without changing the original Partner `#s=...&t=...` lane. The draft's prior member-pages integration and V Final overlay have been removed from this change. Required release components are the existing public-access-worker source check, admin-worker request authority and owner controls, and partner-shortlist-worker with `PUBLIC_JOB_BOARD_SOURCE` binding. No new Worker, route pattern, database, Production deployment or Webflow publication is included.

Focused validation:

```sh
node --test partner-shortlist-worker/test/*.test.mjs webflow/partner/model-selection/*.test.mjs
node --test public-access-worker/test/public-job-board-v2.test.mjs admin-worker/curated-selection-payment.test.mjs
node --test admin-worker/by-your-request-admin.test.mjs admin-worker/applicant-matching.test.mjs
node --test my-mmd-vfinal-origin/build.test.mjs my-mmd-vfinal-origin/care-back.test.mjs
```

Before any production release, verify owner authentication, real source media transforms, 3–5 distinct invitation links, simultaneous submissions, per-participant reissue, revoke/expiry and the existing Partner lane on the deployed candidate. Local/CI fixture results do not establish a live customer session.
