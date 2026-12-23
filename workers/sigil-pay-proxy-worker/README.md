# SĪGIL Payment MINI App ingress

Published LINE MINI App `2010830159-0n1O3ANK` has the endpoint
`https://sigil.mmdbkk.com/sigil/pay` (confirmed in LINE Developers Console on 2026-10-17).
The endpoint returned Cloudflare 522 because the sigil host had no matching page route.
The canonical Webflow presentation at `https://www.mmdbkk.com/sigil/pay` returned 200.

This dedicated Worker owns only the exact `/sigil/pay` and `/sigil/pay/` paths on
the sigil host. It fetches the current unsigned Webflow page, preserves its design,
initializes the published LIFF app in LINE, and repairs the v21 token parser to accept
LIFF state with a path (`/?t=...`). It waits for LIFF initialization before loading
payment details. External signed browser links continue without requiring LINE login.
Relative navigation links point to the working www host; fragment links stay local.

The upstream request contains no incoming query, cookie or authorization headers.
HTML is limited to 512 KiB; an unavailable or changed upstream contract returns 503.
Responses are private/no-store with no-referrer, and observability redacts query strings.

`payments-worker` remains the money authority and owns the existing `/v1/pay/*`,
`/v1/payments/*`, `/v1/confirm/*` routes. This Worker cannot create payment refs,
verify payments, receive slips, modify bank details or grant membership.
Cloudflare needs a trailing wildcard to match requests with query parameters.
The route pattern is `/sigil/pay*`, while the handler accepts only `/sigil/pay`
and `/sigil/pay/`. The existing, more-specific renewal route keeps its owner;
unrecognized suffixes return 404. DNS is unchanged.

## Runtime contract

The page may carry the v21 runtime in one of two ways:

1. **External (current):** one `<script>` pointing at `webflow/sigil/pay/sigil-pay-v21.js` in this
   repository on jsDelivr, pinned to a full commit SHA, with a `sha384` integrity value. The Worker
   replaces that tag with a small loader that waits for LIFF, turns a LIFF state path into `?t=`,
   and then loads the same file with the same integrity. The runtime itself is not modified, so
   publishing a new pinned SHA in Webflow does not need a Worker change.
2. **Inline (older):** patched in place as before.

Anything else (another host or repository, a branch name, no integrity, two runtimes) returns 503
and logs `sigil-pay-proxy 503 <reason code>`. The log never contains the request URL.

## Validation

`node --test workers/sigil-pay-proxy-worker/index.test.mjs`

Production checks: GET/HEAD for both exact paths; unsigned and invalid signed links
show no payment details; existing API and renewal routes retain their owners.
A valid real customer payment still requires a mobile LINE acceptance check.

## Deployment and rollback

Deploy `index.mjs` as a module Worker using `wrangler.jsonc`, or upload the exact
module through the Cloudflare Workers API and add the guarded wildcard route.
Keep the deployed source SHA in the deployment receipt/description.
Rollback is removal of that route and the dedicated Worker. It does not
roll back or redeploy an existing backend Worker.
