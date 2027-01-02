export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,export class WorkerEntrypoint {}; export class DurableObject {}',
    };
  }
  if (specifier.startsWith('qa-source:/') ||
      (context.parentURL?.startsWith('qa-source:/') && specifier.startsWith('.'))) {
    return { shortCircuit: true, url: new URL(specifier, context.parentURL).href };
  }
  return nextResolve(specifier, context);
}

// Per-feature sources use Worker module names, not their paths in git.
// Keep this namespace separate from dist/, which must always load the
// recorded release verbatim. A missing source must fail the test.
import { readFileSync } from 'node:fs';
const sourcePaths = JSON.parse(readFileSync(new URL('./staging-source-paths.json', import.meta.url)));
export function load(url, context, nextLoad) {
  if (!url.startsWith('qa-source:/')) return nextLoad(url, context);
  const name = new URL(url).pathname.slice(1);
  const file = new URL(sourcePaths[name] ?? name, import.meta.url);
  return { format: 'module', shortCircuit: true, source: readFileSync(file) };
}
