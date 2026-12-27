#!/usr/bin/env node
// Builds the staging Worker exactly as artifact.json records it: every module is copied byte-for-byte
// to dist/<name>, and the build stops if any source no longer matches its recorded sha256.
//
//   node scripts/build-artifact.mjs                 build dist/ and check wrangler.toml (wrangler runs this via [build])
//   node scripts/build-artifact.mjs --modules-only  build dist/ and check the modules and their imports only
//   node scripts/build-artifact.mjs --compare DIR   also compare dist/ with a dump of the live Worker
//                                                   (one file per module, same relative names)
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const manifest = JSON.parse(readFileSync(join(root, 'artifact.json'), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function listFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

export function build() {
  const problems = [];
  const names = new Set();
  for (const module of manifest.modules) {
    if (names.has(module.name)) problems.push(`${module.name}: listed twice`);
    names.add(module.name);
    const source = join(root, module.source);
    if (!existsSync(source)) { problems.push(`${module.name}: source ${module.source} is missing`); continue; }
    const actual = sha256(readFileSync(source));
    if (actual !== module.sha256) problems.push(`${module.name}: ${module.source} is ${actual.slice(0, 12)}, artifact.json records ${module.sha256.slice(0, 12)}`);
  }
  if (!names.has(manifest.main)) problems.push(`main ${manifest.main} is not one of the modules`);
  if (problems.length) throw new Error('Refusing to build the staging Worker:\n  ' + problems.join('\n  '));
  rmSync(dist, {recursive: true, force: true});
  for (const module of manifest.modules) {
    const target = join(dist, module.name);
    mkdirSync(dirname(target), {recursive: true});
    cpSync(join(root, module.source), target);
  }
  return {modules: manifest.modules.length, main: manifest.main};
}

// Every static import in dist/ must resolve to a module in the set; only cloudflare:* is external.
// V8 parses each module (vm.SourceTextModule, nothing is run), so import text inside embedded page
// strings is not mistaken for a real import.
const importLister = `
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const out = {};
for (const path of JSON.parse(process.argv[1])) {
  const module = new vm.SourceTextModule(readFileSync(path, 'utf8'), {identifier: path});
  out[path] = module.dependencySpecifiers ?? module.moduleRequests.map(request => request.specifier);
}
console.log(JSON.stringify(out));`;

export function checkImports() {
  const paths = listFiles(dist).filter(path => /\.(mjs|js)$/.test(path));
  const run = spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '--input-type=module', '-e', importLister, JSON.stringify(paths)],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  if (run.status !== 0) return [`could not parse dist/: ${run.stderr.trim().split('\n').slice(-3).join(' ')}`];
  const problems = [];
  for (const [path, specifiers] of Object.entries(JSON.parse(run.stdout))) {
    for (const specifier of specifiers) {
      if (specifier.startsWith('cloudflare:')) continue;
      if (!specifier.startsWith('.')) { problems.push(`${relative(dist, path)} imports ${specifier}`); continue; }
      if (!existsSync(resolve(dirname(path), specifier))) problems.push(`${relative(dist, path)} imports missing ${specifier}`);
    }
  }
  return problems;
}

// wrangler deploy replaces the Worker's bindings with what wrangler.toml declares, so a service, R2 or KV
// binding the code uses but the file omits would be dropped. Plain vars survive only with keep_vars = true.
export function checkBindings(toml = readFileSync(join(root, 'wrangler.toml'), 'utf8')) {
  const declared = new Set([...toml.matchAll(/^\s*binding\s*=\s*"([A-Z0-9_]+)"/gm)].map(match => match[1]));
  const {services = [], r2 = [], kv = []} = manifest.bindings || {};
  const missing = [...services, ...r2, ...kv].filter(name => !declared.has(name));
  const keepVars = /^\s*keep_vars\s*=\s*true\b/m.test(toml);
  return {missing, keepVars, ok: missing.length === 0 && keepVars};
}

export function compare(liveDir) {
  const live = new Map(listFiles(liveDir).map(path => [relative(liveDir, path), sha256(readFileSync(path))]));
  const built = new Map(listFiles(dist).map(path => [relative(dist, path), sha256(readFileSync(path))]));
  const result = {identical: [], differs: [], onlyLive: [], onlyBuilt: []};
  for (const [name, hash] of built) {
    if (!live.has(name)) result.onlyBuilt.push(name);
    else (live.get(name) === hash ? result.identical : result.differs).push(name);
  }
  for (const name of live.keys()) if (!built.has(name)) result.onlyLive.push(name);
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const {modules, main} = build();
    console.log(`dist/: ${modules} modules, main ${main} (recorded from ${manifest.recordedFrom.version})`);
    const imports = checkImports();
    if (imports.length) throw new Error('Unresolved imports in dist/:\n  ' + imports.join('\n  '));
    if (!process.argv.includes('--modules-only')) {
      // Runs as wrangler's [build] step, so a deploy stops here until wrangler.toml carries every binding.
      const bindings = checkBindings();
      if (!bindings.ok) throw new Error('wrangler.toml cannot deploy this Worker yet:' +
        (bindings.missing.length ? `\n  bindings not declared: ${bindings.missing.join(', ')}` : '') +
        (bindings.keepVars ? '' : '\n  keep_vars = true is missing (dashboard vars would be wiped)') +
        '\n  Fill them in from the live Worker settings, or pass --modules-only to check the modules alone.');
    }
    const at = process.argv.indexOf('--compare');
    if (at > 0) {
      const result = compare(resolve(process.argv[at + 1]));
      console.log(`compare: ${result.identical.length} identical, ${result.differs.length} differ, ` +
        `${result.onlyLive.length} only live, ${result.onlyBuilt.length} only built`);
      for (const key of ['differs', 'onlyLive', 'onlyBuilt']) if (result[key].length) console.log(`  ${key}: ${result[key].join(', ')}`);
      if (result.differs.length || result.onlyLive.length || result.onlyBuilt.length) process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
