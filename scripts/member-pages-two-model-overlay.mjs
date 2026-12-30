// Jobs with two models (#3895) in the active member-pages module: the job page and the history show both
// names, and the second model's row, which has no customer of its own, can still report travel.
// Small edits, because the deployed module is not built from main and holds several copies of the same code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha256 } from './care-back-november-policy-release.mjs';

const HISTORY = [/(    const model = )(firstNonEmpty\d*\(fields\.model_name, fields\["Assigned Model"\], fields\.model, fields\.Model\));\n/g, '$1pairedJob.bothModelNames(fields, $2);\n'];
const SESSION = [/  const modelName = (clean\d*)\((fields\.model_name \|\| fields\["Assigned Model"\]), 120\) \|\| null;\n/g, '  const modelName = $1(pairedJob.bothModelNames(fields, $1($2, 120)), 245) || null;\n'];
const TRAVEL = [/ && !member\.length\)( throw travelError\d*\(["']travel_customer_unlinked["']\);)/g, ' && !member.length && !pairedJob.pairedFirstId(f))$1'];

// Part -> places for the history, job page and travel edits, and the reviewed bytes before and after.
// Reviewed 2026-12-24 on the version after choose-once, and on the one after read-fields as well.
export const PARTS = Object.freeze({
  'model-console-live-entrypoint.js': { places: [2, 2, 2], known: [
    { live: '722cd6e6f35a9c337e14f7cab81f0923fe84f53265ca90c6bced3219261490fc', candidate: '82dae3d72c70de9dad7aae86cd56c9c20ced08f71c23ff8d33b9db37a50d24f2' },
    { live: '19b57dcfc47d68b44173fa98b8127b9950a01811d3c39966daf7778a021e5a3f', candidate: 'b98e3889f2628813550689dc6018ebdc415a894b4d1a9bf0eddbe3378f2e25d2' }] },
  'member-reads-3522.mjs': { places: [1, 1, 1], known: [
    { live: '2ea54058c60ac1ff1bb0447fc47d26f1aa367b3d22fb638890eba2ab63aada86', candidate: '579be3a0235b6a64842f40f0fa4afab95ba7bf826cc203aa79b98911be7828e9' },
    { live: '1e32d9c537835b1b0d644b3dabf1e98fae0b2c71b1c5c492c8233e0e6fd22f8d', candidate: 'a097d76cd30fa614952d3b4ceaf8c7ccb864eb28e7bf9f55145b60d65a719616' }] },
  'member-pages-worker/src/member-app-client-history.js': { places: [1, 0, 0], known: [
    { live: '9847ab011fbb3ad8c325217f7a7e9c50fc208ccc5e40600f131851a8f1d67047', candidate: '68b69a44fb0ec1344c66ba13d9fa23b3f02e71f21410cea854061854fa787879' }] },
  'member-pages-worker/src/member-app-session.js': { places: [0, 1, 0], known: [
    { live: '614a65d2fb2a0b2ce595f352cd28e19bae8d217dbef7109cdc90a83058bf5bd3', candidate: '9f00f67663bdd0f072ac248a542257e0834151945fb92df1b41be6dc4472f544' }] },
  'shared/model-travel-store.mjs': { places: [0, 0, 1], known: [
    { live: '430781af785561b5788ed95e44875f9f6ef35e3dfb9b1b43f448cd893f227603', candidate: '561e51dbd62f619568c6657b4d36200dc0fa37df0c80d47bc7cb9b2a577fd328' }] },
});

// The rules themselves are the shared file, inside one name so nothing in the deployed part can clash.
export function pairedJobHelper(source = readFileSync(new URL('../shared/paired-job.mjs', import.meta.url), 'utf8')) {
  const text = source.replaceAll('\r\n', '\n');
  assert.doesNotMatch(text, /^import /m);
  return `\n// shared/paired-job.mjs (#3895)\nvar pairedJob = (() => {\n${text.replace(/^export /gm, '')}return { bothModelNames, pairedFirstId };\n})();\n`;
}

export function applyTwoModels(source, name) {
  assert.ok(Object.hasOwn(PARTS, name), 'unreviewed part ' + name);
  assert.ok(!source.includes('var pairedJob = '), 'two-model jobs are already present');
  let out = source;
  [HISTORY, SESSION, TRAVEL].forEach(([pattern, replacement], i) => {
    assert.equal([...out.matchAll(pattern)].length, PARTS[name].places[i], 'unexpected number of places in ' + name);
    out = out.replace(pattern, replacement);
  });
  return out + pairedJobHelper();
}

export function buildPart(name, bytes) {
  const known = PARTS[name].known.find(row => row.live === sha256(bytes));
  assert.ok(known, name + ' changed');
  const out = Buffer.from(applyTwoModels(bytes.toString('utf8'), name));
  assert.equal(sha256(out), known.candidate, 'candidate digest drift in ' + name);
  return out;
}
