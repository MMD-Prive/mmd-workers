import { build } from 'esbuild';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeMemberFlushPages, PAGES_BASE_VERSION, PAGES_BASE_SHA256 } from './pages-compose.mjs';
import { composeMemberFlushGateway } from './gateway-compose.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha256 = value => createHash('sha256').update(value).digest('hex');
export async function buildMemberFlushLink(baselineDir, outputDir) {
  if (!baselineDir || !outputDir || resolve(baselineDir) === resolve(outputDir)) throw new Error('distinct_baseline_and_candidate_required');
  const common = { absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
    write: false, metafile: true, external: ['cloudflare:workers'], legalComments: 'none', logLevel: 'silent' };
  const pages = await build({ ...common, entryPoints: ['member-pages-worker/src/member-flush-discovery.js'] });
  const gateway = await build({ ...common, stdin: {
    contents: 'export {memberFlushReturnTarget,routeMemberFlushProfiles} from "./member-dashboard-chat-worker/src/member-flush-profiles.js";\n'
      + 'export {attachMemberFlushHomeEntry} from "./member-dashboard-chat-worker/src/my-mmd-production-next-lv.js";',
    resolveDir: root, sourcefile: 'member-flush-presentation-entry.mjs', loader: 'js',
  } });
  for (const result of [pages, gateway]) {
    const forbidden = Object.keys(result.metafile.inputs).filter(path =>
      /(?:^|\/)(?:fixtures?|private-flush-staging|curated-phase1-fixture)(?:\/|$)/.test(path)
      || /r5\/(?:profile\/thumbnails|flush\/(?:lab|selection)|vfinal\/(?:page|examples))\.mjs$/.test(path));
    if (forbidden.length) throw new Error('fixture_dependency:' + forbidden.join(','));
    if (result.metafile.outputs['<stdout>']?.imports.some(value => value.path.startsWith('node:'))) throw new Error('node_runtime_dependency');
  }
  const plans = [
    { name: 'member-pages-worker', extra: 'member-flush-discovery.mjs', result: pages },
    { name: 'member-dashboard-chat-worker', extra: 'member-flush-presentation.mjs', result: gateway },
  ];
  const manifest = { purpose: 'MY MODEL #3601 to existing MY MMD Flush profiles', customer_data_writes: false, workers: {} };
  for (const plan of plans) {
    const base = join(resolve(baselineDir), plan.name), modules = {};
    async function readModules(dir, prefix = '') {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) await readModules(join(dir, entry.name), prefix + entry.name + '/');
        else modules[prefix + entry.name] = await readFile(join(dir, entry.name));
      }
    }
    await readModules(join(base, 'modules'));
    if (modules[plan.extra]) throw new Error('new_module_already_exists');
    const snapshot = JSON.parse(await readFile(join(base, 'snapshot.json'), 'utf8'));
    const active = snapshot.active?.versions;
    const expectedVersion = plan.name === 'member-pages-worker' ? PAGES_BASE_VERSION : '3be3b906-5676-416e-8f76-3cb672baeeac';
    if (active?.length !== 1 || active[0].version_id !== expectedVersion || active[0].percentage !== 100) throw new Error('active_version_changed:' + plan.name);
    const changed = plan.name === 'member-pages-worker'
      ? { 'model-console-live-entrypoint.js': composeMemberFlushPages(modules['model-console-live-entrypoint.js'].toString('utf8')) }
      : composeMemberFlushGateway(Object.fromEntries(Object.entries(modules).map(([name, data]) => [name, data.toString('utf8')])));
    const record = { baseline_version: expectedVersion, changes: {}, added: {}, retained_modules: 0 };
    for (const [name, data] of Object.entries(modules)) {
      const next = Object.hasOwn(changed, name) ? Buffer.from(changed[name]) : data;
      if (sha256(data) === sha256(next)) record.retained_modules++;
      else record.changes[name] = { before_sha256: sha256(data), after_sha256: sha256(next) };
      const path = join(resolve(outputDir), plan.name, 'modules', name);
      await mkdir(dirname(path), { recursive: true }); await writeFile(path, next);
    }
    const bytes = plan.result.outputFiles[0].contents;
    await writeFile(join(resolve(outputDir), plan.name, 'modules', plan.extra), bytes);
    record.added[plan.extra] = { sha256: sha256(bytes), bytes: bytes.byteLength };
    await writeFile(join(resolve(outputDir), plan.name, 'metafile.json'), JSON.stringify(plan.result.metafile, null, 2) + '\n');
    manifest.workers[plan.name] = record;
  }
  await writeFile(join(resolve(outputDir), 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await buildMemberFlushLink(process.argv[2], process.argv[3]), null, 2));
}
