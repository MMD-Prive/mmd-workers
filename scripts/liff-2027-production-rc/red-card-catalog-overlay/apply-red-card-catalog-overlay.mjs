#!/usr/bin/env node
// Red Card 365 days for the public membership catalog served by member-pages-worker.
// Rewrites exactly two reviewed blocks in each of two Production modules; every other byte stays identical.
// Refuses unless each input matches the recorded Production sha256 and each output the recorded result.
//   node apply-red-card-catalog-overlay.mjs --modules <export>/modules --out <dir>
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Each block must exist exactly once. The first copy of the catalog in the entrypoint is already 365 and is not touched
// because its TERM_DAYS line differs (red_card: 365).
export const BLOCKS = [
  { name: 'TERM_DAYS (public catalog copy)',
    before: 'Object.freeze({ standard: 365, premium: 730, mmd_member: 365, elite: 730, red_card: 730 });',
    after:  'Object.freeze({ standard: 365, premium: 730, mmd_member: 365, elite: 730, red_card: 365 });' },
  { name: 'Red Card catalog duration',
    before: '    amount_thb: 11499,\n    duration_days: 730,\n',
    after:  '    amount_thb: 11499,\n    duration_days: 365,\n' },
];

export function patch(text, blocks = BLOCKS) {
  let out = text;
  for (const {name, before, after} of blocks) {
    const parts = out.split(before);
    if (parts.length !== 2) throw new Error(`expected one deployed block "${name}", found ${parts.length - 1}`);
    out = parts.join(after);
  }
  return out;
}

export function overlay(modulesDir, outDir) {
  const done = [];
  for (const m of manifest.modules) {
    const before = readFileSync(join(modulesDir, m.name));
    if (sha256(before) !== m.before_sha256) throw new Error(`${m.name}: input is ${sha256(before).slice(0, 12)}, expected Production ${m.before_sha256.slice(0, 12)}`);
    const after = Buffer.from(patch(before.toString('utf8')), 'utf8');
    if (sha256(after) !== m.after_sha256) throw new Error(`${m.name}: result ${sha256(after).slice(0, 12)} does not match the manifest`);
    done.push([m.name, after]);
  }
  for (const [name, bytes] of done) {
    const target = join(outDir, name);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, bytes);
  }
  return done.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => v.startsWith('--') ? acc.concat([[v.slice(2), all[i + 1]]]) : acc, []));
  if (!args.modules || !args.out) throw new Error('usage: --modules <export>/modules --out <dir>');
  console.log(`overlay: ${overlay(args.modules, args.out)} modules written to ${args.out}`);
}
