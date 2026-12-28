# mmd-web-files

Browser files that live pages load from this public repository today. The Worker serves the same bytes from
`https://webfiles.mmdbkk.com/v/<source commit>/<source path>`, so the repository can become private.
Assets only: no code, bindings or secrets. Everything in `public/` is readable by anyone, as it is now.

Status: prepared, **not deployed**. Every step below needs Per's explicit approval.

`manifest.json` lists each file, its source commit, hash, integrity value and the pages that use it.
All files are byte-identical to the source except `customer-confirmation-v10.js`, where the session tracker's
host changed, so its integrity value is new.

## Where the old addresses are set

| Place | Count | What |
| --- | --- | --- |
| Webflow registered hosted scripts | 18 | `mmdmodelconfirmwebv3git` (whole site), `mmdpublicheaderfive3125`, 16 confirm/payment page scripts |
| Webflow registered inline scripts | 5 | `mmdmemberheaderreleasev1` (whole site), `internalpaymentopsv22loader`, `mmddashboardv3loader`, `gxpay`, `sigilpaypublicstyle` |
| Webflow page custom code | 8 pages | `/sigil/pay`, `/sigil/private-models`, `/partner/apply`, `/partner/terms`, `/internal/admin/studio` and its `model-preview`, `review`, `upload` |
| Workers | 2 | `immigrate-worker` (Safety Location), `model-console-page-worker` (script address and CSP `script-src`) |

## Order

1. Deploy this Worker. Check all files against `manifest.json` on the real host.
2. Internal pages: studio, payments, dashboard, `immigrate-worker`.
3. Low-traffic public pages: partner, private-models, header-five pages.
4. Money and confirmation pages: `/sigil/confirm/*`, `/sigil/pay`, `model-console-page-worker`.
5. Whole-site scripts last: `mmdmodelconfirmwebv3git`, `mmdmemberheaderreleasev1`.
6. Rescan all published pages and Workers until no `mmd-workers` address is left. Wait 7 days.
7. Make the repository private.

Rollback for steps 2-5: restore the previous script version or page code. The old addresses keep working until step 7.

## Before step 7

- Private repositories use the organization's GitHub Actions minutes; the account is currently locked for billing.
- Confirm that branch protection still applies on the organization's GitHub plan.
- `mmd-i18n` must stay public: every page uses its logo and translation files.
- Staging Workers `model-r5-staging-worker`, `my-model-mmd2027-logo-staging`, `mmd-checkout-qr-qa` and
  `mmd-webflow-oauth-callback-3184` also reference this repository.
