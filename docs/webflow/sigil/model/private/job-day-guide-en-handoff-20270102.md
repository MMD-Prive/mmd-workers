# First Job Guide – Thai/English handoff (2 Jan 2027)

## Verified root cause
Production page `/rules/model/private/job-day` is Webflow page `6a8215e37a61e6094a12d750`, body contains approved TarT Job Day guide and separate care-links embed. Read-only snapshot showed Thai body copy and a Thai-only inline direct-first-job acknowledgement in footer script id `mmd-job-day-direct-first-gate-v1`. Hero/hub/sticky Open MY MODEL buttons can leave the first-job confirmation flow. The source and legacy bundle gate also lost `lang` on the guide URL; the current Webflow Job-Model R5 asset already includes English control flow, but the guide body and footer still need localization. The first job guide is an intentional one-time server-enforced gate, not a job-acceptance action.

## Changes
- TH/EN guide switch, English translation of actual approved main and care text, English fallback for ZH with explicit notice and return to Chinese Job-Model. Preserve rules, medical/safety number, payment verification, boundaries, privacy and acknowledgement semantics. No change to approved media or design hierarchy.
- Preserve selected language on guide link and local post-ACK Job-Model return; **do not change token-only LIFF return_to**. Reentry language stays a distinct LIFF query field.
- Direct gate top/hub/sticky actions remain in guide; only final explicit acknowledgement posts existing server gate endpoint with signed job token and rules version. Acknowledgement is not acceptance. Model must still explicitly accept separately; no payout/customer-budget, identity, receipt or Calendar mutation.
- Do not change normal visitors’ canonical MY MODEL completion flags; correct model Mini App destination and preserve language.
- Source and fallback runtime changes are narrow (do not rebuild old bundle over the actual one-tap/R5 asset). Webflow body snapshot used only as no-network test fixture with no live job token.

## Publish/release steps after separate owner approval and QA
1. Use actual Webflow guide footer. Replace **only** existing script block `<script id="mmd-job-day-direct-first-gate-v1">` with updated repo `webflow/sigil/model/job-day-direct-first-gate-v1.js`; preserve interactions, canonical model-hub return and unrelated scripts. Verify exact previous content and capture pre-change footer backup. Do not stack a second ACK handler.
2. Inspect actual deployed Job-Model asset (currently R5 compact loader) and patch only language gate if needed; its existing English flow must not be overwritten by legacy runtime. Use approved SRI/pinned Webflow and Worker asset release mechanism; no broad production deploy.
3. Preview 390 px mobile on QA (both Thai/English), verify first-time read, exact signed return and explicit model accept as separate actions with synthetic model account. Check no customer budget, no external unexpected navigation, no extra ACK. No real Model impersonation. Publish/Deploy only after owner approval and reviews.
