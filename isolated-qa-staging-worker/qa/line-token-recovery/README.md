# MY MMD LINE QA — expired ID-token recovery only

## Incident (14 December 2026, 20:30 Bangkok)

Cloudflare R2 booking-identity/v1/unlabelled/ recorded reason=token_expired, tokenVerified=false, subjectMatched=false at 2026-12-14T13:30:11.752Z. The QA Evidence observer independently recorded line-login HTTP 403 at 13:30:12.579Z. The Worker reached LINE's ID-token verifier: this is not proof that a LINE account was denied by an entitlement/allowlist. Do not change Cloudflare Access, QA_LINE_SUBJECT, customer mappings or server-side allowlists based on that 403.

## Exact scope

- Source: deployed mmd-isolated-qa-staging v287, version ID b9c81c22-f639-4c86-9426-198f6897834a, active at 100% when read.
- Only liff-home-return-shell.mjs changes. compose-v287.mjs SHA-pins the exact live module and the verified patched output. It does not build from the older repository snapshot, generate a new design or touch other v287 modules.
- The browser automatically requests one clean LINE re-login in an external browser if its ID token has expired, whether detected locally or by the existing server's 403 response. A 2-minute sessionStorage guard prevents redirect loops; further failures show the existing manual retry. Inside LINE, a click is still required to open an external browser.
- The same-tab recovery marker can proceed past a repeated account-selection prompt only to repeat LINE login. Successful LINE verification and the existing QA identity/session checks remain mandatory.
- Keep original entryPath/return path, LIFF ID, QA R2 records, payment authority, Admin QA Evidence, 22-page design and previous successful tests intact.

## Scoped validation and release gate

1. Run only: node --test isolated-qa-staging-worker/qa/line-token-recovery/compose-v287.test.mjs. An in-memory read-only patch of the exact deployed module has confirmed the input SHA ceec0490... and output SHA 4dfabc5e....
2. Export the ACTIVE v287 Worker, call node compose-v287.mjs <exact-v287-export> <delta-output>, and verify the resulting delta hash plus all untouched modules, assets, bindings, handlers and routes. Stop if v287 is no longer active or source pins drift.
3. Upload as a QA-only candidate, read back SHA and QA bindings, then promote only with explicit owner approval. Retain v287 as rollback; no Admin, Production member/payment, LINE OA or Webflow deployment is part of this change.
4. One focused acceptance only: an expired LINE ID token should trigger a single fresh LINE Login and then a new verified session for the approved QA identity; the already-accepted QA Evidence, job, payment and page tests must not be rerun. Do not report LINE login fixed from a synthetic unit test alone. Do not expose LINE tokens, raw subjects or cookies in evidence.

No deploy or rollback is performed by these source files.
