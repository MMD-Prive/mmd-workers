// The legacy CLI has no exports. Build an adapter locally, without changing the
// watched script or starting its GitHub workflow. Never invoke its CLI.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../scripts/line-ofc-email-coverage-reconcile.js', import.meta.url), 'utf8');
const parts = source.split('if (require.main === module) {');
if (parts.length !== 2 || !parts[0].includes('async function run({ apply = false,')) {
  throw new Error('Email CLI changed. Review its read-only adapter before building.');
}
const dir = new URL('./.generated/', import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('email.cjs', dir), parts[0] + '\nmodule.exports = { run: () => run({ apply: false }) };\n');
