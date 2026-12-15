# Owned-job checkout: bounded #3552 release

This release ports the approved #3552 delta from its actual stacked base onto
main `cfff7ffcd5fbe3ae1484e7a98fe2eece315bc67c`. It does not merge the old branch or
rebuild the current hybrid Workers from main.

The source manifest identifies all 21 changed product, test and documentation
files. Thirteen retain the exact #3552 blob. Three upstream files also contain
the reviewed checkout corrections or scoped pilot gate; five additional files
contain the corresponding fixes, regressions and pilot documentation.

## Exact runtime composition

The retained baseline comprises 90 modules: Payments 1, Member 66 and Gateway 23.
The patch changes one Payments module, one Member function in its main module,
and the Gateway main plus its existing OA membership module. The other 86
modules remain byte-identical. Existing recovery, gallery, Home and JobBoard
runtime regions outside the listed patches remain intact.

`compose.mjs` verifies every baseline byte count/hash, every reviewed source
hash, every candidate module hash and each exact inverse before writing output.
The committed patch JSON contains only unique source-code replacements. Proof
files record the source/compiler mappings and retained dependency checks.
No credentials, private settings, signed customer URLs or real customer IDs
are required or stored here.

Given a separately retained exact baseline export with one directory per
Worker, run from the repository root with Node 24:

```sh
node scripts/owned-job-3552-release/compose.mjs /path/to/live-baselines /path/to/replay/artifacts
mkdir -p /path/to/replay/qa
node --experimental-vm-modules scripts/owned-job-3552-release/compiled-owned-job-replay.mjs /path/to/replay
node --experimental-vm-modules scripts/owned-job-3552-release/compiled-checkout-replay.mjs /path/to/replay
```

The output directory must be new. The replay uses the repository's existing
fixtures and installed `acorn`; it does not download dependencies. All external
requests are blocked. Worker service bindings, Airtable, KV, R2 and coordinator
responses are local fictional fixtures. No LINE or Telegram message is sent.

The two replay receipts cover six groups: actual Gateway→Member→Payments
ownership/selection, global-off and exact scoped continuation, stale or invalid
selection, original-token final checkout, proof retention/deduplication,
unavailable proof reads, and canonical proof delivery with zero financial
writes. Supplemental images remain evidence for the same Payment; they do not
create a new charge. The private WeakSet trust check is shared by the actual
unified and downstream legacy handlers.

## Release boundary

`cloudflare-guarded-release.mjs` generates separately invoked, reviewed
connector operations. The generator itself makes no network calls. Its
preflight pins active/latest versions, complete modules, settings/bindings,
handlers, routes, schedules and subdomain state. Upload inherits bindings;
promotion is blocked by drift. The global checkout flag remains disabled and
the pilot binding remains absent during this code-only release.

The scoped pilot is a later, separately controlled setting described in
`payments-worker/owned-job-checkout-test-scope.md`; no actual account/job tuples
are included. The synthetic receipts do **not** establish real LINE acceptance.
The real owner account, second-account rejection, deposit/final flow and
post-slip lock must pass before customer-wide checkout activation.

The existing push workflows do not authorize this bounded deployment or flag
activation. This package does not modify workflows, the confirmation release
guard, secrets, routes or production configuration.
