# MMD Public Header · five-page extension of PR #3125

**Existing baseline:** [PR #3125](https://github.com/MMD-Prive/mmd-workers/pull/3125), which already installs the compact site-wide Member Header CSS and preserves the active member status/auth runtime. This patch does **not** edit that baseline or change the Webflow site-global Head/Footer.

**Exact allowlist:** `/`, `/profiles`, `/booking`, `/pay/membership`, `/hall`. All other routes return immediately.

**Presentation:** identical Burgundy/Champagne 58px masthead, approved 2027 mark, compact desktop nav, mobile Profiles + Booking + My MMD + menu (Membership in menu), 44px targets, no horizontal carousel. Home/Membership keep their original navigation/menu handlers. Profiles/Booking/Hall keep their original DOM and add a small supplementary nav; existing locale buttons are *moved* into the expandable menu without cloning/reinitializing them, and the original duplicate buttons are hidden visually. Booking keeps `#mmd-request` as its CTA; Profiles keeps `?from=profiles`. The Hall original link remains in its DOM.

**Provenance:** `webflow/global/mmd-member-header-compact-v1.js` stays unchanged. New route-scoped overlay: `webflow/global/mmd-public-header-five-3125.js`.

**Release actually staged 14 Dec 2026:** Webflow's `add_page_script` returned 404 `resource_not_found` for pages without a pre-existing page script block. The same one hosted source was therefore embedded as a pinned, SRI-verified `<script defer>` reference in the **page-specific Footer freeform code only**, with exactly one `MMD_PUBLIC_HEADER_FIVE_3125` marker on each of the five pages. The Webflow registered-script record also exists for the source but is **not bound to the site**. Source pinned to Git commit `72114f45b36d3013f364a5703cd9b8c6fc1fe704` and SHA-384 `sha384-kKHj2BDq/uk4PuhGPc6Iy3Zgija9XJdv1GA2ioDB9Cy/VyyYRkNYh6bytuwfnP1c`. Neither Site Global Head nor Site Global Footer was changed. Only `mmdprive.webflow.io` has been published; no production publish. Verified all 5 staged pages at 320/390/1440px, 58px one-line masthead, no clipped labels/overflow, correct 2027 marks and menu; no new scoped script on four out-of-scope control pages.

**Rollback:** remove only the marked `MMD_PUBLIC_HEADER_FIVE_3125` script block from the five page-level Footer freeform blocks; publish Staging again. The pre-existing PR #3125 site-level script, auth runtime and original Page HtmlEmbeds remain intact. If the optional registered-script record remains unused, it has no client effect.

**Security:** no extra auth requests, LINE session reads, payment writes, entitlement changes, or API routing. Private/SĪGIL, MY MMD, Partner, MMS and Internal remain separate.

**Browser QA evidence (before applying):** transient JavaScript injection via Cloudflare Browser Rendering on all five current pages. Check saved Webflow bindings + new staged pages again after binding. Unauthenticated browser smoke is not proof of logged-in My MMD status.
