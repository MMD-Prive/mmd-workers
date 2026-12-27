// Offline overlay for the v328 isolated QA export. Preserve the existing
// credit reader, settlement writer and renewal handling byte for byte.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const digest = s => createHash('sha256').update(s).digest('hex');
export function composeJobOrdering(gateway) {
  if (digest(gateway) !== 'cc9d3b19894f11c07e8ff2373d155c34e7ce6e391ab119635a710ff3d7370fba')
    throw Error('Unexpected v328 QA gateway');
  const source = readFileSync(new URL('../evidence.mjs', import.meta.url), 'utf8');
  const start = gateway.indexOf('// RPC is read-only');
  const replacement = source.indexOf('// Job trials are monotonic');
  const end = '  const recentList=';
  const cut = gateway.indexOf(end, start), stop = source.indexOf(end, replacement);
  if (start < 0 || replacement < 0 || cut < start || stop < replacement)
    throw Error('Unexpected evidence reader boundaries');
  const output = gateway.slice(0, start) + source.slice(replacement, stop) + gateway.slice(cut);
  if (digest(output) !== 'c4f41f950a6e19d8642944c5f284b7926af94febee78bdb81130bf06297401ea') throw Error('Unexpected QA ordering output');
  return output;
}
