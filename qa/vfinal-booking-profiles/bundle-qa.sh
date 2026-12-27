#!/bin/sh
# Bundle only the two staging additions. The V Final origin is immutable.
set -eu
cd "$(dirname "$0")"
esbuild_bin=${ESBUILD:-esbuild}
test "$("$esbuild_bin" --version)" = "0.28.2" || { echo "Expected esbuild 0.28.2" >&2; exit 1; }
sh check.sh
"$esbuild_bin" qa-service.mjs generated/member-preview.mjs --bundle --format=esm --platform=browser --external:cloudflare:workers '--external:node:*' --target=es2022 --minify --outdir=generated/out --out-extension:.js=.mjs
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
for(const [file,expected] of Object.entries({
 'qa-service.mjs':'6a36a443006cf7e44f81aed5f62dc99b2bb8bbcdcd990e7856d5edc48c7a69f4',
 'generated/member-preview.mjs':'3d65369aef5eefc7d045315c1807f384433365075173c896987d13d276812c1b'
})){
 const sha=createHash('sha256').update(readFileSync('generated/out/'+file)).digest('hex');
 assert.equal(sha,expected,file);
 console.log(file,sha);
}
JS
