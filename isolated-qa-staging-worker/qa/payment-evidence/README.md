# Kenji QA Evidence — LINE LIFF Payment 2027

Owner design lock: existing 22 pages, no redesign. Do not claim 22/22 functional pass: the exact approved 22-page source manifest was not available in the recovered materials; `CHECKS` describes 20 verified **technical checkpoints** from deployed v286, not invented screen names. Reconcile the approved inventory before any page-completeness claim. Unobserved paths remain pending. Browser-only controls (e.g. renewal sample steps) are not inferred from HTTP 200.

## Existing Admin

`/internal/admin/kenji?view=qa` → QA Evidence. Same owner-authenticated endpoint `GET /v1/admin/kenji/qa/line-oa?view=payment-evidence`; no new public path. The existing source QA and manually entered evidence remain separate. Default filter unresolved; prior #3577 evidence is linked rather than silently promoted to live passes. Recent signup reads show stable masked reference identifiers for retry comparisons.

## Data boundary

The staging observer is explicitly enabled by `QA_PAYMENT_EVIDENCE_ENABLED=true`, `QA_ENABLED=true`, existing QA LIFF/channel and QA_STORAGE. It observes existing requests/response contracts, never sends LINE or requests a payment. HTML/redirect success = observed, not business pass. Quote/retry/receipt and job/Black Card status evidence is scoped to the relevant backend contract; job and signup settlements remain synthetic. The append-only R2 prefix is `qa-evidence/payment-2027/v1/` in existing QA_STORAGE. No session cookie, LINE token, raw subject, member ID, signed URL, customer body, QR, slip file, or raw payment ref is stored. Only QA references are projected as stable hashes, not usable payment tokens. The private named RPC exports read only, no arbitrary storage access. Admin applies owner check and schema validation. Reads return latest per checkpoint and four recent signup results, not full cross-account acceptance. No automatic Use Live or release decision. Consider a retention lifecycle on this exact evidence prefix separately; no lifecycle or data deletion is included.

## Release — explicit Owner approval required

1. Preserve the exact active QA v286 `599e4ae3-0a01-4b65-a037-1761e07b34ea` and Admin v1768 `14b08081-801d-4d34-8204-91b0bdfec9dc`. If either moves, stop and rebase/review the scoped patch. Never upload the older repository staging snapshot.
2. Export v286 modules, run `node compose-599e4ae3.mjs <export-directory> <new-delta-directory>`. Verify all four pins and retain all 112 unchanged modules and current settings/assets/handlers/bindings. Overlay only the manifest changes. Upload QA-only candidate first with existing bindings preserved, add plain text `QA_PAYMENT_EVIDENCE_ENABLED=true` and version_metadata binding `QA_PAYMENT_EVIDENCE_VERSION`; do not replace QA_STORAGE or any identity/security configuration. Read back candidate code, bindings, assets and named RPC export, verify scope and promote only after explicit approval. No Production member/payment/LINE changes.
3. Admin uses one added service binding `KENJI_PAYMENT_QA_EVIDENCE` to named entrypoint `KenjiPaymentQaEvidence` on `mmd-isolated-qa-staging`. Build from reviewed commit using the normal protected Admin deployment flow, retaining all existing production settings and routes. Release QA observer first and then Admin reader after QA RPC is available. No deploy from this PR by default. Do not broaden to direct R2 binding, public access or live payment services.
4. Verify signed-out/non-owner denial on both domains, open the existing owner panel and observe fresh approved QA requests. Compare with R2 readback and verify no new evidence row is counted as real payment. Do not require rerunning already accepted 17/17 + 27/27, 6/6 + 7/7 or existing QA-A/QA-C simulated receipts. Only revisit an unresolved contract or a changed dependency. Need the approved 22-page inventory and actual LINE acceptance before production release. If evidence capture unavailable, retain previous UI and receipts; rollback only the changed QA/Admin Worker versions (never remove stored records).

## Regression

`node --test isolated-qa-staging-worker/qa/payment-evidence/evidence.test.mjs` (in-memory fake accounts and storage); existing admin UI/route suites via `npm run test:kenji-knowledge`. The PR's synthetic regression evidence is separate from hosted acceptance.
