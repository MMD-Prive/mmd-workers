// Adds owner-scheduled promotions to a bundled member-pages-worker module, so the expiry a
// customer sees before paying is the one approval grants. The bundled copy is what serves the
// renewal page. Run directly to patch the copy in this repository.
import { readFileSync, writeFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const inline = path => read(path).replace(/^import .*\n/gm, "").replace(/^export /gm, "");
export const promotionsHelper = () => `// scheduled promotions: begin (scripts/member-pages-promotions-patch.mjs)
var scheduledPromotions = (() => {
${inline("shared/membership-promotions.mjs")}${inline("shared/membership-promotion-policy.mjs")}${inline("member-pages-worker/src/membership-promotions-client.js")}const { withCareBackQuote } = (() => {
const guardOnePlusOne = (() => {
${inline("shared/care-back-one-plus-one.mjs")}return guardOnePlusOne;
})();
${inline("shared/care-back-premium-90.mjs")}${inline("member-pages-worker/src/care-back-renewal-quote.js")}return { withCareBackQuote };
})();
return { managedPromotion, readCurrentPromotions, membershipPrice, membershipMinSpend, orderPriceKey,
  withMembershipOffers: (request, env, next, now) => withCareBackQuote(request, env, () => withMembershipOffers(request, env, next, now), now) };
})();
// scheduled promotions: end
`;
// The live module bundles some of these functions twice, the second time with a "2" suffix.
const EDITS = [
  [/(function currentPrivateMembershipPromotion\d*\(\{ package_code = "", paid_at = "", action = "", existing_member = false, prior_expire_at = "") \} = \{\}\) \{\n/g,
    `$1, promotions = [] } = {}) {
  const managed = scheduledPromotions.managedPromotion(promotions, { package_code: String(package_code || "").trim().toLowerCase(), paid_at, action, existing_member });
  if (managed !== void 0) return managed;\n`],
  [/^    promotion: (currentPrivateMembershipPromotion\d*)\(\{ (package_code: packageCode, paid_at: now\.toISOString\(\), action: "renewal", existing_member: true, prior_expire_at: session\.member_profile\.membership_expires_at \}\)),/gm,
    "    promotion: await scheduledPromotions.readCurrentPromotions(env).then((promotions) => promotions && $1({ promotions, $2),"],
  [/(function projectKenjiRenewalPromotion\(membership = \{\}, now = (?:\/\* @__PURE__ \*\/ )?new Date\(\))\) \{\n/g, "$1, promotions = []) {\n"],
  [/^  const offer = (currentPrivateMembershipPromotion\d*)\(\{ (package_code: packageCode, paid_at: now\.toISOString\(\), action: "renewal", existing_member: true, prior_expire_at: membership\.expire_at \}\);)/gm,
    `  if (!promotions) return { authority, status: "review_required", reason: "promotions_unavailable" };
  const offer = $1({ promotions, $2`],
  [/projection\.promotion = projectKenjiRenewalPromotion\(promotionMembership\);/g,
    "projection.promotion = projectKenjiRenewalPromotion(promotionMembership, new Date(), await scheduledPromotions.readCurrentPromotions(env));"],
];

// Fixed prices become a look-up. Every copy in the module must change, so the patch fails when
// a known price is left over.
export const price = (audience, code, field, thb) => `get ${field}() { return scheduledPromotions.membershipPrice("${audience}", "${code}", ${thb}); }`;
export const spend = (code, thb) => `get min_spend_thb() { return scheduledPromotions.membershipMinSpend("${code}", ${thb}); }`;
const PRICE_EDITS = [
  [/(label:\s*"MMD Member",\s*)amount_thb:\s*690\b/g, (_, head) => head + price("signup", "mmd_member", "amount_thb", 690)],
  [/(label:\s*"Elite",\s*)amount_thb:\s*4990\b/g, (_, head) => head + price("signup", "elite", "amount_thb", 4990)],
  [/(label:\s*"Red Card",\s*)amount_thb:\s*11499\b/g, (_, head) => head + price("signup", "red_card", "amount_thb", 11499)],
  [/(standard: Object\.freeze\(\{ )min_spend_thb: (?:1e4|10000)\b/g, (_, head) => head + spend("standard", 10000)],
  [/(premium: Object\.freeze\(\{ )min_spend_thb: (?:2e4|20000)\b/g, (_, head) => head + spend("premium", 20000)],
  [/base_amount_thb:\s*(?:1e3|1000)\b/g, () => price("renewal", "standard", "base_amount_thb", 1000)],
  [/base_amount_thb:\s*2500\b/g, () => price("renewal", "premium", "base_amount_thb", 2500)],
  [/signup_amount_thb:\s*1199\b/g, () => price("signup", "standard", "signup_amount_thb", 1199)],
  [/signup_amount_thb:\s*2999\b/g, () => price("signup", "premium", "signup_amount_thb", 2999)],
  [/signup(Premium|Standard): "([^"\n]*?)(?:2,999|1,199)([^"\n]*)"/g, (_, name, before, after) =>
    `get signup${name}() { return "${before}" + scheduledPromotions.membershipPrice("signup", "${name.toLowerCase()}", ${name === "Premium" ? 2999 : 1199}).toLocaleString("en-US") + "${after}"; }`],
  [/(standard: Object\.freeze\(\{ )amount: 1e3\b/g, (_, head) => head + price("renewal", "standard", "amount", 1000)],
  [/(premium: Object\.freeze\(\{ )amount: 2500\b/g, (_, head) => head + price("renewal", "premium", "amount", 2500)],
  [/(`liff-renewal:\$\{lineUserId\}:\$\{packageCode\}:\$\{expiry\})/g, "$1${scheduledPromotions.orderPriceKey(\"renewal\", packageCode)}"],
  [/("public-membership:"\s*\+\s*(\w+)\s*\+\s*":"\s*\+\s*(\w+))/g, '$1 + scheduledPromotions.orderPriceKey("signup", $3)'],
];
const LEFT_OVER = /\bamount_thb:\s*(?:690|4990|11499)\b|\bbase_amount_thb:\s*\d|\bsignup_amount_thb:\s*\d/;

// The signup screen travels inside the module as one string.
const CLIENT_LINE = /^var LIFF_SIGNUP22_CLIENT = (".*");?$/m;
const CLIENT_EDITS = [
  ["let busy = false,", "let offers = {}, busy = false,"],
  ["  if (rows.length !== 1) throw Error('CATALOG');\n", "  if (rows.length !== 1) throw Error('CATALOG');\n  offers = r.body;\n"],
  ["function unavailable(message, retry,", `const promotionFor = (kind, tier) => (Array.isArray(offers[kind + '_promotions']) ? offers[kind + '_promotions'] : []).find(p => p?.package_code === tier);
function promotionPeriod(p) {
  const show = (t, options) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok', ...options }).format(new Date(t));
  const from = Date.parse(p.starts_at), to = Date.parse(p.ends_before) - 1;
  return Number.isFinite(from) && Number.isFinite(to) ? show(from) + ' – ' + show(to, { year: 'numeric' }) : '';
}
function signupPromotion(tier) {
  const p = promotionFor('signup', tier);
  if (!p) return;
  const panel = item(plans, 'div', '', 'panel quote');
  item(panel, 'small', 'PROMOTION', 'cb-kicker');
  item(panel, 'b', 'สมัครใหม่ แถมเพิ่ม ' + bonusText(p));
  qrow(panel, 'ช่วงโปร', promotionPeriod(p));
  qrow(panel, 'รวมใช้ได้', (tier === 'premium' ? 2 : 1) + ' ปี + ' + bonusText(p), 'bonus');
  item(panel, 'p', 'สำหรับสมาชิกใหม่ · นับจากวันที่โอนเงิน');
}
function unavailable(message, retry,`],
  ["'สมัครใหม่ · ' + (tier === 'premium' ? 2 : 1) + ' ปี');\n", `'สมัครใหม่ · ' + (tier === 'premium' ? 2 : 1) + ' ปี');
    const deal = item(text, 'small');
    readCatalog().then(() => { const p = promotionFor('signup', tier); if (p) deal.textContent = 'แถม ' + bonusText(p) + ' · ' + promotionPeriod(p) }).catch(() => {});
`],
  ["  if (world === 'public') { try { await readCatalog() } catch {} }\n  else {", "  try { await readCatalog() } catch {}\n  if (world !== 'public') {"],
  ["  summary(world);\n", "  summary(world);\n  if (world === 'private') signupPromotion(code);\n"],
  ["function careBackTerms(parent) {", "function careBackTerms(parent, offer = {}) {\n  const scheduled = promotionFor('renewal', String(offer.package_code || '').toLowerCase());"],
  ["  ]) item(parent, 'p', line, 'term');", "  ]) if (!(scheduled && line.startsWith('Premium ต่อ')) && !(offers.renewal_price_changed?.length && line.startsWith('ราคาต่ออายุ'))) item(parent, 'p', line, 'term');\n  if (scheduled) item(parent, 'p', 'ช่วงโปร ' + promotionPeriod(scheduled) + ' · นับจากวันที่โอนเงิน', 'term');"],
  ["careBackTerms(terms);", "careBackTerms(terms, offer);"],
  ["careBackTerms(promo);", "careBackTerms(promo, offer);"],
  ["async function renewal() {\n", "async function renewal() {\n  try { await readCatalog() } catch {}\n"],
];
export function patchSignupClient(client) {
  return CLIENT_EDITS.reduce((text, [find, replace]) => {
    if (text.split(find).length !== 2) throw new Error("promotions_patch_client_changed: " + find.slice(0, 40));
    return text.replace(find, () => replace);
  }, client);
}
function patchPrices(source) {
  let text = PRICE_EDITS.reduce((out, [find, replace]) => {
    if (!out.match(find)) throw new Error("promotions_patch_price_changed: " + find);
    return out.replace(find, replace);
  }, source);
  if (LEFT_OVER.test(text)) throw new Error("promotions_patch_price_left: " + text.match(LEFT_OVER)[0]);
  const client = text.match(CLIENT_LINE);
  if (client) text = text.replace(CLIENT_LINE, () => `var LIFF_SIGNUP22_CLIENT = ${JSON.stringify(patchSignupClient(JSON.parse(client[1])))};`);
  const entry = [...text.matchAll(/^  (\w+) as default,?$/gm)];
  if (entry.length !== 1) throw new Error("promotions_patch_entry_changed");
  return text.replace(entry[0][0], entry[0][0].replace(entry[0][1], "membership_offers_entrypoint")) + `
var membership_offers_entrypoint = {
  ...${entry[0][1]},
  fetch(request, env = {}, ctx) {
    return scheduledPromotions.withMembershipOffers(request, env, () => ${entry[0][1]}.fetch(request, env, ctx));
  }
};
`;
}

export const BASELINE = "member-pages-worker/live-baseline/member-pages-worker.js";
export const isPatched = source => source.replace(/\r\n/g, "\n").includes(promotionsHelper());
export function applyPromotionsPatch(source) {
  if (source.includes("var scheduledPromotions = ")) throw new Error("promotions_patch_already_applied");
  const start = source.search(/^function currentPrivateMembershipPromotion\(/m);
  const quotes = source.match(/^    promotion: currentPrivateMembershipPromotion\d*\(\{[^\n]*action: "renewal"/gm)?.length || 0;
  if (start < 0) throw new Error("promotions_patch_anchor_changed: rule");
  return patchPrices(EDITS.reduce((text, [find, replace], index) => {
    const count = text.match(find)?.length || 0;
    // Every quote in the module must be covered; the chat edits exist once.
    if (index < 2 ? !count || index === 1 && count !== quotes : count !== 1) throw new Error("promotions_patch_anchor_changed: " + index);
    return text.replace(find, replace);
  }, source.slice(0, start) + promotionsHelper() + source.slice(start)));
}
if (process.argv[1]?.endsWith("member-pages-promotions-patch.mjs")) {
  writeFileSync(new URL("../" + BASELINE, import.meta.url), applyPromotionsPatch(read(BASELINE)));
}
