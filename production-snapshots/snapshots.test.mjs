import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join, relative} from 'node:path';

const root = new URL('.', import.meta.url).pathname;
const snapshots = ['member-pages-worker/06d56875-04cb-4467-aa5e-8871ffcac28d', 'member-dashboard-chat-worker/3ddb1838-289b-4c8f-9fbc-f3a3d35b8279'];
const walk = dir => readdirSync(dir).flatMap(n => statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]);

for (const s of snapshots) {
  test(`${s}: every module matches SHA256SUMS and the manifest, with nothing extra`, () => {
    const dir = join(root, s);
    const sums = new Map(readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n').map(l => { const [h, p] = l.trim().split(/\s+\*?/); return [p, h]; }));
    const files = walk(join(dir, 'modules')).map(f => relative(dir, f));
    assert.deepEqual([...files].sort(), [...sums.keys()].sort());
    for (const f of files) assert.equal(createHash('sha256').update(readFileSync(join(dir, f))).digest('hex'), sums.get(f), f);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.module_count, files.length);
    assert.ok(s.endsWith(manifest.version));
    for (const b of manifest.bindings) for (const k of ['text', 'json', 'value']) assert.ok(!(k in b), `${b.name} carries a value`);
  });
}
