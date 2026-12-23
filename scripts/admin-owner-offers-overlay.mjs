// Pricing & Promotion page and the payments workspace (#3860, #3861) as an overlay on the deployed
// admin-worker bundle. Adds two self-contained pages and five small edits; everything else stays.
// Pure: importing it never contacts production.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const inline = path => read(path).replace(/^import .*\n/gm, '').replace(/^export /gm, '');
const ADDED = owner => `// owner offers: begin (scripts/admin-owner-offers-overlay.mjs)
var ownerOffers = (() => {
${inline('shared/membership-promotions.mjs')}${inline('shared/membership-promotion-policy.mjs')}
const promotionsPage = ((isOwnerActor) => {
${inline('admin-worker/src/membership-promotions-admin.js')}
return { PROMOTIONS_PATH, handleMembershipPromotionsAdmin };
})(${owner});
const paymentsPage = (() => {
${inline('admin-worker/src/payments-workspace-page.generated.js')}${inline('admin-worker/src/payments-workspace-page.js')}
return { wantsPaymentsWorkspace, handlePaymentsWorkspacePage };
})();
return { ...promotionsPage, ...paymentsPage, acceptedPrices, readPromotions };
})();
// owner offers: end
`;

// The bundler may append a number to a repeated name and prints Thai text as \u escapes.
const EDITS = [
  ['page route', /(function isByYourRequestAdminPage\d*\(path, method = "GET"\) \{\n  return )path === (PAGE\d*) &&/g, '$1(path === $2 || path === ownerOffers.PROMOTIONS_PATH) &&'],
  ['data route', /(function isByYourRequestAdminApi\d*\(path, method = "GET"\) \{\n  const m = String\(method\)\.toUpperCase\(\);\n  return )/g, '$1path === ownerOffers.PROMOTIONS_PATH && m === "POST" || '],
  ['promotions page', /async function handleByYourRequestAdmin\d*\(request, env, actor\) \{\n/g,
    '$&  if (new URL(request.url).pathname.replace(/\\/+$/, "") === ownerOffers.PROMOTIONS_PATH) return ownerOffers.handleMembershipPromotionsAdmin(request, env, actor);\n'],
  ['payments page', /function handleMoneyControlWorkerHome\d*\(request\) \{\n/g, '$&  if (ownerOffers.wantsPaymentsWorkspace(request.url)) return ownerOffers.handlePaymentsWorkspacePage(request);\n'],
  ['renewal price', /( +)if \(!expectedAmounts\.has\(renewalAmount\) \|\| renewalAmount !== proofAmount\)/g,
    '$1const owned = env.LINE_SLIP_EVIDENCE?.get ? ownerOffers.acceptedPrices((await ownerOffers.readPromotions(env.LINE_SLIP_EVIDENCE)).doc.prices, "renewal", packageCode) : new Set();\n'
    + '$1if (!expectedAmounts.has(renewalAmount) && !owned.has(renewalAmount) || renewalAmount !== proofAmount)'],
  ['menu link', /\n( +)\["[^"\n]*", "\/internal\/admin\/work"\],\n/g, '$&$1["ราคาและโปรโมชัน", "/internal/admin/work/promotions"],\n'],
  ['menu group', /else if \(\/payment\|refund\|shop\/\.test\(path\)\)/g, 'else if (/payment|refund|shop|promotions/.test(path))'],
];

// The edits alone, so the release can compare them with the reviewed result.
export function editOwnerOffers(code) {
  assert.ok(!code.includes('ownerOffers.'), 'owner offers are already present');
  let out = code;
  for (const [label, pattern, replacement] of EDITS) {
    assert.equal([...out.matchAll(pattern)].length, 1, 'expected one place for: ' + label);
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function overlayOwnerOffers(code) {
  const out = editOwnerOffers(code);
  const owner = [...out.matchAll(/^function (isOwnerActor\d*)\(actor\) \{\n  const role = /gm)];
  assert.equal(owner.length, 1, 'expected one owner check');
  const end = out.lastIndexOf('\nexport {\n');
  assert.ok(end > 0, 'expected the export list');
  return out.slice(0, end + 1) + ADDED(owner[0][1]) + out.slice(end + 1);
}
