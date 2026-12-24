// Stop reading names, levels and dates out of the owner's LINE rename in the active member-pages module.
// Same behaviour as the source change in this branch, made as small edits because the deployed module is
// not built from main and holds several older copies of the same code.
// The rows themselves are still read: they say which customer a LINE account belongs to.
import assert from 'node:assert/strict';
import { sha256 } from './care-back-november-policy-release.mjs';

// Reviewed 2026-12-24: every part of the active version that reads the rename, before and after.
// Several member pages are served by member-reads-3522.mjs, so changing the main module alone is not enough.
export const PARTS = Object.freeze({
  'model-console-live-entrypoint.js': { live: '722cd6e6f35a9c337e14f7cab81f0923fe84f53265ca90c6bced3219261490fc', candidate: '4af6968fab2a153fd7189b7fc8bf96466b3c34abc19ffa2ebb3aac9afa351e80' },
  'member-reads-3522.mjs': { live: '2ea54058c60ac1ff1bb0447fc47d26f1aa367b3d22fb638890eba2ab63aada86', candidate: '2be939ed9009ecb9134a3488399ba14b38c42175a34dc7aea6194892c37f0d2d' },
  'member-flush-discovery.mjs': { live: 'cacaacbf5a0e9bd54e38bda92fb0919b75d11dd7f514f302583f49192cf46cf7', candidate: '1356d8c585a7de40cdce03d6d0a3dabad916dc1f340605cc7b743c2e42c5325e' },
  'member-pages-worker/src/member-email-recovery.js': { live: '8e96da461a0c46bebfad61ef795b11affca387079c172c07505ae8b3364bf5db', candidate: 'a726f2d89999d8c0cced0f3877903e54c39b9b2a949d00830c1aef4d271e248d' },
  'member-pages-worker/src/member-app-api-runtime.js': { live: '39dc2149a29d3be675e8cd0526391f12861999a71f26e80bbbfa2c3e3ae83c22', candidate: '5222590fcbb8c9e0524fd97d9ed741110a731bc982f08016c1557727135e3926' },
  'member-pages-worker/src/member-history-recovery.js': { live: 'eaa2d07244823017bc375878601a4322665d54111e0526857160a334bb14994d', candidate: '6b82f283f882b32dce9e9f7ffedb0c55c6208e240807c48f708167c006c7cdc5' },
  'shared/my-mmd-fast-trust-source.mjs': { live: '46c7eeec32f0b629150bf69819d2d50f6f188d90fa053f3ffbd60508c1442608', candidate: 'c38de8ddaa83e81372dcfb87727ebf387df27e7cb669899c258a68b6bf3cc79c' },
});
// The same, when the two-models release (member-pages-two-model-overlay.mjs) ran first.
export const AFTER_TWO_MODELS = Object.freeze({
  'model-console-live-entrypoint.js': { live: '82dae3d72c70de9dad7aae86cd56c9c20ced08f71c23ff8d33b9db37a50d24f2', candidate: 'cc42d62605e21c120ba9bcc8a8b47ece0f988d20a4ce1371d9c3b3b2f8486342' },
  'member-reads-3522.mjs': { live: '579be3a0235b6a64842f40f0fa4afab95ba7bf826cc203aa79b98911be7828e9', candidate: '1aad115a93f3d187534c915e9ed7362ddb15357451e183594ee344c4d98a6698' },
});
const NAMES = Object.keys(PARTS);

// [label, text or pattern, replacement, places in each part above]
export const EDITS = [
  // VIP, SVIP and Black Card from the end of the name.
  ['name reader', /(function fastTrustRenamedName\d*\([^\n]*\{\n)  const fields = [^\n]*\n  const names = \[\n[^\]]*\]\.filter\(Boolean\);\n  for \(const name of names\) \{\n[^}]*\}\n(  return "";\n\})/g, '$1$2', [2, 1, 1, 0, 0, 0, 1]],
  ['name reader, small copy', 'function Vi(e,t=Ct()){let r=e?.fields&&typeof e.fields=="object"?e.fields:{},n=[t?.renamedNameField,se.canonicalRenamedNameField,se.legacyRenamedNameField].filter(Boolean);for(let i of n){let a=Qt(r[i]);if(a)return a}return""}', 'function Vi(e,t=Ct()){return""}', [1, 0, 0, 0, 0, 0, 0]],
  ['name field names', /,?\n  canonicalRenamedNameField: "Current LINE Rename"(,\n[^}]*?),\n  legacyRenamedNameField: "line_renamed_name",?\n/g, '$1\n', [2, 1, 1, 0, 0, 0, 1]],
  ['name field setting', /    renamedNameField: safeFieldName\d*\(\n      env\.AIRTABLE_FAST_TRUST_RENAMED_NAME_FIELD,\n[^)]*\n    \),\n/g, '', [2, 1, 1, 0, 0, 0, 1]],
  ['name field, small copy', 'canonicalRenamedNameField:"Current LINE Rename",', '', [1, 0, 0, 0, 0, 0, 0]],
  ['old name field, small copy', ',legacyRenamedNameField:"line_renamed_name"', '', [1, 0, 0, 0, 0, 0, 0]],
  ['name field setting, small copy', 'renamedNameField:Zt(e.AIRTABLE_FAST_TRUST_RENAMED_NAME_FIELD,r?se.legacyRenamedNameField:se.canonicalRenamedNameField),', '', [1, 0, 0, 0, 0, 0, 0]],
  ['level from the name', /(async function buildFastTrustEntitlement\([^\n]*\{\n)/g, '$1  return null;\n', [1, 1, 1, 0, 0, 0, 0]],
  ['level from the name: evidence', '      line_renamed_name: winner.renamed,\n', '', [1, 1, 1, 0, 0, 0, 0]],
  // Old import rows never name a level; one once sorted as a member holds a signup back for a person to look at.
  ['old row', /function (legacySignal\d*)\(record\) \{\n  const fields = (asObject\d*)\(record\?\.fields\);\n  const rename = (asString\d*)\([\s\S]*?parsedLevel = (normalizeLevel\d*)\([\s\S]*?parsedStatus = (normalizeLegacyStatus\d*)\([\s\S]*?\n\}\n/g,
    `function $1(record) {
  const fields = $2(record?.fields);
  const review = /^line_ofc_per_rename_v\\d+_/.test($3(fields["Import ID"], 120)) || !["unknown", "guest"].includes($4(fields.parsed_client_level || fields.parsed_membership_tier)) || ["member", "review_required"].includes($5(fields.parsed_membership_status));
  return { level: "unknown", membershipStatus: review ? "review_required" : "unknown", parseConfidence: null, renameSignal: false, createdAt: 0 };
}
`, [2, 1, 0, 0, 1, 0, 0]],
  ['old rows', /(function displayFromRecords(\d*)\([^\n]*\n)  const selected = selectSignal\(records, signalSource\);\n/g,
    '$1  const selected = (Array.isArray(records) ? records : []).map(legacySignal$2).find((item) => item.membershipStatus !== "unknown") || null;\n', [2, 1, 0, 0, 1, 0, 0]],
  ['old row, small copy', /function rl\(e\)\{let t=We\(e\?\.fields\),.*?createdAt:d\}\}/g,
    'function rl(e){let t=We(e?.fields),r=/^line_ofc_per_rename_v\\d+_/.test(x(t["Import ID"],120))||!["unknown","guest"].includes(Jc(t.parsed_client_level||t.parsed_membership_tier))||["member","review_required"].includes(Zc(t.parsed_membership_status));return{level:"unknown",membershipStatus:r?"review_required":"unknown",parseConfidence:null,renameSignal:!1,createdAt:0}}', [1, 0, 0, 0, 0, 0, 0]],
  ['old rows, small copy', 'function Zr(e,t,r,n=void 0){let i=t(e,n),', 'function Zr(e,t,r,n=void 0){let i=(Array.isArray(e)?e:[]).map(rl).find(s=>s.membershipStatus!=="unknown")||null,', [1, 0, 0, 0, 0, 0, 0]],
  // Names shown or searched.
  ['history name', /(client_display_name: bounded\d*\()fields\.line_renamed_name \|\| fields\.normalized_name,/g, '$1fields.line_display_name,', [3, 1, 0, 0, 0, 1, 0]],
  ['private history name', /(client_display_name: bounded\d*\()fields\["Current LINE Rename"\] \|\| /g, '$1', [3, 1, 0, 0, 0, 1, 0]],
  ['recovery search', /"normalized_name,line_display_name,line_renamed_name,Display Name,Current LINE Rename"/g, '"line_display_name,Display Name"', [4, 1, 0, 1, 0, 0, 0]],
  // Booking: the name comes from the search index row the owner confirmed.
  ['booking, current rows', / \|\| clean\d*\(f\["Current LINE Rename"\]\) !== \[\.\.\.names\]\[0\]/g, '', [1, 1, 0, 0, 0, 0, 0]],
  ['booking, old rows', / \|\| clean\d*\(f\.line_renamed_name\) && clean\d*\(f\.line_renamed_name\) !== \[\.\.\.names\]\[0\]/g, '', [1, 1, 0, 0, 0, 0, 0]],
  ['booking, source row', / && clean\d*\(source\.fields\?\.line_renamed_name\) === \[\.\.\.names\]\[0\]/g, '', [1, 1, 0, 0, 0, 0, 0]],
  // Kenji: a known customer, never a level or a date read from the name.
  ['kenji, row check', ' && typeof f2["Current LINE Rename"] === "string" && f2["Current LINE Rename"].trim()', '', [1, 1, 0, 0, 0, 0, 0]],
  ['kenji, evidence', /  const f = rows\[0\]\.fields, start = parsePerRenameStartDate\([\s\S]*?\n  const nonExpiring = level === "svip" && !fact;\n/g,
    `  const f = rows[0].fields, fact = ACCOUNT_FACTS[lineUserId], start = fact?.start_date || null;
  const level = "unknown", conflict = "", nonExpiring = false;
  const expiry = fact?.expiry_date || (fact?.years ? membershipExpiryFromStart(start, fact.years) : "");
  const provenance = expiry ? fact.source : "";
`, [1, 1, 0, 0, 0, 0, 0]],
  ['kenji, offer', /,\n    \.\.\.accountEvidenceMatches && [^\n]*\n/g, '\n', [1, 1, 0, 0, 0, 0, 0]],
  ['kenji, fields', '"LINE User ID", "Current LINE Rename", "Source Hash"', '"LINE User ID", "Source Hash"', [1, 1, 0, 0, 0, 0, 0]],
];

export function applyReadFields(source, name) {
  const part = NAMES.indexOf(name);
  assert.ok(part >= 0, 'unreviewed part ' + name);
  let out = source;
  for (const [label, find, replacement, places] of EDITS) {
    const found = typeof find === 'string' ? out.split(find).length - 1 : [...out.matchAll(find)].length;
    assert.equal(found, places[part], 'unexpected number of places in ' + name + ' for: ' + label);
    out = typeof find === 'string' ? out.replaceAll(find, () => replacement) : out.replace(find, replacement);
  }
  assert.ok(!/Current LINE Rename|line_renamed_name/.test(out), name + ' still reads the rename');
  return out;
}

export function buildPart(name, bytes) {
  const known = [PARTS[name], AFTER_TWO_MODELS[name]].find(row => row?.live === sha256(bytes));
  assert.ok(known, 'active ' + name + ' changed');
  const candidate = Buffer.from(applyReadFields(Buffer.from(bytes).toString('utf8'), name));
  assert.equal(sha256(candidate), known.candidate, 'reviewed candidate drift in ' + name);
  return candidate;
}
