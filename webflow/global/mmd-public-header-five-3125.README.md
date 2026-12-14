# MMD Public Header · five-page extension of PR #3125

**Existing baseline:** [PR #3125](https://github.com/MMD-Prive/mmd-workers/pull/3125), which already installs the compact site-wide Member Header CSS and preserves the active member status/auth runtime. This patch does **not** edit that baseline or change the Webflow site-global Head/Footer.

**Exact allowlist:** `/`, `/profiles`, `/booking`, `/pay/membership`, `/hall`. All other routes return immediately.

**Presentation:** identical Burgundy/Champagne 58px masthead, approved 2027 mark, compact desktop nav, mobile Profiles + Booking + My MMD + menu (Membership in menu), 44px targets, no horizontal carousel. Home/Membership keep their original navigation/menu handlers. Profiles/Booking/Hall keep their original DOM and add a small supplementary nav; existing locale buttons are *moved* into the expandable menu without cloning/reinitializing them, and the original duplicate buttons are hidden visually. Booking keeps `#mmd-request` as its CTA; Profiles keeps `?from=profiles`. The Hall original link remains in its DOM.

**Provenance:** `webflow/global/mmd-member-header-compact-v1.js` stays unchanged. New route-scoped overlay: `webflow/global/mmd-public-header-five-3125.js`.

**Release:** register **one hosted script** in Webflow with a pinned Git SHA and SHA-384 SRI; apply it individually to only the five page IDs. Do not add a site script or change site-global freeform code. Stage on `mmdprive.webflow.io` and verify at 320/375/390/768/1024/1440px plus TH/EN/ZH and guest/member before asking for Production publish.

**Rollback:** remove only the five page-level bindings to the new registered script; re-publish the appropriate domain after review. The pre-existing PR #3125 script and all original page HtmlEmbeds remain intact.

**Security:** no extra auth requests, LINE session reads, payment writes, entitlement changes, or API routing. Private/SĪGIL, MY MMD, Partner, MMS and Internal remain separate.

**Browser QA evidence (before applying):** transient JavaScript injection via Cloudflare Browser Rendering on all five current pages. Check saved Webflow bindings + new staged pages again after binding. Unauthenticated browser smoke is not proof of logged-in My MMD status.
