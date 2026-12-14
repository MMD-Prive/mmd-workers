// QA-only delta over the pinned v289 export. Do not rebuild the bundled owner from an older repo snapshot.
import { createHash } from "node:crypto";

export const RECEIPT_VIEW_PINS = Object.freeze({
  "baseVersion": "5a788ef6-b93b-4356-acee-358004b612d2",
  "baseNumber": 289,
  "modules": {
    "kenji-cta-qa.mjs": {
      "before": "5d7e6c9c7d8b6394de48f2511c9800e790f4cbc9a082db8a9869b8ce3c2ea351",
      "after": "2590ae8f849c6b1d391fc7721a101c4dfad2983c4d66b803e1a3344704271c23"
    },
    "booking-flow.mjs": {
      "before": "1dada9e5a3a222809e71c1523e7810a2ae9b445b5e3b4db33877d32d6714afee",
      "after": "925d9bf78f616882a3b0af33616b945d606f8daa471a3bea9b2dfc650310b055"
    },
    "kenji-membership-signup.mjs": {
      "before": "3186509222f6c02231469ca4edb166ba93fe48ccc3e38063cfe75e1929fcd918",
      "after": "0ba88bb8b243f4b5e21f4bf55b8006d696b2480cbcc64a38c23dde948482716c"
    }
  },
  "preservedPolicy": {
    "name": "shared/membership-promotion-policy.mjs",
    "sha256": "9faad45c9e5074dd8496bbe473f2972d197a43edaa2042325b1c728f23affb63"
  }
});

export function rewriteOwner(source) {
  if (typeof source !== "string") throw new TypeError("Expected module source");
  const patches = [
  [
    "central-signup-policy-import",
    "import { bookingReturn } from \"./booking-flow.mjs\";\n",
    "import { bookingReturn } from \"./booking-flow.mjs\";\nimport { currentPrivateMembershipPromotion as currentSignupMembershipPromotion } from \"./shared/membership-promotion-policy.mjs\";\n"
  ],
  [
    "explicit-read-only-mode",
    "async function privateCheckoutResponse(request, url, env, code, base) {\n  if (request.method !== \"GET\" && request.method !== \"POST\") return json({ error: \"method_not_allowed\" }, 405);",
    "function isReadOnlyReceiptView(url) {\n  const target = url.pathname + url.search;\n  return !url.hash &&\n    /^\\/qa\\/kenji-cta\\/private-new\\/checkout\\/(standard|premium)$/.test(url.pathname) &&\n    /^\\?ref=QA-[a-f0-9-]{36}&view=receipt$/.test(url.search) &&\n    bookingReturn(target) === target;\n}\nasync function privateCheckoutResponse(request, url, env, code, base) {\n  const readOnlyView = isReadOnlyReceiptView(url);\n  if (url.searchParams.has(\"view\") && !readOnlyView) return json({ error: \"qa_receipt_not_found\" }, 404);\n  if (readOnlyView && request.method !== \"GET\") return json({ error: \"method_not_allowed\" }, 405);\n  if (request.method !== \"GET\" && request.method !== \"POST\") return json({ error: \"method_not_allowed\" }, 405);"
  ],
  [
    "no-verification-controls-in-read-view",
    "    const d1 = premiumD1Qa(env.QA_PREMIUM90_DB, account.accountKey, record, afterCutoff);\n    const verify = d1 ?? premiumCheckoutSandbox(account.storage, account.accountKey, record, afterCutoff ? \"after\" : \"before\");",
    "    const d1 = readOnlyView ? null : premiumD1Qa(env.QA_PREMIUM90_DB, account.accountKey, record, afterCutoff);\n    const verify = readOnlyView ? null : (d1 ?? premiumCheckoutSandbox(account.storage, account.accountKey, record, afterCutoff ? \"after\" : \"before\"));"
  ],
  [
    "hide-after-cutoff-action",
    "        ${afterCutoff ? \"<p>กรณี QA · ยืนยันยอดหลังปิดแคมเปญ</p>\" : code === \"premium\" ? `<a class=\"promotion-link\" href=\"${url.pathname}?qa_case=after\">เปิดกรณี QA หลัง cutoff</a>` : \"\"}",
    "        ${readOnlyView ? \"\" : afterCutoff ? \"<p>กรณี QA · ยืนยันยอดหลังปิดแคมเปญ</p>\" : code === \"premium\" ? `<a class=\"promotion-link\" href=\"${url.pathname}?qa_case=after\">เปิดกรณี QA หลัง cutoff</a>` : \"\"}"
  ],
  [
    "hide-receipt-post-form",
    "        <form method=\"post\" action=\"${checkoutPath}\"><button class=\"primary\" type=\"submit\">${record ? \"\\u0E2A\\u0E48\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\\u0E0B\\u0E49\\u0E33\" : \"\\u0E2A\\u0E23\\u0E49\\u0E32\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E0A\\u0E33\\u0E23\\u0E30\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\"}</button></form>",
    "        ${readOnlyView ? \"\" : `<form method=\"post\" action=\"${checkoutPath}\"><button class=\"primary\" type=\"submit\">${record ? \"\\u0E2A\\u0E48\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\\u0E0B\\u0E49\\u0E33\" : \"\\u0E2A\\u0E23\\u0E49\\u0E32\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E0A\\u0E33\\u0E23\\u0E30\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\"}</button></form>`}"
  ],
  [
    "disable-form-action-in-read-view",
    "    return lv15Page(title, body, { ...common, \"referrer-policy\": \"same-origin\" }, { active: \"card\", allowPaymentForm: true });",
    "    return lv15Page(title, body, { ...common, \"referrer-policy\": \"same-origin\" }, { active: \"card\", allowPaymentForm: !readOnlyView });"
  ],
  [
    "use-central-signup-policy",
    "function currentSignupOffer(packageCode, paidAt = /* @__PURE__ */ new Date()) {\n  const promotion = currentPrivateMembershipPromotion({",
    "function currentSignupOffer(packageCode, paidAt = /* @__PURE__ */ new Date()) {\n  const promotion = currentSignupMembershipPromotion({"
  ],
  [
    "reject-invalid-view-before-login-fallback",
    "  if (url.hostname !== \"mmd-isolated-qa-staging.malemodel-bkk.workers.dev\" || env.QA_ENABLED !== \"true\") return json({ ok: false }, 404);\n",
    "  if (url.hostname !== \"mmd-isolated-qa-staging.malemodel-bkk.workers.dev\" || env.QA_ENABLED !== \"true\") return json({ ok: false }, 404);\n  if (url.pathname.startsWith(privateCheckout) && url.searchParams.has(\"view\")) {\n    if (!isReadOnlyReceiptView(url)) return json({ error: \"qa_receipt_not_found\" }, 404);\n    if (request.method !== \"GET\") return json({ error: \"method_not_allowed\" }, 405);\n  }\n"
  ]
];
  for (const [label, before, after] of patches) {
    const first = source.indexOf(before);
    if (first < 0 || source.indexOf(before, first + before.length) >= 0 || source.includes(after)) {
      throw new Error("Unexpected deployed anchor: " + label);
    }
    source = source.slice(0, first) + after + source.slice(first + before.length);
  }
  return source;
}

export function rewriteBooking(source) {
  if (typeof source !== "string") throw new TypeError("Expected module source");
  const patches = [
  [
    "preserve-read-view-through-line-login",
    "  if (!u.hash && /^\\/qa\\/kenji-cta\\/private-new\\/checkout\\/(standard|premium)$/.test(u.pathname)\n      && /^\\?ref=QA-[a-f0-9-]{36}$/.test(u.search)) return u.pathname + u.search;",
    "  if (!u.hash && /^\\/qa\\/kenji-cta\\/private-new\\/checkout\\/(standard|premium)$/.test(u.pathname)\n      && /^\\?ref=QA-[a-f0-9-]{36}&view=receipt$/.test(u.search)) return u.pathname + u.search;\n  if (!u.hash && /^\\/qa\\/kenji-cta\\/private-new\\/checkout\\/(standard|premium)$/.test(u.pathname)\n      && /^\\?ref=QA-[a-f0-9-]{36}$/.test(u.search)) return u.pathname + u.search;"
  ]
];
  for (const [label, before, after] of patches) {
    const first = source.indexOf(before);
    if (first < 0 || source.indexOf(before, first + before.length) >= 0 || source.includes(after)) {
      throw new Error("Unexpected deployed anchor: " + label);
    }
    source = source.slice(0, first) + after + source.slice(first + before.length);
  }
  return source;
}

export const sha256 = source => createHash("sha256").update(source).digest("hex");

// Preserve the existing export and replace exactly these three pinned modules.
// The shared policy is a read-only dependency; it is never rebuilt or replaced here.
export function composeReceiptViewModules(modules, signupSource) {
  if (!Array.isArray(modules) || !modules.length) throw new TypeError("Expected module inventory");
  const byName = new Map(modules.map(module => [module.name, module]));
  if (byName.size !== modules.length) throw new Error("Duplicate module names");
  for (const [name, pin] of Object.entries(RECEIPT_VIEW_PINS.modules)) {
    const module = byName.get(name);
    if (!module || module.type !== "application/javascript+module" || typeof module.body !== "string" ||
        sha256(module.body) !== pin.before) throw new Error("Unexpected baseline: " + name);
  }
  const policy = byName.get(RECEIPT_VIEW_PINS.preservedPolicy.name);
  if (!policy || typeof policy.body !== "string" || sha256(policy.body) !== RECEIPT_VIEW_PINS.preservedPolicy.sha256) {
    throw new Error("Unexpected shared signup policy");
  }
  if (typeof signupSource !== "string" || sha256(signupSource) !== RECEIPT_VIEW_PINS.modules["kenji-membership-signup.mjs"].after) {
    throw new Error("Unexpected signup handoff source");
  }
  const replacements = new Map([
    ["kenji-cta-qa.mjs", rewriteOwner(byName.get("kenji-cta-qa.mjs").body)],
    ["booking-flow.mjs", rewriteBooking(byName.get("booking-flow.mjs").body)],
    ["kenji-membership-signup.mjs", signupSource],
  ]);
  for (const [name, body] of replacements) {
    if (sha256(body) !== RECEIPT_VIEW_PINS.modules[name].after) throw new Error("Unexpected candidate: " + name);
  }
  return {
    modules: modules.map(module => replacements.has(module.name) ? { ...module, body: replacements.get(module.name) } : { ...module }),
    changed: [...replacements.keys()],
    baseVersion: RECEIPT_VIEW_PINS.baseVersion,
  };
}
