// Follow-up edits for the deployed admin-worker bundle, after the urgent LINE release:
//   phase1       the later pages and job rules (#3894 to #3899) and a new urgent-LINE block
//   two-models   jobs with two models (#3895), see admin-two-model-overlay.mjs
//   read-fields  names, levels and dates come from their own fields, never from the owner's LINE rename
// The deployed bundle is not built from main, so these are small edits outside the block that the urgent
// release added, and the block itself is rebuilt from the approved commit. Pure: never contacts production.
import assert from 'node:assert/strict';
import { applyEdits, BLOCK_BEGIN, BLOCK_END, buildLineUrgent, LATER_EDITS } from './admin-line-urgent-overlay.mjs';
import { editTwoModels, usesTwoModels } from './admin-two-model-overlay.mjs';

// [label, pattern, replacement, number of places (1 when omitted)]
export const FIELD_EDITS = [
  // Create Job: VIP, SVIP and Black Card at the end of a LINE name no longer open private jobs.
  ['private access from the name', /(async function resolveCanonicalClientFastTrustPrivateAccess\d*\([^\n]*\{\n)/g, '$1  return { found: false };\n'],
  ['name reader', /(function fastTrustRenamedName\d*\([^\n]*\{\n)[\s\S]*?\n(  return "";\n\})/g, '$1$2'],
  // Customer search: the owner's own name field, without dates read out of it.
  ['search: date', /  const parsedRename = parsePerRenameDateSuffix\d*\(perName\);\n/g, ''],
  ['search: date parts', /    per_name_(?:base|date_label|date_iso|date_ms): parsedRename\.\w+,\n/g, '', 4],
  ['search: date result', /    (?:per_rename_base_name|per_rename_date_label|per_rename_date_iso|member_since_candidate_iso): firstText\d*\(match\.per_name_[^\n]*\n/g, '', 4],
  ['search: date source', /    per_rename_date_source: match\.per_name_date_iso \? [^\n]*\n/g, ''],
  ['search: date order', /  if \(\(b\.per_name_date_ms \|\| 0\) !== \(a\.per_name_date_ms \|\| 0\)\) \{\n[^\n]*\n  \}\n/g, ''],
  ['search: renames nobody confirmed', /  if \(!candidates\d*\.length\) \{\n    candidates\d* = await attempt\d*\("per_rename_source", [^\n]*\n  \}\n/g, ''],
  ['search: rename table', /(async function searchPerRenameSourceCandidates\([^\n]*\{\n)[\s\S]*?\n\}\n(?=__name|async function|function)/g, '$1  return [];\n}\n'],
  // Client lineage in Create Job.
  ['lineage: chain', /^( +)"per_manual_rename",$/gm, '$1"owner_client_name",', 2],
  ['lineage: fields', /      "line_renamed_name",\n(      "line_tags_raw",\n)      "normalized_name",\n      "parsed_membership_status",\n      "parsed_membership_tier",\n      "parsed_membership_package",\n/g, '$1'],
  ['lineage: open rows', /\[(fields\d*)\.line_renamed_name, \1\.line_display_name, \1\.normalized_name, \1\.line_user_id\]/g, '[$1.line_display_name, $1.line_user_id]'],
  ['lineage: open row name', /remembered_name: clean\d*\(record\.fields\?\.line_renamed_name\),/g, 'remembered_name: "",'],
  ['lineage: name', /(const rememberedName = firstText\d*\()\.\.\.\(stagingRecords \|\| \[\]\)\.map\(\(record\) => record\.fields\?\.line_renamed_name\)\);/g, '$1client.mmd_client_name);'],
  ['lineage: package', /(member\["Membership Tier"\]), staging\d*\.parsed_membership_(?:package|tier)\)/g, '$1)', 2],
  ['lineage: aliases', /(\.push\((fields\d*)\.)line_renamed_name, \2\.line_display_name, \2\.normalized_name\)/g, '$1line_display_name)'],
  ['lineage: index', /    for \(const (value\d*) of \[\n      (fields\d*)\.normalized_name,\n      \2\.line_renamed_name,\n      \2\.line_display_name\n    \]\) \{\n      (pushMap\d*\(indexes\.byName, normalizeSearch\d*\()\1(\), record\);\n)    \}\n/g, '    $3$2.line_display_name$4'],
  ['lineage: first match', /  for \(const record of stagingRecords \|\| \[\]\) \{\n    add\("per_manual_rename", [^\n]*\n  \}\n(  for \(const value\d* of \[\n)    client\.mmd_client_name,\n/g, '  add("owner_client_name", client.mmd_client_name, 1e3);\n$1'],
  ['lineage: query', /    "line_renamed_name",\n    "normalized_name",\n(    "line_display_name",\n    "line_tags_raw",\n)/g, '$1'],
  // The importers keep the raw rename as a draft, and never replace a name the owner confirmed.
  ['import: name', /  const preferredName = firstText\d*\(input\.current_line_rename, input\.display_name\);\n/g, ''],
  ['import: normalized name', /    normalized_name: preferredName,\n/g, '    normalized_name: input.display_name,\n'],
  ['import: index name', /    preferred_name: preferredName,\n(    line_user_id: input\.line_user_id,\n)/g, '$1'],
  ['import: note', /Create Job may use rename for discovery; rights remain resolver-owned\./g, 'The LINE rename is a draft for the owner to confirm; rights remain resolver-owned.'],
  ['import: new rows only', /(const indexRecord = await airtableUpsertExact\d*\(\n    env,\n    preSessionTable,\n    "identity_key",\n    identityKey,\n    indexFields)\n/g, '$1,\n    { preferred_name: input.display_name }\n'],
  ['import: write', /(async function airtableUpsertExact\d*\(env, \w+, keyField, keyValue, (fields\d*))\) \{\n([\s\S]*?  return airtableCreate\d*\(env, \w+, )\2\);\n/g, '$1, whenNew = {}) {\n$3{ ...$2, ...whenNew });\n'],
  ['backfill: names', /  addNameCandidate\d*\([^\n]*"(?:payload_)?line_renamed_name", seenAt, \d\);\n/g, '', 2],
  // Labels: shown as stored.
  ['daily digest', /  const (text\d*) = (clean\d*\((name\d*), 120\));\n  if \(!\1\) return null;\n  const parsed = parsePerRenameDateSuffix\d*\(\1\);\n[^\n]*\n/g, '  return $2 || null;\n'],
  ['request label', /parsePerRenameDateSuffix\d*\((exportName|identity\.per_rename)\)\.base_name/g, '$1', 2],
  ['held documents: field', /("\{line_user_id\}='\$\{uid\}'"|`\{line_user_id\}='\$\{uid\}'`), \["line_user_id"\]\);\n(    if \(clients\.length !== 1)/g, '$1, ["line_user_id", "mmd_client_name"]);\n$2'],
  ['held documents: rows', /    const staging = await query\d*\(env, env\.AIRTABLE_TABLE_PRIVATE_CUSTOMERS_STAGING_ID [^\n]*\n(    const rename = projectPaymentCustomerRename\d*\()staging, uid, clients\[0\]\.id\);\n/g, '$1clients[0], uid);\n'],
  ['held documents: name', /function (projectPaymentCustomerRename\d*)\(rows\d*, lineUserId, clientId\) \{\n[\s\S]*?  const name\d* = (clean\d*)\([^\n]*\n[^\n]*\n\}/g,
    `function $1(client, lineUserId) {
  if (!/^U[a-f0-9]{32}$/i.test(lineUserId || "") || !client?.id || client.fields?.line_user_id !== lineUserId) return null;
  const name = $2(client.fields.mmd_client_name);
  return name ? { per_rename: name.slice(0, 180), rename_source: "exact_line_client_per_rename_v1", rename_record_id: client.id } : null;
}`],
];

export const STAGES = Object.freeze({ phase1: LATER_EDITS, 'two-models': [], 'read-fields': FIELD_EDITS });

export function splitBlock(code) {
  const start = code.indexOf(BLOCK_BEGIN), end = code.indexOf(BLOCK_END);
  assert.ok(start > 0 && end > start, 'release the urgent LINE work first');
  assert.ok(code.indexOf(BLOCK_BEGIN, start + 1) < 0 && code.indexOf(BLOCK_END, end + 1) < 0, 'expected one block');
  return { before: code.slice(0, start), after: code.slice(end + BLOCK_END.length) };
}
export const outside = code => { const { before, after } = splitBlock(code); return before + after; };

export function editStage(stage, text) {
  assert.ok(Object.hasOwn(STAGES, stage), 'unknown stage');
  if (stage === 'two-models') return editTwoModels(text, applyEdits);
  const out = applyEdits(text, STAGES[stage]);
  // The importer still stores the raw rename it was given, as a draft.
  if (stage === 'read-fields') {
    const reads = out.split('\n').filter(line => /Current LINE Rename|line_renamed_name|per_manual_rename/.test(line));
    assert.deepEqual(reads.map(line => line.slice(0, 200)).filter(line => !/input\.current_line_rename,$|^ +(?:canonicalRenamedNameField|legacyRenamedNameField): /.test(line)), [], 'the rename is still read somewhere');
  }
  return out;
}

export async function overlayStage(stage, code) {
  const { before, after } = splitBlock(code);
  const text = editStage(stage, before + after), end = text.lastIndexOf('\nexport {\n');
  assert.ok(end > 0, 'expected the export list');
  return text.slice(0, end + 1) + BLOCK_BEGIN + await buildLineUrgent({ twoModels: usesTwoModels(text) }) + BLOCK_END + text.slice(end + 1);
}
