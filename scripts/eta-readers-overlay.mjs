// Makes a deployed admin-worker or member-pages-worker bundle read the arrival time from Sessions.
// Edits only resolveTravelEta and adds travelEtaFromSession beside it. Pure: importing it contacts nothing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RESOLVER = /^async function resolveTravelEta(\d*)\(env, record, now = Date\.now\(\)\) \{\n[\s\S]*?\n\}\n/gm;
const JOBS = /    const jobs = await travelRecords\d*\(env, env\.AIRTABLE_TABLE_JOBS \|\| "Jobs", (sessionId\d*)\);\n    if \(jobs\.length !== 1 \|\| jobs\[0\]\.fields\?\.session_id !== \1\) throw travelError\d*\("travel_job_unavailable"\);\n/;
const READ = /^( +)(.*)\b(travelEtaFromEvents\d*)\(jobs\[0\]\.fields\.events_json, now(?:, (binding\d*))?\);\n/m;

function one(text, pattern, label) {
  const found = [...text.matchAll(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g'))];
  assert.equal(found.length, 1, `expected one ${label}`);
  return found[0];
}

// The reviewed source text, printed under the names of the bundle it joins.
function helper(name, reader) {
  const source = readFileSync(new URL('../shared/model-travel-eta.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const text = one(source, /^export (function travelEtaFromSession\([\s\S]*?\n\}\n)/m, 'travelEtaFromSession')[1];
  return text.replace('travelEtaFromSession', name).replaceAll('travelEtaFromEvents', reader);
}

export function overlayEtaReader(code, copies) {
  assert.ok(!code.includes('travelEtaFromSession'), 'the Sessions reader is already present');
  const resolvers = [...code.matchAll(RESOLVER)];
  assert.equal(resolvers.length, copies, 'unexpected number of arrival time readers');
  let result = '', from = 0;
  for (const match of resolvers) {
    const name = 'travelEtaFromSession' + match[1];
    const [jobs, sessionId] = one(match[0], JOBS, 'Jobs lookup');
    const [read, pad, before, reader, binding] = one(match[0], READ, 'Jobs reading');
    // The older member copy never showed wrong-location reports; it still does not.
    let next = `${pad}${before}${name}(record.fields, now);\n`;
    if (binding) {
      const ledger = one(code.slice(match.index + match[0].length).split('\nasync function mutate')[0], /^async function (ledger\d*)\(env, /m, 'travel ledger reader')[1];
      next = `${pad}const reports = ${binding} && record.fields.model_eta_updated_at && env.PRIVATE_MODEL_MEDIA ? (await ${ledger}(env, ${sessionId})).value.location_reports : [];\n`
        + `${pad}${before}${name}(record.fields, now, ${binding}, reports);\n`;
    }
    result += code.slice(from, match.index) + helper(name, reader) + match[0].replace(jobs, '').replace(read, () => next);
    from = match.index + match[0].length;
  }
  return result + code.slice(from);
}
