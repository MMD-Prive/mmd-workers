# Staging readback — 14 December 2026

The original r5 app is active only on the existing MY MODEL staging route from **20:55:22 Bangkok time**.

- Worker: `model-r5-staging-worker`
- Version: `265cef62-4ed9-4c82-9ed4-448e92942cd3`
- Deployment: `5dbc7029-cd77-4bf3-a1a6-619f443da13b`
- Source commit: `6f221b4d279c5efe43d8a5289977dbe34f495617`
- Stage: https://mmdbkk.com/sigil/model/dashboard/r5-qa
- Rollback: `54dfd253-3211-43ea-90f7-f07bd95d0837`

Cloudflare readback confirmed the active Stage version, original-app flag, unchanged existing routes/bindings, and all three added asset hashes. The fourteen original fonts, logos and artwork resources also match their recorded bytes and hashes in KV. Production Dashboard and Console still run the versions retained in README.md.

Local validation: **182 passed, zero failed or skipped**. CI for the source commit: **10 successful checks**, including all three required Node checks and the Console/Fold reproducibility check; one deployment job was intentionally skipped.

## Real-browser result and acceptance limit

Opening the actual Stage Fold redirected to the expected existing Verify page:

`/sigil/model/dashboard/r5-qa?flow=verify&source=model_dashboard_reverify`

The document returned 200, but `/v1/model/liff/exchange` returned **401**. Verify showed `line_connection_failed` and the account-switch control. The source/config check found no Published channel or origin mismatch. The exact failure is unconfirmed; the HTTP status alone does not prove an expired token.

No automatic authentication retry was performed. Native LINE login, authenticated original Home/Profile/Jobs and mobile font/layout acceptance remain **pending**. No pass is claimed for these steps. The next step is manual sign-in on the existing Verify page using an existing Model account. If a fresh sign-in still returns 401, inspect only the non-sensitive error code before changing auth logic.

No Production deployment, profile/job/identity write, payment, or outbound message was performed. Full readback details are in staging-readback.json.
