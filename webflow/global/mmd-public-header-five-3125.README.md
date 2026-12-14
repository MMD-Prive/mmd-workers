# MMD Public Header · five-page extension of PR #3125

This is the existing adapter from [PR #3572](https://github.com/MMD-Prive/mmd-workers/pull/3572), updated in place with the owner's LV3 selection on 14 December 2026. The shared `mmd-member-header-compact-v1.js` baseline stays unchanged.

## Exact scope

Only `/`, `/profiles`, `/booking`, `/pay/membership`, and `/hall` can install it. All other routes return before DOM work. The approved 2027 mark, Burgundy/Champagne palette, existing links and locale controls remain in place. Profiles keeps `/booking?from=profiles`; Booking keeps `#mmd-request`.

## Header color

The owner's 14 December color adjustment uses deep wine-black `#120c10` at 80% background alpha (`rgba(18,12,16,.8)`). The same fill applies in the base and scoped LV3 override so legacy sticky/open rules cannot replace it. Element opacity stays at 1: logo, navigation and menu button remain opaque. Expanded native/details menus retain opaque ivory backgrounds and dark text; the scoped text rule also overrides Booking's inherited white links.

## LV3 behavior

- Keep each original header node in its original root, preserving native Home/Membership handlers and delegated locale handlers.
- Normalize the compact header to fixed full width and insert one measured flow spacer. The Hero begins below it, with no layout shift while scrolling.
- Hide after at least 12px of downward movement; reveal after upward movement or near the page top. Clamp browser overscroll so bounce cannot trigger a false direction change.
- Keep the header visible while a menu is open or a header control has keyboard-visible focus. Pointer focus on a closed menu does not disable auto-hide.
- Reveal on keyboard focus. Escape closes and returns focus; outside pointer interaction or a menu link closes the menu using its existing handler.
- Bound all menu panels to the visual viewport, with internal scrolling and safe-area allowance. Respect reduced-motion preference.
- Apply a route-gated document scroll offset using the actual compact height. The Booking header anchor uses an explicit measured scroll destination and focuses the request section, avoiding the older Webflow delegated smooth-scroll conflict. Protect header and menu text from the Membership page's inherited colors. Header stacking stays below ordinary page overlays and native modal dialogs.

The script does not read identity/session storage, make API requests, change payment or booking authority, or modify Worker routing.

## Source and Webflow binding

Immutable LV3 source commit: `7344bb8a4fed8b06a74bc8c425389ddbf09740af`.
SHA-384: `sha384-wUTo+zC8NAWscprBY2W/6Z7kHS3qGR3AKHoaABdhvUjKbT1fFZ6UvMEctAQ8j+/+`.

Exactly one external script is referenced inside each of the five page Footer blocks, bounded by `MMD_PUBLIC_HEADER_FIVE_3125_START` and `MMD_PUBLIC_HEADER_FIVE_3125_END`. Replace only the source pin and integrity value inside those existing markers. Do not add a second script or overwrite the Site Global Head/Footer. The optional registered-script record is metadata only and is not site-applied.

Original compact release pin for rollback: `72114f45b36d3013f364a5703cd9b8c6fc1fe704`, integrity `sha384-kKHj2BDq/uk4PuhGPc6Iy3Zgija9XJdv1GA2ioDB9Cy/VyyYRkNYh6bytuwfnP1c`. Restoring those two values and publishing returns to the prior compact adapter. Removing the marked block restores the pre-adapter headers.

## Validation and release

Run `node --test webflow/global/mmd-public-header-five-3125.test.mjs`. Ten passing tests cover parsing/scope, presentation boundaries, one spacer/controller, scrolling/jitter/bounce, menu pinning, pointer versus keyboard focus, native dismissal and viewport measurements.

Browser acceptance before publication uses actual Webflow page DOM at 320/390/1440px and a short 390×320 viewport. Check down/up behavior, open/close then scroll, visible Hero space, anchor destinations, locale controls, last menu-link hit testing, reduced motion and a native modal. Repeat runtime readback after staging and Production publication.

The owner explicitly requested deploy and selected LV3. Publication is a separate Webflow action after verification; this source commit alone does not prove it is live. Guest-browser QA does not establish logged-in member-pill behavior. Release evidence belongs in the PR.
