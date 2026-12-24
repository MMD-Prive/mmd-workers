# events-worker: arrival time route only

Status: prepared, not released. Every run needs Per's approval for its mode and SHA.

Production events-worker is older than main. This release keeps the live module byte for byte and places the new
arrival-time route beside it, so nothing else on main goes out. Cron, routes, variables and secrets are not changed.

`baseline.json` pins the active version, deployment and module SHA-256 seen in the Cloudflare dashboard on 24 Dec 2026.
If anything differs, the run stops before writing. Review the change, then update the pin in a new PR.

## Order

1. Release the readers first: admin-worker, member-pages-worker, partners-worker, payments-worker. An old reader does not
   see the saved arrival time, so a model's second update would be refused with `eta_context_changed`.
2. Run **Release events-worker arrival time route** with `prepare`. It adds:
   - Durable Object `ETA_INTENTS` (class `EtaIntentCoordinator`, migration `eta-intents-v1`)
   - bucket binding `ETA_TRAVEL_LEDGER` to the existing `mmd-private-model-media`

   Every request is still served by the live module. The upload is active at once, because Cloudflare does not accept a
   Durable Object migration as a staged version.
3. Run `enable` with the version and deployment printed by step 2.
4. On a phone, with a test job: send an arrival time, send a second one, and report a wrong meeting place.

## Going back

Run `disable` with the active version and deployment. Cloudflare cannot roll back to a version older than `prepare`.

## If a run stops

Read the receipt artifact and check the active version in Cloudflare. Do not start again when it stopped after
`write-attempted-outcome-unknown` or `promotion-attempted-outcome-unknown` until the outcome is known.

## Afterwards

The worker then has three modules. The older events release scripts expect one module and will stop.
A full deploy from main uses the same migration tag and replaces this arrangement.
