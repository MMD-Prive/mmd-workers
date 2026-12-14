# Existing Profiles page: approved audience API

## Scope and source

This patch captures and repairs the existing `/profiles` body embed. It preserves
the current CSS, markup, assets, layout, and one `liveBoot` runtime guard. It does
not introduce a new page design or revive the older V8/R2 catalogue.

- Site: `68f879d546d2f4e2ab186e90`
- Page: `6a59c8170f7c8dee11e3c47e`
- Existing HtmlEmbed: `def1c713-31e8-3a08-cb33-c9c3ac941758`
- Setting: `code`
- Root: `#mmdProfilesTravelDraft`
- Replacement: `profiles-live-api.html`

The existing page Head/Footer and deployed LV3 header remain separate. Preserve
their current binding and pin; do not append another catalogue runtime.

## Problem and behavior

The existing audience buttons sent `customer_lane=gay|straight`. That parameter
filters a model's orientation, not which customer genders the model is approved
to serve. During a new search, the old runtime also kept the previous results in
memory; changing language or activity could render those results under the newly
selected audience. A corrected invalid height/weight range could remain blocked,
and a stalled request had no timeout.

The existing API now accepts this opt-in contract:

```text
GET /sigil/api/models/search?scope=public&profile=1&customer_gender=male
GET /sigil/api/models/search?scope=public&profile=1&customer_gender=female
```

The worker joins the existing approved Public service matrix by canonical Model
record ID, checks reviewed audience/role/public consent, and applies the filter
before the eight-result cap. Existing visibility, membership, pricing and media
rules still apply. The self-selected customer audience is a discovery preference;
it does not authenticate a customer or grant membership access. An activity choice
remains a Booking brief, not a claim that every returned model accepts that role.

Successful responses, including verified empty results, carry:

```json
{
  "customer_gender": "male",
  "customer_gender_enforced": true,
  "public_audience_policy": "approved_public_service_matrix_v1",
  "asset_policy": "approved_media_registry_v1"
}
```

The frontend requires the exact requested audience, enforcement marker and policy
before displaying results. Each visible Public item must also include that
audience in its approved `accepted_customer_genders` and
`audience_visibility: "non_member_consented"`. Old or mismatched responses
produce an honest retry state. The client never derives audience from orientation.

Only registered photo IDs are rendered through `/sigil/api/models/media/:media_id`.
Direct storage URLs and private images are not fallback sources. Missing approved
photos retain the existing no-photo state. The API is capped at eight results;
the displayed count describes the returned results, not the whole inventory.

The existing Booking handoff carries the selected display name, activity and
language. The name remains a preference; the Booking API picker/server owns
canonical model selection, membership, availability and final confirmation.

## Verification and boundaries

Read-only Production inspection on 14 December 2026 (Bangkok):

- `/profiles` and `/booking` returned HTTP 200.
- The active Profiles runtime already used the canonical search API. The old
  `/public-catalog` code was dormant on the current DOM.
- A current guest search returned two Public entries, both without registered
  approved photos. This is not evidence that all catalogue records lack images.
- `/booking?from=profiles&model=Hiei&role=bangkok_companion&lang=th` preserved the
  model name and Bangkok Companion service at 390 px, with no horizontal overflow
  or page error.
- No booking intake, client-resolve, payment or notification POST was sent.

The focused backend contract/catalog/consent suites passed 39 tests. The shared
Chromium fixture runner passed 8 groups / 14 checks through Cloudflare Browser
Rendering. See `profiles-api-browser.md` for reproducible execution. Browser
fixtures verify client behavior; they do not prove a signed-in real booking or
production approval-registry contents.

Tested embed SHA-256:
`5e39f6768aa2a6ac18883b5288c662069122656b786574f9834af97a8d14641d`

## Paired release

Owner approval for this API change is required by the repository's `AGENTS.md`
before merge, Worker deploy or Webflow publish.

1. Release the `sigil-booking-worker` backend first, following the repository's
   current release workflow and required checks.
2. Read both explicit-audience GET responses and confirm the exact metadata above,
   valid empty-state behavior and approved-media projection. If approval data is
   unavailable, investigate that source; do not weaken the frontend guard.
3. Re-read the existing HtmlEmbed. If its source has changed since this capture,
   apply only the runtime diff to the latest source instead of overwriting edits.
4. Replace the script in that existing embed, publish the authorized Webflow
   scope, and verify fresh pages at 320/390 px. Keep the current LV3 header pin.
5. Verify customer audience switches, pending/error/retry, corrected ranges,
   TH/EN/ZH, photo gallery and the name/activity handoff. Do not create a real
   booking as a read-only smoke test.

Rollback the page runtime before rolling back backend audience support. A newer
page paired with an older backend intentionally fails closed.
