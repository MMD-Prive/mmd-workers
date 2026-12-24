// Adds the Public renewal quote (MMD Member, Elite, Red Card) to a bundled member-pages-worker
// module: the bundled copy, not src/, is what serves the renewal page. The quote stays off until
// LIFF_PUBLIC_RENEWAL_ENABLED="true". Run directly to patch the copy in this repository.
import { readFileSync, writeFileSync } from "node:fs";
import { BASELINE } from "./member-pages-promotions-patch.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const inline = path => read(path).replace(/^import .*\n/gm, "").replace(/^export /gm, "");
export const publicRenewalHelper = () => `// public renewal: begin (scripts/member-pages-public-renewal-patch.mjs)
var publicRenewal = (() => {
const { membershipMinSpend, membershipPrice } = scheduledPromotions;
${inline("shared/public-renewal.mjs")}${inline("member-pages-worker/src/public-renewal-offer.js")}return { publicRenewalPackage, resolvePublicRenewalOffer };
})();
// public renewal: end
`;
const NEEDS = ["privateRenewalPriceEligible", "privateRenewalTiming", "readMemberHistoryPreload", "readEntitlementSnapshot"];
// Each text must be there exactly this many times; the store is bundled twice.
const EDITS = [
  [2, /^( *)if \(!sessionId \|\| !lineSubject\(lineUserId\) \|\| !CORE_PACKAGE_CODES\.has\(packageCode\) \|\| !\(amountThb > 0\)\) throw/gm,
    (_, pad) => `${pad}const requestedPackage = CORE_PACKAGE_CODES.has(packageCode) ? packageCode : void 0;\n${pad}if (!sessionId || !lineSubject(lineUserId) || !(requestedPackage || publicRenewal.publicRenewalPackage(sessionId) === packageCode) || !(amountThb > 0)) throw`],
  [2, /existing\[0\]\.fields\?\.requested_package !== packageCode \|\| Number\(existing\[0\]\.fields\?\.renewal_amount_thb\)/g,
    () => "(existing[0].fields?.requested_package || void 0) !== requestedPackage || Number(existing[0].fields?.renewal_amount_thb)"],
  [2, /^( *source_channel: "line_liff",\n *)requested_package: packageCode,(\n *renewal_amount_thb: amountThb,)/gm,
    (_, head, tail) => `${head}...requestedPackage ? { requested_package: requestedPackage } : {},${tail}`],
  [1, /(async function renewalSessionId\(env, lineUserId, packageCode, expiry, signupTerms = false)\) \{/g, (_, head) => head + ", publicAmount = 0) {"],
  [1, /\$\{signupTerms \? ":signup_terms" : ""\}`/g, () => "${signupTerms ? \":signup_terms\" : \"\"}${publicAmount ? `:public-${publicAmount}` : \"\"}`"],
  [1, /const base = (addBangkokCalendarYears\d*\(new Date\(start\), Number\(offer\.membership_years\)\));/g,
    (_, years) => `const base = offer.membership_days ? new Date(start.getTime() + offer.membership_days * 86400000) : ${years};`],
  [1, /^( *)offer = await (applyRenewalSpendTerms\d*\(env, input, await resolveCanonicalRenewalOffer\d*\(env, input\)\));/gm,
    (_, pad, quote) => `${pad}offer = await publicRenewal.resolvePublicRenewalOffer(env, input) || await ${quote};`],
  [1, /const profileExpiry = (clean\d*)\(session\.memberProfile\?\.membership_expires_at, 40\);/g,
    (_, clean) => `const profileExpiry = ${clean}(offer.current_expires_at ?? session.memberProfile?.membership_expires_at, 40);`],
  [1, /package_label: PACKAGE_LABELS\[offer\.package_code\] \|\| offer\.package_code,/g,
    () => "package_label: PACKAGE_LABELS[offer.package_code] || offer.package_label || offer.package_code,"],
  [1, /offer\.package_code, (clean\d*)\(session\.memberProfile\?\.membership_expires_at, 40\), offer\.signup_terms === true\)/g,
    (_, clean) => `offer.package_code, ${clean}(offer.public_renewal ? offer.current_expires_at : session.memberProfile?.membership_expires_at, 40), offer.signup_terms === true, offer.public_renewal ? offer.amount_thb : 0)`],
];

export const isPublicRenewalPatched = source => source.replace(/\r\n/g, "\n").includes(publicRenewalHelper());
export function applyPublicRenewalPatch(source) {
  if (source.includes("var publicRenewal = ")) throw new Error("public_renewal_patch_already_applied");
  for (const name of NEEDS) if (!new RegExp(`^(?:async )?function ${name}\\(`, "m").test(source)) throw new Error("public_renewal_patch_missing: " + name);
  const start = source.search(/^\/\/ src\/liff-renewal-card\.js$/m);
  if (start < 0) throw new Error("public_renewal_patch_anchor_changed: card");
  return EDITS.reduce((text, [count, find, replace], index) => {
    if ((text.match(find)?.length || 0) !== count) throw new Error("public_renewal_patch_anchor_changed: " + index);
    return text.replace(find, replace);
  }, source.slice(0, start) + publicRenewalHelper() + source.slice(start));
}
if (process.argv[1]?.endsWith("member-pages-public-renewal-patch.mjs")) {
  writeFileSync(new URL("../" + BASELINE, import.meta.url), applyPublicRenewalPatch(read(BASELINE)));
}
