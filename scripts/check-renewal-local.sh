#!/bin/bash
# Run from any directory on Mac or Linux. No GitHub token or Cloudflare login needed.
set -euo pipefail
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false
unset CLOUDFLARE_API_TOKEN CLOUDFLARE_API_KEY AIRTABLE_API_KEY LINE_CHANNEL_ACCESS_TOKEN
node -e 'if(process.versions.node.split(".")[0]!=="22") throw Error("Use Node.js 22")'
echo "Local only: $(uname -s) $(node -v) $(git rev-parse HEAD 2>/dev/null || echo snapshot)"
workflow=.github/workflows/my-mmd-renewal-ci.yml
# Only reuse standalone test files, never evaluate workflow shell or deployment commands.
groups=0
while IFS= read -r line; do
  case "$line" in
    *"- run: node --test "*)
      read -ra paths <<< "${line#*node --test }"
      for p in "${paths[@]}"; do
        [[ "$p" =~ ^[a-zA-Z0-9_./*-]+\.test\.mjs$ && "$p" != /* && "$p" != *..* && "$p" != -* ]] || exit 2
      done
      # Expand workflow globs, including liff-renewal-*.test.mjs
      node --test ${paths[@]} </dev/null
      groups=$((groups+1))
      ;;
  esac
done < "$workflow"
[[ $groups -eq 3 ]] || { echo "Review changed Renewal workflow"; exit 2; }
node --test shared/care-back-{one-plus-one,premium-90}.test.mjs member-pages-worker/test/{direct-renewal,care-back-renewal-quote,renewal-signup-terms-checkout}.test.mjs payments-worker/private-renewal-checkout.test.mjs
runtime=member-pages-worker/test-runtime
npm ci --prefix "$runtime" --ignore-scripts --no-audit --no-fund
npm run check --prefix "$runtime"
npm test --prefix "$runtime"
echo 'LOCAL RENEWAL PASS. No deployment, live LINE test or bank verification.'
