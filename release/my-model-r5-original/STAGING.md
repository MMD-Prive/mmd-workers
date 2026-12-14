# Staging readback — 14 December 2026

## Latest acceptance state — 21:10 Bangkok

The existing real Model account now reaches the **original r5 app** after LINE verification in the cloud browser. Home, More, Profile, Jobs and Photos were opened successfully. The original app marker and stylesheet are present. The desktop viewport was 1363 by 936 with no horizontal overflow.

The authenticated profile response was compared against its exact canonical record, using the record ID from the authenticated API rather than a display-name match. Empty profile fields and image, zero linked media, sessions, payout evidence and history imports agree with their source records. All relevant queries finished pagination. These are empty linked system records; they do not establish that the person has never worked or earned money elsewhere. Account identifiers and personal values are omitted from this evidence.

The owner confirmed that the view reviewed was **on the computer**. Native LINE and mobile font/layout acceptance remain **pending**. No profile, media, availability, job, identity or payout record was edited during review.

## Deployment

Original r5 is active only on the existing MY MODEL Stage route from **20:55:22 Bangkok time**.

- Worker: `model-r5-staging-worker`
- Version: `265cef62-4ed9-4c82-9ed4-448e92942cd3`
- Deployment: `5dbc7029-cd77-4bf3-a1a6-619f443da13b`
- Source commit: `6f221b4d279c5efe43d8a5289977dbe34f495617`
- Stage: https://mmdbkk.com/sigil/model/dashboard/r5-qa
- LINE phone entry: https://miniapp.line.me/2010864854-N34SgCqq/r5-qa?flow=verify
- Rollback: `54dfd253-3211-43ea-90f7-f07bd95d0837`

Cloudflare readback verified three added asset hashes and all fourteen preserved fonts, logos and artwork resources. The existing Stage routes are unchanged. Both Production Workers remain at the rollback versions recorded in README.md.

Local source validation: **182 passed, zero failed or skipped**. CI for the source and first evidence commit: **10 successful checks**, including all three required Node checks and Console/Fold reproducibility; one deployment job intentionally skipped. Production was not deployed.

## Earlier browser attempt

The first attempt returned the expected Verify route but `/v1/model/liff/exchange` responded 401 with `line_connection_failed`. The source/config check found no Published channel or origin mismatch. Its precise cause is unconfirmed; no automatic retry was made. This is historical evidence: the subsequent signed-in observation above supersedes it as the current account state.

Full structured readback is in staging-readback.json. Next: native LINE/mobile rendering acceptance, then the authorized release process with retained Production rollback.
