#!/usr/bin/env node
// Writes the four Renewal spend-gate modules over a COPY of the exported Production modules.
// Refuses unless each input matches the recorded Production sha256 and each output the recorded result.
//   node apply-renewal-spend-overlay.mjs --modules <export>/modules --out <dir>
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function overlay(modulesDir, outDir) {
  const problems = [];
  for (const m of manifest.modules) {
    const before = readFileSync(join(modulesDir, m.name));
    if (sha256(before) !== m.before_sha256) problems.push(`${m.name}: input is ${sha256(before).slice(0, 12)}, expected Production ${m.before_sha256.slice(0, 12)}`);
    const after = readFileSync(join(here, 'files', m.name));
    if (sha256(after) !== m.after_sha256) problems.push(`${m.name}: overlay file does not match the manifest`);
  }
  if (problems.length) throw new Error('Refusing to apply the overlay:\n  ' + problems.join('\n  '));
  for (const m of manifest.modules) {
    const target = join(outDir, m.name);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, readFileSync(join(here, 'files', m.name)));
  }
  return manifest.modules.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => v.startsWith('--') ? acc.concat([[v.slice(2), all[i + 1]]]) : acc, []));
  if (!args.modules || !args.out) throw new Error('usage: --modules <export>/modules --out <dir>');
  console.log(`overlay: ${overlay(args.modules, args.out)} modules written to ${args.out}`);
}
