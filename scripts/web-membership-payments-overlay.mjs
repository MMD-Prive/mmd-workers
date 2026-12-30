// Offline overlay: adds web membership bills to the live payments-worker module. No network, no upload.
// Usage: node scripts/web-membership-payments-overlay.mjs <live-module> <candidate>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");
const NAMES = "webMembershipOrder,isWebMembershipNote,webMembershipClaimedName,WEB_MEMBERSHIP_CLOSES_AT,prepareWebMembershipIntent";

export function applyOverlay(code) {
  assert.ok(!code.includes("webmem_"), "already applied");
  const once = (from, to) => { assert.equal(code.split(from).length, 2, "drift: " + from.slice(0, 60)); code = code.replace(from, () => to); };
  const body = (source("../shared/web-membership-order.mjs") + source("../payments-worker/web-membership-intent.js"))
    .replace(/^import .*\n/gm, "").replace(/^export (?=(?:async )?function|const)/gm, "");
  assert.ok(!/^\s*(import|export)\b/m.test(body), "module syntax left");
  once("function receiptPurpose(stage2, session, notes = \"\") {", `// shared/web-membership-order.mjs + payments-worker/web-membership-intent.js
var webMembership = (() => {
${body}return { ${NAMES} };
})();
function receiptPurpose(stage2, session, notes = "") {`);
  once("    const tag = /^source=line_liff;intent=(signup|renew|renewal);requested_stage=membership(?:;|$)/.exec(String(notes));",
    "    const web = webMembership.webMembershipOrder(session);\n    if (web) tags.add(web.audience);\n    const tag = /^source=line_liff;intent=(signup|renew|renewal);requested_stage=membership(?:;|$)/.exec(String(notes));");
  const name = "    line_display_name: clean3(firstValue(fields2, [\"line_display_name\", \"LINE Display Name\"]), 180),\n    member_email";
  once(name, name.replace("180),", "180) || webMembership.webMembershipClaimedName(persistedSession, persistedNotes),"));
  once("  if (!publicOrder && !isLiffSignupSessionId(sid)) return null;\n",
    "  const web = webMembership.webMembershipOrder(sid);\n  if (!web && !publicOrder && !isLiffSignupSessionId(sid)) return null;\n");
  once("  let expected;\n  if (publicOrder) {\n", `  let expected;
  if (web) {
    if (web.package_code !== packageCode || !webMembership.isWebMembershipNote(web, notes)) return null;
    expected = acceptedPrices(await paymentPrices(env), web.audience, packageCode);
  } else if (publicOrder) {
`);
  const accept = "\"pending_review\" && !proof && !payment.proof_received && !payment.verified;\n  return {\n    ok: true,\n    authority: \"payments-worker\",\n    schema: \"confirmation_details_v1\",\n    role: \"customer\",\n    session_id: sid,";
  once(accept, accept.replace("payment.verified;\n", "payment.verified && (!web || Date.now() < Date.parse(webMembership.WEB_MEMBERSHIP_CLOSES_AT));\n"));
  const intent = "      const intent = await request3.clone().json().catch(() => null);\n      if (String(intent?.session_id || \"\").trim().startsWith(\"publicmem_red_card_\")";
  once(intent, intent.replace("null);\n", `null);
      if (String(intent?.session_id || "").trim().startsWith("webmem_")) {
        const web = await webMembership.prepareWebMembershipIntent(request3, env, intent);
        return web.response || handleUnifiedPaymentIntent(web.request, env, (nextRequest) => index_phase1_default.fetch(nextRequest, env, ctx));
      }
`));
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  const live = readFileSync(input, "utf8"), candidate = applyOverlay(live);
  writeFileSync(output, candidate, { flag: "wx" });
  const sha = s => createHash("sha256").update(s).digest("hex");
  console.log(JSON.stringify({ live: sha(live), candidate: sha(candidate), added: candidate.length - live.length }));
}
