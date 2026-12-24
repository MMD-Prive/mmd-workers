// The urgent LINE work (365-day renewal spend rule, Public renewal, CARE BACK quotes, owner prices)
// as an overlay on the deployed member-pages-worker module. That module is not built from main and
// holds the renewal card twice, so both copies get the same rules here.
// With LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT and LIFF_PUBLIC_RENEWAL_ENABLED unset, prices stay as they are today.
// Pure: importing it never contacts production.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BASELINE, promotionsHelper, spend, price } from "./member-pages-promotions-patch.mjs";
import { publicRenewalHelper } from "./member-pages-public-renewal-patch.mjs";

// The spend rule is taken from the tested copy in this repository.
const baseline = readFileSync(new URL("../" + BASELINE, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const from = baseline.indexOf("// 365-day spend rule for renewals."), to = baseline.indexOf("function canonicalLineId2(", from);
assert.ok(from > 0 && to > from, "renewal spend rule missing");
const SPEND_RULE = baseline.slice(from, to);
for (const text of [spend("standard", 10000), spend("premium", 20000)]) assert.ok(SPEND_RULE.includes(text), "spend rule must read the owner's limits");

const HELPER = /\/\/ scheduled promotions: begin [^\n]*\n[\s\S]*?\n\/\/ scheduled promotions: end\n/g;
const NEEDS = ["privateRenewalPriceEligible", "privateRenewalTiming", "readMemberHistoryPreload", "readEntitlementSnapshot"];
const EDITS = [
  ["owner prices", 1, HELPER, () => promotionsHelper() + SPEND_RULE + publicRenewalHelper()],
  ["Elite price", 3, /(label:\s*"Elite",\s*)amount_thb:\s*4990\b/g, (_, head) => head + price("signup", "elite", "amount_thb", 4990)],
  ["Red Card price", 3, /(label:\s*"Red Card",\s*)amount_thb:\s*11499\b/g, (_, head) => head + price("signup", "red_card", "amount_thb", 11499)],
  ["signup price text", 2, /signup(Premium|Standard): "([^"\n]*?)(2,999|1,199)([^"\n]*)"/g, (_, name, before, amount, after) =>
    `get signup${name}() { return "${before}" + scheduledPromotions.membershipPrice("signup", "${name.toLowerCase()}", ${amount.replace(",", "")}).toLocaleString("en-US") + "${after}"; }`],

  // Renewal card, both copies.
  ["card: order name", 2, /(async function renewalSessionId\d*\(env, lineUserId, packageCode, expiry)\) \{/g, (_, head) => head + ", signupTerms = false, publicAmount = 0) {"],
  ["card: order key", 2, /`liff-renewal:\$\{lineUserId\}:\$\{packageCode\}:\$\{expiry\}\$\{scheduledPromotions\.orderPriceKey\("renewal", packageCode\)\}`/g,
    () => '`liff-renewal:${lineUserId}:${packageCode}:${expiry}${scheduledPromotions.orderPriceKey(signupTerms ? "signup" : "renewal", packageCode)}${signupTerms ? ":signup_terms" : ""}${publicAmount ? `:public-${publicAmount}` : ""}`'],
  ["card: order call", 2, /offer\.package_code, (clean\d*)\(session\.memberProfile\?\.membership_expires_at, 40\)\)/g,
    (_, clean) => `offer.package_code, ${clean}(offer.public_renewal ? offer.current_expires_at : session.memberProfile?.membership_expires_at, 40), offer.signup_terms === true, offer.public_renewal ? offer.amount_thb : 0)`],
  ["card: Red Card days", 2, /const base = (addBangkokCalendarYears\d*\(new Date\(start\), Number\(offer\.membership_years\)\));/g,
    (_, years) => `const base = offer.membership_days ? new Date(start.getTime() + offer.membership_days * 86400000) : ${years};`],
  ["card: offer", 2, /^( *)offer = await (resolveCanonicalRenewalOffer\d*)\(env, (sessionForOffer\d*)\(session\)(, quoteAt)?\);/gm, (_, pad, resolve, input, at = "") =>
    `${pad}const input = { ...${input}(session), member_id: session.memberId };\n`
    + `${pad}offer = await publicRenewal.resolvePublicRenewalOffer(env, input${at}) || await applyRenewalSpendTerms(env, input, await ${resolve}(env, input${at})${at});`],
  ["card: current expiry", 2, /const profileExpiry = (clean\d*)\(session\.memberProfile\?\.membership_expires_at, 40\);/g,
    (_, clean) => `const profileExpiry = ${clean}(offer.current_expires_at ?? session.memberProfile?.membership_expires_at, 40);`],
  ["card: package name", 2, /package_label: (PACKAGE_LABELS\d*)\[offer\.package_code\] \|\| offer\.package_code,/g,
    (_, labels) => `package_label: ${labels}[offer.package_code] || offer.package_label || offer.package_code,`],
  ["card: spend result", 2, /^( *)price_rule: offer\.price_rule,\n( *entitlement_granted: false,)/gm, (_, pad, next) =>
    `${pad}price_rule: offer.price_rule,\n${pad}...(offer.eligibility ? { renewal_eligibility: offer.eligibility, service_spend_365_thb: offer.service_spend_365_thb } : {}),\n${next}`],

  // The older payment button may only sell the renewal price.
  ["payment intent", 2, /^( *)renewalOffer = await (resolveCanonicalRenewalOffer\d*)\(env, session\);/gm, (_, pad, resolve) =>
    `${pad}renewalOffer = await applyRenewalSpendTerms(env, session, await ${resolve}(env, session));\n`
    + `${pad}if (renewalOffer.signup_terms) renewalOffer = { status: "review_required", reason: "renewal_card_required" };`],
  ["price check", 1, / \|\| payload\.amount_thb !== context\.amount_thb\) \{/g, () =>
    " || payload.amount_thb !== (renewalSpendMode(env) && payload.price_rule === `signup_terms_${context.package_code}` ? RENEWAL_SPEND_RULES[context.package_code].signup_amount_thb : context.amount_thb)) {"],
  ["price result", 1, /( *)const \{ state, \.\.\.safe \} = context;\n(?=  return new Response\(JSON\.stringify\(\{ \.\.\.payload, \.\.\.safe \}\))/g, (line, pad) => `${line}${pad}if (payload.renewal_eligibility) {
    safe.history_status = "verified";
    safe.amount_thb = payload.amount_thb;
    safe.price_rule = payload.price_rule;
    safe.discount_verified = payload.renewal_eligibility === "eligible";
  }
`],

  // Chat.
  ["chat: renewal", 1, /: await (resolveCanonicalRenewalOffer\d*)\(env, (\{\n      liff_intent: "renew",\n[\s\S]*?\n    \})\);/g,
    (_, resolve, input) => `: await renewalQuoteForChat(env, { line_user_id: lineUserId, member_id: resolved2.memberId }, await ${resolve}(env, ${input}));`],
  ["chat: rights", 1, /projection\.renewal = await (resolveCanonicalRenewalOffer\d*)\((\{ \.\.\.env, RENEWAL_OFFER_RESOLVER: [\s\S]*?\n      \})\);\n/g,
    (_, resolve, input) => `projection.renewal = await renewalQuoteForChat(env, { line_user_id: lineUserId, member_id: resolved2.memberId }, await ${resolve}(${input}));\n`],

  // Public levels have no requested_package choice; their session id names the package.
  ["store: package", 3, /^( *)if \(!sessionId \|\| !(lineSubject\d*)\(lineUserId\) \|\| !(CORE_PACKAGE_CODES\d*)\.has\(packageCode\) \|\| !\(amountThb > 0\)\) throw/gm, (_, pad, line, codes) =>
    `${pad}const requestedPackage = ${codes}.has(packageCode) ? packageCode : void 0;\n${pad}if (!sessionId || !${line}(lineUserId) || !(requestedPackage || publicRenewal.publicRenewalPackage(sessionId) === packageCode) || !(amountThb > 0)) throw`],
  ["store: same order", 3, /existing\[0\]\.fields\?\.requested_package !== packageCode \|\| Number\(existing\[0\]\.fields\?\.renewal_amount_thb\)/g,
    () => "(existing[0].fields?.requested_package || void 0) !== requestedPackage || Number(existing[0].fields?.renewal_amount_thb)"],
  ["store: record", 3, /^( *source_channel: "line_liff",\n *)requested_package: packageCode,(\n *renewal_amount_thb: amountThb,)/gm,
    (_, head, tail) => `${head}...requestedPackage ? { requested_package: requestedPackage } : {},${tail}`],

  // Approval names MMD Member and Elite by label only (#3858); without this neither can be renewed.
  ["entitlement: Public level", 1, /^( *package_code: )(text\d*\(fields\.package_code\))(,\n *relationship_tier: )/gm, (_, head, code, tail) =>
    `${head}${code} || (capability === CAPABILITIES.PUBLIC_MEMBER && { mmd_member: "mmd_member", elite: "elite", elite_membership: "elite" }[token2(fields.target_package_label)] || "")${tail}`],

  // Orders from before member binding never carried a price, so look for them without one.
  ["signup: order key", 1, /(async function purchaseSessionId\d*\(env, lineUserId, packageCode, memberRecordId = "")\) \{/g,
    (_, head) => head + ', priceKey = scheduledPromotions.orderPriceKey("signup", packageCode)) {'],
  ["signup: price key", 1, /scheduledPromotions\.orderPriceKey\("signup", packageCode\)(?= \+ \(memberRecordId)/g, () => "priceKey"],
  ["signup: earlier order", 1, /(const previousSessionId = memberRecordId \? await purchaseSessionId\d*\(env, session\.lineUserId, packageItem\.package_code)\)/g, (_, head) => head + ', "", "")'],
];
const LEFT_OVER = /\bamount_thb:\s*(?:690|4990|11499)\b|\bbase_amount_thb:\s*\d|\bsignup_amount_thb:\s*\d/;

export function overlayLineUrgent(code) {
  assert.ok(!code.includes("var publicRenewal = "), "the urgent LINE work is already present");
  for (const name of NEEDS) assert.ok(new RegExp(`^(?:async )?function ${name}\\(`, "m").test(code), "missing function: " + name);
  let out = code;
  for (const [label, count, find, replace] of EDITS) {
    assert.equal([...out.matchAll(find)].length, count, "unexpected number of places for: " + label);
    out = out.replace(find, replace);
  }
  assert.ok(!LEFT_OVER.test(out), "a fixed price is left");
  return out;
}
