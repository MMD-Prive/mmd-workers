// Adds owner-scheduled promotions to a bundled member-pages-worker module, so the expiry a
// customer sees before paying is the one approval grants. The bundled copy is what serves the
// renewal page. Run directly to patch the copy in this repository.
import { readFileSync, writeFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const inline = path => read(path).replace(/^import .*\n/gm, "").replace(/^export /gm, "");
const HELPER = () => `// scheduled promotions: begin (scripts/member-pages-promotions-patch.mjs)
var scheduledPromotions = (() => {
${inline("shared/membership-promotions.mjs")}${inline("member-pages-worker/src/membership-promotions-client.js")}return { managedPromotion, readCurrentPromotions };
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

export const BASELINE = "member-pages-worker/live-baseline/member-pages-worker.js";
export const isPatched = source => source.replace(/\r\n/g, "\n").includes(HELPER());
export function applyPromotionsPatch(source) {
  if (source.includes("var scheduledPromotions = ")) throw new Error("promotions_patch_already_applied");
  const start = source.search(/^function currentPrivateMembershipPromotion\(/m);
  const quotes = source.match(/^    promotion: currentPrivateMembershipPromotion\d*\(\{[^\n]*action: "renewal"/gm)?.length || 0;
  if (start < 0) throw new Error("promotions_patch_anchor_changed: rule");
  return EDITS.reduce((text, [find, replace], index) => {
    const count = text.match(find)?.length || 0;
    // Every quote in the module must be covered; the chat edits exist once.
    if (index < 2 ? !count || index === 1 && count !== quotes : count !== 1) throw new Error("promotions_patch_anchor_changed: " + index);
    return text.replace(find, replace);
  }, source.slice(0, start) + HELPER() + source.slice(start));
}
if (process.argv[1]?.endsWith("member-pages-promotions-patch.mjs")) {
  writeFileSync(new URL("../" + BASELINE, import.meta.url), applyPromotionsPatch(read(BASELINE)));
}
