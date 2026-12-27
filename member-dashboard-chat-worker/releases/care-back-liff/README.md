# CARE BACK in the customer LINE LIFF

**Draft only. Production remains off.** The owner has requested that this stay in draft until real evidence is available. No deployment workflow, binding change, traffic change, message, grant or payment action is included.

## Scope

This is a read-only overlay for the existing customer LIFF, its verified Home return and the #3541 V Final coupon view. The current Home, other LIFF intents and the existing payment paths keep their entry points. The existing LINE verification and ad sequence is preserved. No QA redirect, QA service or QA history is used. A direct coupon request starts at `/member/liff?intent=status&view=coupons`. The return path is fixed. A receipt reference is a keyed comparison value. It never selects a member or loads a row by itself.

`compose.mjs` is an offline function over two maps of decoded production Worker modules. It checks module digests before returning new maps. It has no Cloudflare client or publishing capability. The source baselines for the two adapters are Member Dashboard `11f43fa3` and Member Pages `f4f48123`. Do not substitute the archived repository entry bundles for these maps. Review any drift before composing again. Neither a normal source checkout nor the draft activates the feature.

Both adapters require the opt-in flag `MY_MMD_CARE_BACK_LIFF_ENABLED`. The Dashboard additionally requires its existing Next LV switch and a separate static-only `MY_MMD_CARE_BACK_ORIGIN` serving the pinned #3541 release. Only the existing static proxy contacts that origin. It receives neither session headers nor query parameters. A same-origin referrer selects the new wallet presentation. A receipt request uses the status query. Neither the view header nor a referrer authenticates a caller. Every new read requires a valid, non-grace member session. Verify referrer behavior inside the published LINE webview before release.

## Evidence still required before release

- [ ] Verify a production-only `MY_STATUS_CARE_BACK_EVIDENCE` source with complete account history, grant records and independently verified settlement and effective term data. A missing grant source is unknown. The #3533 journal alone can attest to settlement only.
- [ ] Check an authorized account with a proven signup before 30 September 2026 and proven absence of a prior 1+1 grant. Check a prior grant and an excluded signup. Never offer an already-applied grant again.
- [ ] Check a verified Premium renewal before 1 January 2027 00:00 Asia/Bangkok. Match account, payment, receipt, effective term, revision and exact 90-day delta. Reopen MY STATUS and confirm the same Bangkok expiry. Recheck from another authorized session and verify isolation.
- [ ] Check pre-cutoff and at/after-cutoff records if available. No new offers from the cutoff. Retain existing rights. Collect separate redacted evidence for each case with version and Bangkok time. No real grants, confirmations or messages.
- [ ] Review the resulting Worker module changes and the signed-in coupon flow, including ordinary wallet tickets, both audiences, account changes and the original login/AD sequence. Obtain release approval before any merge or rollout.

## Offline checks

```sh
node --experimental-global-webcrypto --test \
  member-dashboard-chat-worker/releases/care-back-liff/care-back-gateway.test.mjs \
  member-pages-worker/test/care-back-line-coupons.test.mjs \
  member-pages-worker/test/care-back-renewal-status.test.mjs
```

These tests use local fixtures. They do not establish a real account's eligibility or a production receipt.
