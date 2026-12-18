# Red Card 365 days: public catalog overlay on member-pages-worker a58c8ed3

The public catalog (`GET /member/api/liff/public-membership/catalog`) is served by member-pages-worker from its own copy of the
catalog, not from payments-worker. Production still returned Red Card `duration_days: 730` after payments-worker went to 365.

Two reviewed blocks change in each of `model-console-live-entrypoint.js` and `member-reads-3522.mjs`
(`TERM_DAYS` red_card 730 to 365, Red Card `duration_days` 730 to 365). Same byte length; Elite stays 730.

- `manifest.json`: Production sha256 before, result sha256 after.
- `apply-red-card-catalog-overlay.mjs`: refuses unless inputs equal Production and outputs equal the manifest.
- `upload-plan.json`: baseline a58c8ed3 (active deployment b5fe09f0 after the smoke test was reverted) plus the two changed modules; `allowed_latest_versions` lists fc454bf2 (preview version, never deployed).
- `artifact-regression.json`: Miniflare, network blocked: 30 of 31 routes identical to Production; only the catalog differs; no outbound hosts.

Upload (version only, no deployment), from a shell that holds the token:

    node scripts/liff-2027-production-rc/red-card-catalog-overlay/apply-red-card-catalog-overlay.mjs --modules <export>/modules --out <dir>
    node scripts/liff-2027-production-rc/upload-preview-version.mjs --plan scripts/liff-2027-production-rc/red-card-catalog-overlay/upload-plan.json --modules <dir-with-overlaid-copy-of-export> --rc <dir>/model-console-live-entrypoint.js --dry-run

Deployment, smoke test and rollback to a58c8ed3 each need a separate owner approval. This overlay does not include the renewal spend gate (#3720) or signup22.
