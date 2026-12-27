#!/bin/sh
# Offline harness. Use Node 24 with Chrome locally installed for the browser step.
set -eu
cd "$(dirname "$0")"
unset MMD_QA_LOCAL_MEDIA MMD_VFINAL_ARTIFACT MMD_QA_SKIN MMD_QA_FALLBACK
dest=r5/phase123-results
mkdir -p "$dest" r5/verified
loader=./qa/vfinal-booking-profiles/qa-loader.mjs
run_test() {
  name="$1"
  shift
  node --import "$loader" --test --test-reporter=spec "$@" > "$dest/$name.log" 2>&1 ||
    { tail -50 "$dest/$name.log"; return 1; }
  echo "$name"
  tail -8 "$dest/$name.log"
}
case "${1:-all}" in
  all|node)
    sh qa/vfinal-booking-profiles/check.sh > "$dest/qa-baseline.log" 2>&1 ||
      { tail -40 "$dest/qa-baseline.log"; exit 1; }
    run_test original81 r5/qa/join.test.mjs r5/qa/customer-contract.test.mjs
    run_test phases123 r5/flush/selection-store.test.mjs r5/qa/phases123.test.mjs qa/vfinal-booking-profiles/media-pin.test.mjs
    run_test r5-profile r5/vfinal/profiles.test.mjs r5/flush/flow.test.mjs r5/flush/model-id.test.mjs r5/flush/review.test.mjs r5/flush/thumbnail.test.mjs r5/profile/profile.test.mjs
    run_test lane-revocation qa/vfinal-booking-profiles/lane-revocation.test.mjs
    if [ "${1:-all}" = node ]; then exit 0; fi
    ;;
  chrome) ;;
  *) exit 2 ;;
esac
cd r5
node --input-type=module - <<'NODE'
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {r5Assets} from './worker/r5-ui.mjs';
import {foldAssets} from './worker/fold-job-pages.mjs';
const verifyAssets=[...readFileSync('worker/verify-fold-assets.mjs','utf8').matchAll(/\['([\w.-]+)', '/g)].map(x=>x[1]);
const required=new Set([...foldAssets,...verifyAssets]);
assert.equal(required.size,33);
const lock=JSON.parse(readFileSync('r5-lock.json'));
const files={...lock.r5,...lock.brands,'r5-console.css':lock.consoleCSS};
assert.equal(Object.keys(files).length,11);
for(const name of required){
  const body=readFileSync('worker/assets/'+name);
  assert.ok(body.length,name);
}
for(const [name,expected] of Object.entries(files)){
  assert.ok(r5Assets.includes(name),name);
  assert.equal(createHash('sha256').update(readFileSync('worker/assets/'+name)).digest('hex'),expected,name);
}
console.log('QA assets '+required.size+' present, R5 '+r5Assets.length+', locked SHA256 11/11');
NODE
for test in phases123-browser flow profiles; do
  node --import ../qa/vfinal-booking-profiles/qa-loader.mjs "qa/$test.mjs" > "phase123-results/$test.log" 2>&1 ||
    { tail -25 "phase123-results/$test.log"; exit 1; }
  tail -6 "phase123-results/$test.log"
done
