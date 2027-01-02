import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {ROOT} from './admin-current-session-code-only.mjs';
import {buildCandidate, checkedTransport, overlay, pins, readModule, verifySelection} from './admin-money-control-reason-3952.mjs';

const old = '  if (reason.length < 5) throw httpError3(400, "admin_reason_required");';
const patched = overlay(old);
test('only the #3952 reason check changes, matching the reviewed runtime', () => {
  const source = readFileSync(new URL('../admin-worker/src/payment-review-runtime.js', import.meta.url), 'utf8');
  assert.ok(source.includes(patched.replace('httpError3(', 'httpError(')));
  assert.equal(overlay('prefix\n' + old + '\nsuffix'), 'prefix\n' + patched + '\nsuffix');
  for (const bad of ['', old + old, patched, patched + old]) assert.throws(() => overlay(bad));
  assert.throws(() => buildCandidate(Buffer.from(old)), /unexpected baseline/);
});

for (const pad of ['\ufe0f','\u034f','\u3164']) {
    test('compiled guard rejects invisible padding U+' + pad.codePointAt(0).toString(16), () => {
      const validate = reason => runInNewContext(patched + '\nreason', {
        reason, httpError3: (_, code) => new Error(code),
      });
      assert.throws(() => validate('ab' + pad.repeat(6)), /admin_reason_required/);
      const audit = 'ยืน' + pad + 'ยันแล้ว';
      assert.equal(validate(audit), audit);
    });
}

test('both IDs, explicit patch and owner opt-in are mandatory', () => {
  const env = {EXPECTED_VERSION:pins.version, EXPECTED_DEPLOYMENT:pins.deployment,
    MONEY_CONTROL_PATCH:'reason-3952', PRODUCTION_APPROVED:'true'};
  verifySelection(env);
  for (const key of Object.keys(env)) {
    for (const value of ['', 'false', 'display-3372', 'changed']) {
      assert.throws(() => verifySelection({...env, [key]:value}));
    }
  }
});

test('unexpected modules, different version or altered upload fail readback', async () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const m = {name:pins.entry,content_type:'application/javascript+module',content_base64:'YWJj'};
  const candidate = {id, main_module:pins.entry, modules:[m]};
  for (const v of [candidate, {...candidate, modules:[m,m]}, {...candidate, id:pins.version},
    {...candidate, main_module:'worker.js'}, {...candidate, modules:[{...m,name:'other.js'}]}]) {
    await assert.rejects(readModule(async () => v, id, pins.output));
  }
  const calls = [];
  const call = checkedTransport(async path => {
    calls.push(path);
    return path.endsWith('?include=modules,sourcemaps') ? candidate : {id};
  });
  await assert.rejects(call(ROOT + '/versions/' + id), /unexpected module digest/);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].endsWith('/versions/' + id + '?include=modules,sourcemaps'));
});

test('manual main approval and protected environment apply to both choices', () => {
  const wf = readFileSync(new URL('../.github/workflows/deploy-admin-money-control-code-only.yml', import.meta.url),'utf8');
  const gate = "if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.production_approved == true && inputs.approval_ref != '' && inputs.approved_sha == github.sha";
  assert.equal(wf.split(gate).length, 3);
  assert.ok(wf.includes('needs: [production-approval, contracts]\n    environment: mmd-production-mutation'));
  assert.ok(wf.includes('uses: ./.github/workflows/admin-production-approval.yml'));
  assert.ok(!wf.split('  production-approval:')[0].includes('secrets.'));
  assert.ok(wf.includes('reason-3952) node scripts/admin-money-control-reason-3952.mjs --execute-approved ;;'));
  assert.ok(wf.includes('display-3372) node scripts/admin-money-control-code-only.mjs --execute-approved ;;'));
  assert.ok(wf.includes('exit 1 ;;'));
});
