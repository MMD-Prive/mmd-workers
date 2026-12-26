// Choose a membership once: the package picked on the website is carried into the LINE signup
// page, which goes straight to its summary. Older signup and renewal links open the same light
// pages. Edits only the page router and the page script inside the active module.
// The package in a link only preselects. Prices, eligibility and checkout stay with the server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha256 } from './care-back-november-policy-release.mjs';

// Reviewed 2026-12-24: the module made by the urgent LINE release, and the result made from it.
export const V657_SHA256 = 'f161b1d6f03bf538f74548c9167f2f8274536125562270fa0a2b5223109bc277';
export const V657_CANDIDATE_SHA256 = 'c7924d233cedbeeaa43dea85992d120b41de2601f1703eb563b367a347cbf58d';
// Retain the separate #3893 path for its reviewed module only.
export const LIVE_SHA256 = 'a441b89c74d65ebf282043230f175f5023164717db2e4200b3064399e1753739';
export const CANDIDATE_SHA256 = '722cd6e6f35a9c337e14f7cab81f0923fe84f53265ca90c6bced3219261490fc';

export const ROUTER = `var LIFF_SIGNUP22_PACKAGES = ["mmd_member", "elite", "standard", "premium"];
// These links need the older page: promotion codes, campaigns, albums and other languages.
var LIFF_SIGNUP22_KEEP = ["promo_code", "campaign", "return_to", "ref", "album", "model", "grant", "session_id", "scenario"];
function liffSignup22Choice(read, intent, view) {
  const known = (value) => LIFF_SIGNUP22_PACKAGES.includes(value) ? value : "";
  if (intent === "status" && !view && read("return_to")) {
    // The website sends a visitor without a LINE session here with the package they picked.
    const base = "https://mmdbkk.com";
    let back;
    try { back = new URL(read("return_to"), base); } catch { return null; }
    const chosen = known(back.searchParams.get("package") || "");
    return back.origin === base && back.pathname === "/pay/membership" && ["mmd_member", "elite"].includes(chosen) && !read("campaign")
      ? { intent: "signup", view: LIFF_SIGNUP22_ENTRIES.signup, chosen } : null;
  }
  if (intent !== "signup" && intent !== "renew") return null;
  const older = ["", intent === "signup" ? "signup" : "package"];
  const chosen = intent === "signup" ? known(read("package").trim().toLowerCase()) : "";
  if (view === LIFF_SIGNUP22_ENTRIES[intent]) return { intent, view, chosen };
  if (!older.includes(view) || LIFF_SIGNUP22_KEEP.some((key) => read(key))) return null;
  // Older links also accept a promotion as "code"; LINE's own login code always comes with "state".
  if (read("code") && !read("state") || !/^(th\\b|$)/i.test(read("lang") || read("locale"))) return null;
  return { intent, view: LIFF_SIGNUP22_ENTRIES[intent], chosen };
}
`;

export const MODULE_EDITS = [
  ['router', 'function liffSignup22Params(url) {\n', ROUTER + 'function liffSignup22Params(url) {\n'],
  ['chosen package', `  return {
    intent: String(read("intent") || read("liff_intent")).trim().toLowerCase(),
    view: String(read("view")).trim().toLowerCase()
  };
`, `  const intent = String(read("intent") || read("liff_intent")).trim().toLowerCase();
  const view = String(read("view")).trim().toLowerCase();
  return liffSignup22Choice(read, intent, view) || { intent, view };
`],
  ['page setting', '    mode: params.intent,\n    entryView: params.view,\n', '    mode: params.intent,\n    chosen: params.chosen || "",\n    entryView: params.view,\n'],
];

export const CLIENT_EDITS = [
  ['public packages', "const isPrivate = tier => privateTiers.includes(tier);\n", `const isPrivate = tier => privateTiers.includes(tier);
const publicTiers = ['mmd_member', 'elite'];
const publicPlan = tier => (Array.isArray(offers.packages) ? offers.packages : []).find(p => publicTiers.includes(tier) && p?.package_code === tier && Number.isSafeInteger(p.amount_thb) && p.amount_thb > 0 && Number.isInteger(p.duration_days) && p.duration_days > 0);
`],
  ['one catalog read', "async function readCatalog() {\n  if (catalog) return catalog;\n", `let catalogRead = null;
function readCatalog() {
  if (catalog) return Promise.resolve(catalog);
  return catalogRead ||= loadCatalog().finally(() => { catalogRead = null });
}
async function loadCatalog() {
`],
  ['choice', `  let p;
  try { p = await readCatalog() } catch`, `  try { await readCatalog() } catch`],
  ['choice rows', `  page(2, 'เลือกสมาชิกสำหรับ ' + p.duration_days + ' วัน');
  const row = action('', () => {}, 'planrow'); row.setAttribute('aria-pressed', 'true');
  const art = item(row, 'img'); art.alt = ''; art.src = asset('assets/member.webp');
  const text = item(row, 'span', '', 'text'); item(text, 'b', names.mmd_member); item(text, 'small', 'สมัครใหม่ · ' + termText(p.duration_days));
  item(row, 'strong', baht(p.amount_thb)); item(row, 'span', '', 'selection');
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember('mmd_member')) verify() });
`, `  page(2, 'เลือกแพ็กเกจสมาชิกครับ');
  for (const tier of publicTiers) {
    const p = publicPlan(tier);
    if (!p) continue;
    const row = action('', () => { code = tier; for (const el of plans.querySelectorAll('.planrow')) el.setAttribute('aria-pressed', String(el === row)) }, 'planrow');
    row.setAttribute('aria-pressed', String(code === tier));
    const text = item(row, 'span', '', 'text'); item(text, 'b', names[tier]); item(text, 'small', 'สมัครใหม่ · ' + termText(p.duration_days));
    item(row, 'strong', baht(p.amount_thb)); item(row, 'span', '', 'selection');
  }
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember(code)) verify() });
`],
  ['choice start', "async function choose() {\n  code = 'mmd_member';\n", "async function choose() {\n  if (!publicTiers.includes(code)) code = 'mmd_member';\n"],
  ['open in LINE', "encodeURIComponent(CONFIG.entryView || ENTRIES[MODE] || '')));\n", "encodeURIComponent(CONFIG.entryView || ENTRIES[MODE] || '') + (MODE === 'signup' ? '&package=' + code : '')));\n"],
  ['summary', "  if (world === 'public' && catalog) { item(panel, 'b', names.mmd_member + ' · ' + termText(catalog.duration_days)); item(panel, 'p'); item(panel, 'strong', baht(catalog.amount_thb)); return }\n",
    "  const plan = world === 'public' && publicPlan(code);\n  if (plan) { item(panel, 'b', names[code] + ' · ' + termText(plan.duration_days)); item(panel, 'p'); item(panel, 'strong', baht(plan.amount_thb)); return }\n"],
  ['read prices together', "  try { await readCatalog() } catch {}\n  if (world !== 'public') { try { privatePrices = await readPrivatePrices() } catch { privatePrices = null } }\n",
    "  await Promise.all([readCatalog().catch(() => {}), world !== 'public' && readPrivatePrices().catch(() => null).then(prices => { privatePrices = prices })]);\n"],
  ['checkout', "    if (world === 'public' && code === 'mmd_member' && catalog) checkout22(code, catalog.amount_thb, 'public');\n",
    "    if (world === 'public' && publicPlan(code)) checkout22(code, publicPlan(code).amount_thb, 'public');\n"],
  ['change package', "  action('กลับไปเลือกแพ็กเกจ', restart(world), 'secondary-action');\n}\n// CARE BACK copy", "  action('เปลี่ยนแพ็กเกจ', restart(world), 'secondary-action');\n}\n// CARE BACK copy"],
  ['show the choice while checking', "'กำลังยืนยันตัวตนผ่าน LINE ก่อนแสดงสิทธิ์…', world);\n  try {\n", `'กำลังยืนยันตัวตนผ่าน LINE ก่อนแสดงสิทธิ์…', world);
  if (MODE === 'signup') {
    const panel = item(plans, 'div', '', 'panel'), title = item(panel, 'b', names[code]), amount = item(panel, 'strong');
    readCatalog().then(() => { const plan = publicPlan(code); if (plan) { title.textContent += ' · ' + termText(plan.duration_days); amount.textContent = baht(plan.amount_thb) } }).catch(() => {});
  }
  try {
`],
  ['start from the link', `  if (['mmd_member', ...privateTiers].includes(saved)) { code = saved; verify() }
  else if (new URL(location.href).searchParams.has('code'))`, `  const tiers = [...publicTiers, ...privateTiers], returning = new URL(location.href).searchParams.has('code');
  // After a LINE login in this tab the latest choice wins; otherwise the link does.
  const chosen = (returning ? [saved, CONFIG.chosen] : [CONFIG.chosen, saved]).find(tier => tiers.includes(tier));
  if (chosen) { code = chosen; remember(chosen); verify() }
  else if (returning)`],
];

const applyOnce = (text, edits) => edits.reduce((out, [id, before, after]) => {
  assert.equal(out.split(before).length, 2, 'expected one place for: ' + id);
  return out.replace(before, () => after);
}, text);
export const patchClient = client => applyOnce(client, CLIENT_EDITS);

const CLIENT_LINE = /^var LIFF_SIGNUP22_CLIENT = (".*");?$/gm;
export function applyChooseOnce(source) {
  assert.ok(!source.includes('liffSignup22Choice'), 'already applied');
  const found = [...source.matchAll(CLIENT_LINE)];
  assert.equal(found.length, 1, 'expected one page script');
  const client = JSON.stringify(patchClient(JSON.parse(found[0][1])));
  return applyOnce(source.replace(found[0][0], () => `var LIFF_SIGNUP22_CLIENT = ${client};`), MODULE_EDITS);
}

export function buildCandidate(bytes) {
  const digest = sha256(bytes);
  const expected = digest === V657_SHA256 ? V657_CANDIDATE_SHA256 : CANDIDATE_SHA256;
  assert.ok(digest === V657_SHA256 || digest === LIVE_SHA256, 'active module changed');
  const candidate = Buffer.from(applyChooseOnce(Buffer.from(bytes).toString('utf8')));
  assert.equal(sha256(candidate), expected, 'reviewed candidate drift');
  return candidate;
}

// Offline: node scripts/member-pages-choose-once-overlay.mjs <active module> <output>
if (process.argv[1]?.endsWith('member-pages-choose-once-overlay.mjs')) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.argv[3], buildCandidate(readFileSync(process.argv[2])));
}
