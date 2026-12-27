import { createHash } from "node:crypto";
import { enrichStoredMembershipPaymentHistory, overlayStoredMembershipPaymentDetails } from "../member-pages-worker/src/member-history-receipt-detail.js";

export const HISTORY_OWNER_INPUTS = Object.freeze({
  v622: "dff5f64c9d9df5c33cc47db42c891e0b4248cabafbe85cc77ac90480dc3484ab",
  lineRecoveryCandidate: "cf3bb87dfbf2ce0958e08e190cfb93e9caec3e499b1773bcc7b2fb53ecf814a0",
});
export const HISTORY_OWNER_OUTPUTS = Object.freeze({
  v622: "f09510d768c980d5598e0e848070b510ee9f5e6beb20f57e98c0fb8efdd2976e",
  lineRecoveryCandidate: "8fa5a6464001319ca3270d676466f8c53bb0263da339a65f3360ba3e302dd438",
});
export const sha256 = value => createHash("sha256").update(value).digest("hex");
export function historyRuntimeHelpers() {
  return enrichStoredMembershipPaymentHistory.toString() + "\n" + overlayStoredMembershipPaymentDetails.toString();
}

// Self-contained rewrite, also usable inside a read-only Cloudflare dry run.
// The wrapper pins its input. This targets the FIRST active inline pair.
export function rewriteProductionHistoryOwner(source, helpersSource) {
  function once(text, before, after) {
    if (text.split(before).length !== 2) throw new Error("history_anchor_mismatch: " + before.slice(0, 90));
    return text.replace(before, () => after);
  }
  function rewriteFunction(text, name, rewrite) {
    const marker = "async function " + name + "(";
    const start = text.indexOf(marker);
    const end = text.indexOf("\n}\n__name(" + name + ",", start) + 2;
    if (start < 0 || end < start) throw new Error("history_function_missing: " + name);
    return text.slice(0, start) + rewrite(text.slice(start, end)) + text.slice(end);
  }
  if (typeof source !== "string" || typeof helpersSource !== "string"
      || !helpersSource.startsWith("async function enrichStoredMembershipPaymentHistory(")
      || !helpersSource.includes("function overlayStoredMembershipPaymentDetails(")
      || source.includes("function enrichStoredMembershipPaymentHistory(")) throw new Error("history_helper_contract_mismatch");
  for (const anchor of [
    "const response32 = await worker.fetch(request, env, ctx);",
    "(session) => index_default.fetch(request, session ? { ...env, [RENEWAL_VERIFIED_SESSION]: session } : env, ctx)",
    "const canonicalContext = await prepareMyMmdCanonicalEntitlementContext(request, env);",
    "return finish(await handleMemberAppApi2(request, env));",
    "['/member/api/liff/profile','/api/member/app/profile','/api/member/app/dashboard','/api/member/app/membership'].includes(path)",
  ]) {
    if (!source.includes(anchor)) throw new Error("history_dispatch_drift");
  }
  let next = rewriteFunction(source, "readClientBackedHistoryResult", fn => {
    fn = once(fn, "{ requireLinkedClient = false } = {})", "{ requireLinkedClient = false, memberId = null } = {})");
    const line = "    const items = lineOfcRows.length ? mergeHistoryItems(lineOfcItems, buildHistoryItems({ sessions: [], payments, now })) : buildHistoryItems({ sessions, payments, now });";
    return once(fn, line, line.replace("const items =", "const historyItems =") +
      "\n    const items = await enrichStoredMembershipPaymentHistory(historyItems, memberId, params => airtableList2(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || \"MMD — Member Entitlements\", params));");
  });
  next = rewriteFunction(next, "prepareMyMmdCanonicalEntitlementContext", fn => {
    fn = once(fn, "  if (!resolved2) return { unavailable: true };", String.raw`  if (!resolved2) return { unavailable: true };
  const historyDetailRequest = /^\/api\/member\/app\/history\/?$/.test(url2.pathname);
  if (historyDetailRequest && (
    sessionRef.session.member_id && sessionRef.session.member_id !== resolved2.memberId
    || resolved2.memberId && [resolved2.profile?.member_id, resolved2.profile?.customer_360?.member?.member_id]
      .some(id => id != null && id !== resolved2.memberId)
  )) return { unavailable: true };`);
    return once(fn, "    needsClientHistory ? readClientBackedHistoryResult(env, sessionRef.lineUserId) : null,",
      "    needsClientHistory ? readClientBackedHistoryResult(env, sessionRef.lineUserId, new Date(), { memberId: historyDetailRequest ? resolved2.memberId : null }) : null,");
  });
  next = once(next, "  const items = mergeHistoryItems2(sourceItems, history.items);",
    "  const items = overlayStoredMembershipPaymentDetails(mergeHistoryItems2(sourceItems, history.items), history.items);");
  return once(next, "var AIRTABLE_API6 = \"https://api.airtable.com/v0\";", helpersSource + "\nvar AIRTABLE_API6 = \"https://api.airtable.com/v0\";");
}
export function composeProductionHistoryOwner(source) {
  const before = sha256(source);
  if (!Object.values(HISTORY_OWNER_INPUTS).includes(before)) throw new Error("history_owner_sha_mismatch");
  const helpers = historyRuntimeHelpers();
  const output = rewriteProductionHistoryOwner(source, helpers);
  const key = Object.keys(HISTORY_OWNER_INPUTS).find(key => HISTORY_OWNER_INPUTS[key] === before);
  if (sha256(output) !== HISTORY_OWNER_OUTPUTS[key]) throw new Error("history_owner_output_sha_mismatch");
  return { output, before, after: sha256(output), helpersSha256: sha256(helpers) };
}
