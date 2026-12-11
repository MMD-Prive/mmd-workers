# LINE QA entrance for V Final staging

## Connection points at 5db77b7c

The isolated gateway in gateway.mjs verifies LINE when issuing its 900-second QA session. Its GET /member/api/liff/profile stub returns only ok. The scenario handler in kenji-cta-qa.mjs can also return a fixture. Neither response establishes a member tier.

Keep QA_MEMBER_PAGES pointing to member-pages-line-qa for its existing callers. For the V Final profile path only, the proposed gateway needs a separate service binding to member-pages-worker-staging. The dashboard staging config already names that destination as MEMBER_PAGES_WORKER. The proposed isolated gateway binding requires separate staging configuration.

## Session handoff required before enabling the route

A service binding alone cannot authenticate a profile read. Member Pages reads its own LIFF session from its identity store. The isolated gateway cookie and a host-only production cookie are not interchangeable. Do not forward production credentials or treat a fixture, browser-supplied identity, or audience parameter as identity proof.

At the existing verified QA login, establish a Member Pages staging session using an approved staging LINE verifier for the same QA channel and subject. The current verifier is synthetic. If the existing gateway session lacks a reusable proof accepted by Member Pages, require fresh verification inside LINE. Never reconstruct a member session from the gateway session ID alone. Keep session material server-side, bound to the originating QA session and limited by its expiry. No production binding or route is needed.

After authentication, dispatch the profile GET before either fixture path. Relay the upstream profile status, display authority and no-store response. Preserve 401 and unresolved responses. The entrance must fail closed when the handoff is missing or expired.

## Acceptance before reporting success

Verify live Worker version and bindings. Prove the profile request reaches the patched Worker and returns Premium and grace while service access retains its existing value. Check anonymous and expired sessions. In the same QA session at 390 CSS pixels capture Home, then open SĪGIL Booking and Find Model from Home and capture each destination. Stop before submitting a booking. Report each blocked step separately.
