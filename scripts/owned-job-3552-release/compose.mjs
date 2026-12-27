// Offline, hash-pinned composition of the approved changes onto retained live
// exports. This script never reads credentials or makes network requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const here = import.meta.dirname;
const [baselineArg, outputArg] = process.argv.slice(2);
assert.ok(baselineArg && outputArg, 'Usage: node compose.mjs BASELINE_DIRECTORY OUTPUT_DIRECTORY');
const baselineRoot = path.resolve(baselineArg), outputRoot = path.resolve(outputArg);
assert.notEqual(baselineRoot, outputRoot, 'Do not overwrite retained baselines');
assert.equal(fs.existsSync(outputRoot), false, 'Use a new output directory');
const sha = value => createHash('sha256').update(value).digest('hex');
const gitBlob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
const json = name => JSON.parse(fs.readFileSync(path.join(here, name), 'utf8'));
const contracts = json('release-contracts.json');
const sources = json('source-manifest.json');
for (const row of sources.files) {
  const bytes = fs.readFileSync(path.resolve(here, '../..', row.path));
  assert.equal(sha(bytes), row.sha256, 'Reviewed source drift: ' + row.path);
  assert.equal(gitBlob(bytes), row.git_blob, row.path);
}
const bundle = {
  'payments-worker': { stem: 'payments', modules: [json('payments-patch.json')] },
  'member-pages-worker': { stem: 'member', modules: [json('member-patch.json')] },
  'member-dashboard-chat-worker': { stem: 'gateway', modules: json('gateway-patch.json').modules },
};
function safePath(root, name) {
  assert.ok(typeof name === 'string' && name && !path.isAbsolute(name));
  const value = path.resolve(root, name);
  assert.ok(value.startsWith(root + path.sep), 'Module escapes output directory');
  return value;
}
function replaceOnce(text, before, after) {
  assert.ok(typeof before === 'string' && before.length && typeof after === 'string');
  const index = text.indexOf(before);
  assert.ok(index >= 0, 'Patch preimage not found');
  assert.equal(text.indexOf(before, index + 1), -1, 'Patch preimage is not unique');
  return text.slice(0, index) + after + text.slice(index + before.length);
}
const prepared = [], receipt = [];
for (const contract of contracts) {
  const spec = bundle[contract.worker]; assert.ok(spec);
  const candidateManifest = json(spec.stem + '-module-manifest.json');
  assert.equal(candidateManifest.length, contract.baseline.modules.length);
  assert.equal(new Set(candidateManifest.map(row => row.name)).size, candidateManifest.length);
  const edits = new Map(spec.modules.map(row => [row.module, row]));
  assert.equal(edits.size, spec.modules.length);
  const changed = [];
  for (const row of contract.baseline.modules) {
    const base = fs.readFileSync(safePath(path.join(baselineRoot, contract.worker), row.name));
    assert.equal(base.length, row.bytes, row.name); assert.equal(sha(base), row.sha256, row.name);
    const target = candidateManifest.find(value => value.name === row.name);
    assert.ok(target); assert.equal(target.content_type, row.content_type);
    let candidate = base;
    const patch = edits.get(row.name);
    if (patch) {
      assert.equal(patch.baseline_sha256, row.sha256);
      let text = base.toString('utf8'); assert.equal(Buffer.compare(Buffer.from(text), base), 0);
      const hunks = patch.patches || [patch];
      for (const hunk of hunks) {
        assert.equal(sha(hunk.before), hunk.before_sha256);
        assert.equal(sha(hunk.after), hunk.after_sha256);
        text = replaceOnce(text, hunk.before, hunk.after);
      }
      let inverse = text;
      for (const hunk of [...hunks].reverse()) inverse = replaceOnce(inverse, hunk.after, hunk.before);
      assert.equal(Buffer.compare(Buffer.from(inverse), base), 0, 'Exact inverse proof');
      candidate = Buffer.from(text);
      assert.equal(sha(candidate), patch.candidate_sha256);
      changed.push({ name: row.name, patches: hunks.length, before_sha256: sha(base), after_sha256: sha(candidate), inverse_sha256: sha(inverse) });
      edits.delete(row.name);
    }
    assert.equal(candidate.length, target.bytes, row.name);
    assert.equal(sha(candidate), target.sha256, row.name);
    prepared.push({ filename: safePath(path.join(outputRoot, contract.worker), row.name), bytes: candidate });
  }
  assert.equal(edits.size, 0, 'Every patch must target an existing module');
  receipt.push({ worker: contract.worker, baseline_version: contract.baseline.version,
    main_module: contract.mainModule, module_count: candidateManifest.length,
    changed, unchanged_modules: candidateManifest.length - changed.length });
  prepared.push({ filename: path.join(outputRoot, spec.stem + '-module-manifest.json'), bytes: Buffer.from(JSON.stringify(candidateManifest, null, 2) + '\n') });
}
// All inputs, source pins, output hashes and inverses pass before any output.
for (const item of prepared) { fs.mkdirSync(path.dirname(item.filename), { recursive: true }); fs.writeFileSync(item.filename, item.bytes, { flag: 'wx' }); }
fs.writeFileSync(path.join(outputRoot, 'composition-receipt.json'), JSON.stringify({
  schema: 'mmd.owned_job_3552.offline_composition.v1', workers: receipt,
  source_files_verified: sources.files.length, external_requests: 0, settings_modified: false,
}, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ workers: receipt, source_files_verified: sources.files.length, external_requests: 0 }));
