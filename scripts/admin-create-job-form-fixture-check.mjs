// Renders the Create Job page from a candidate bundle and compares it with source.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NEW_SOURCE, readSource } from './admin-create-job-form-overlay.mjs';

async function render(code, exportLine) {
  const dir = mkdtempSync(join(tmpdir(), 'create-job-form-'));
  try {
    const file = join(dir, 'module.mjs');
    writeFileSync(file, code + exportLine, { mode: 0o600 });
    const module = await import(pathToFileURL(file).href);
    const response = module.handleCreateJobWorkerPage(
      new Request('https://mmdbkk.com/internal/admin/jobs/create-job'));
    assert.equal(response.status, 200);
    return await response.text();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// The two inlined helper functions are printed by the bundler, so compare around them.
const parts = page => {
  const script = page.indexOf('<script>');
  const body = page.indexOf('const $=id=>', script);
  assert.ok(script > 0 && body > script, 'page shape changed');
  return [page.slice(0, script), page.slice(body)];
};

export async function checkCandidate(candidate, read = readSource,
  exportLine = '\nexport { handleCreateJobWorkerPage };\n') {
  const page = await render(candidate, exportLine);
  const expected = await render(read(NEW_SOURCE), '');
  assert.deepEqual(parts(page), parts(expected), 'rendered Create Job page differs from source');
  new Function(page.slice(page.indexOf('<script>') + 8, page.lastIndexOf('</script>')));
  return page;
}
