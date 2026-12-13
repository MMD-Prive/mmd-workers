set -eu
cd "$(dirname "$0")"
node prepare.mjs
node --test line-confirmation.test.mjs
node --import ./qa-loader.mjs test.mjs
node --import ./qa-loader.mjs verify-entries.mjs
