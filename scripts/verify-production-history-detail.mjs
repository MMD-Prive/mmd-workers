import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { composeProductionHistoryOwner, historyRuntimeHelpers, sha256 } from "./production-history-detail-composer.mjs";

const [baselinePath, authPath, outputDir] = process.argv.slice(2);
if (!baselinePath || !authPath || !outputDir) throw new Error("Usage: node verify-production-history-detail.mjs <v622 owner> <auth candidate owner> <local output dir>");
const baseline = await readFile(baselinePath, "utf8");
const auth = await readFile(authPath, "utf8");
const compositions = [composeProductionHistoryOwner(baseline), composeProductionHistoryOwner(auth)];
function functionSource(source, name) {
  let start = source.indexOf("function " + name + "(");
  if (start < 0) throw new Error("Missing function " + name);
  if (source.slice(start - 6, start) === "async ") start -= 6;
  const end = source.indexOf("\n}\n__name(" + name + ",", start) + 2;
  if (end < start) throw new Error("Missing function end " + name);
  return source.slice(start, end);
}
function objectSource(source, name) {
  const start = source.indexOf("var " + name + " = {");
  const end = source.indexOf("\n};", start) + 3;
  if (start < 0 || end < start) throw new Error("Missing object " + name);
  return source.slice(start, end);
}
const memberId = "MMD_TEST_MEMBER_001", lineUserId = "U" + "1".repeat(32);
const ref = "pay_membership_fixture_1";
const entitlement = { id: "recEntitlement001", fields: {
  member_id: memberId, payment_ref: ref, source_ref: "payment:" + ref, entitlement_id: "pay_fixture_standard",
  package_code: "standard", capability: "private_standard", membership_term: "1_year_plus_180_days",
  start_at: "2026-12-01T00:00:00.000Z", expire_at: "2028-05-29T00:00:00.000Z",
} };
function runtime(source, options = {}) {
  const calls = [], sessionRefreshes = [];
  let primary = [];
  const tableRows = {
    Clients: [{ id: "recClient001", fields: { line_user_id: lineUserId, "Contact Email": "fixture@example.test", "Client Name": "Fixture" } }],
    Payments: [{ id: "recPayment001", fields: { "Payment Reference": ref, "Payment Date": "2026-12-01", "Payment Status": "paid", "Verification Status": "verified", Amount: 1199 } }],
    Sessions: [], "MMD — Console Inbox": [], "MMD — Member Entitlements": [entitlement],
  };
  const env = {
    AIRTABLE_API_KEY: "fixture-only", AIRTABLE_BASE_ID: "fixture-only",
    AIRTABLE_HTTP: { async fetch(request) {
      const url = new URL(request.url), table = decodeURIComponent(url.pathname.split("/").at(-1));
      calls.push({ method: request.method, table, formula: url.searchParams.get("filterByFormula") });
      assert.equal(request.method, "GET");
      if (table === "MMD — Member Entitlements") assert.equal(url.searchParams.get("filterByFormula"), "{member_id}='" + memberId + "'");
      assert.ok(Object.hasOwn(tableRows, table), "unexpected table " + table);
      return Response.json({ records: tableRows[table] });
    } },
    LIFF_IDENTITY_KV: { async put(...args) { sessionRefreshes.push(args); } },
  };
  const index = objectSource(source, "index_default");
  const context = {
    WorkerEntrypoint: class {}, DurableObject: class {},
    Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder,
    AbortController, AbortSignal, setTimeout, clearTimeout, crypto: webcrypto, Date, Intl, console,
    fetch: () => { throw Error("Unexpected network"); },
    __name: value => value, __name2: value => value,
    HISTORY_PREVIEW_PATH: "/fixture-unused",
    ELIGIBLE_PATHS: new Set(["/api/member/app/history", "/api/member/app/history/"]),
    RESOLVER_SOURCE: "my_mmd_entitlement_resolver_v1", PROFILE_SOURCE: "member_profile_resolver",
    isMyMmdCanonicalEntitlementPath: url => /^\/api\/member\/app\/history\/?$/.test(url.pathname),
    readSessionRef: async () => ({ lineUserId, key: "fixture-session", session: { member_id: options.sessionMemberId || memberId } }),
    readCanonicalMemberProfile: async () => ({ memberId, profile: {
      member_id: options.profileMemberId || memberId, membership_status: "active", customer_360: { member: { member_id: memberId } },
    }, entitlementSnapshot: null }),
    readMemberHistoryRecoveryStatus: async () => null,
    projectProtectedEntitlement: () => null,
    safeDisplayName: value => String(value || ""),
    serializeCustomer360Profile: profile => profile,
    canonicalPresentationContext: () => ({}),
    readLineOfcNoteScan: async () => null,
    remainingSessionTtl: () => 60,
    projectVerifiedMemberBrand: () => "sigil",
    isPlainObject2: value => !!value && typeof value === "object" && !Array.isArray(value),
    prepareMyMmdLifetimePointsContext: async () => null,
    applyMyMmdLifetimePointsResponse: async (request, response) => response,
    ensureMemberHistoryRecoveryOnAccess: async () => {},
    handleMemberAppApi2: async () => Response.json(primary),
    isMemberAppApiPath: url => /^\/api\/member\/app\/history\/?$/.test(url.pathname),
    withReferenceWorker: async (request, env, ctx, callback) => callback(env),
    applyConsolePresentation: async (request, response) => response,
    applyLiffPublicBrandLogo: (request, response) => response,
  };
  for (const match of index.matchAll(/\b(is[A-Z]\w+)\(/g)) if (!(match[1] in context)) context[match[1]] = () => false;
  vm.createContext(context);
  const historyStart = source.indexOf('var AIRTABLE_API6 = "https://api.airtable.com/v0";');
  const historyEnd = source.indexOf('var STAGING_TABLE = "tbl1u0foFBvgFpT9G";', historyStart);
  assert.ok(historyStart >= 0 && historyEnd > historyStart);
  const boundaries = { ...context };
  const definitions = source.replace(/^import \{ (?:WorkerEntrypoint|DurableObject) \} from "cloudflare:workers";\n/gm, "")
    .replace(/\nexport \{[\s\S]*?\n\};\n\/\/# sourceMappingURL=model-console-live-entrypoint\.js\.map/, "\n");
  vm.runInContext(definitions, context);
  // Only identity/data boundaries and unrelated presentation are mocked.
  // Default export -> runtime -> worker -> index_default dispatch stays real.
  Object.assign(context, boundaries);
  return {
    calls, sessionRefreshes,
    async response() {
      // Same un-enriched primary rows as adaptHistory's existing client-history fallback.
      primary = (await context.readClientBackedHistoryResult(env, lineUserId, new Date("2026-12-14T00:00:00.000Z"))).items;
      if (options.primaryDetail) primary = primary.map(item => ({ ...item, detail: options.primaryDetail }));
      if (options.missingRef) primary = primary.map(({ paymentReference, ...item }) => ({ ...item, id: "payment-dashboard-1" }));
      const response = await context.model_console_live_entrypoint_default.fetch(new Request("https://mmdbkk.com/api/member/app/history"), env, { waitUntil() {} });
      return { response, body: await response.json(), primary };
    },
  };
}
const beforeRows = JSON.stringify(entitlement);
const original = runtime(baseline), before = await original.response();
assert.equal(before.response.status, 200);
assert.equal(before.body[0].detail, null);
const reports = [];
for (const [index, composed] of compositions.entries()) {
  for (const name of ["readClientBackedHistoryResult2", "prepareMyMmdCanonicalEntitlementContext2"]) {
    assert.equal(functionSource(composed.output, name), functionSource(index ? auth : baseline, name), "unused duplicate changed");
  }
  const input = index ? auth : baseline;
  assert.equal(functionSource(composed.output, "renderShell"), functionSource(input, "renderShell"), "signup shell changed");
  for (const name of ["verifyLineIdToken3", "handleStart3"]) {
    const start = input.indexOf("  async function " + name + "(");
    const end = input.indexOf("  __name(" + name + ",", start);
    assert.ok(start >= 0 && end > start && composed.output.includes(input.slice(start, end)), "reviewed auth region changed");
  }
  const checked = runtime(composed.output), result = await checked.response();
  assert.equal(result.response.status, 200);
  assert.match(result.body[0].detail, /Standard · ระยะที่บันทึก 1 ปี \+ 180 วัน/);
  assert.equal(result.body[0].paymentReference, ref);
  assert.equal(result.body[0].amountThb, 1199);
  assert.deepEqual({ ...result.body[0], detail: null }, before.body[0]);
  assert.equal(checked.calls.filter(call => call.table === "MMD — Member Entitlements").length, 1);
  assert.equal(checked.sessionRefreshes.length, original.sessionRefreshes.length, "added session write");
  const existingDetail = await runtime(composed.output, { primaryDetail: "Existing reviewed detail" }).response();
  assert.equal(existingDetail.body[0].detail, "Existing reviewed detail");
  const missingRef = await runtime(composed.output, { missingRef: true }).response();
  assert.equal(missingRef.body.length, 1);
  assert.equal(missingRef.body[0].detail, null);
  assert.equal(missingRef.body[0].paymentReference, undefined);
  for (const options of [{ sessionMemberId: "MMD_OTHER_MEMBER" }, { profileMemberId: "MMD_OTHER_MEMBER" }]) {
    const mismatch = runtime(composed.output, options), denied = await mismatch.response();
    assert.equal(denied.response.status, 503);
    assert.equal(mismatch.calls.filter(call => call.table === "MMD — Member Entitlements").length, 0);
    assert.equal(mismatch.sessionRefreshes.length, 0);
  }
  reports.push({ input: composed.before, output: composed.after, helpersSha256: composed.helpersSha256,
    status: "pass", fullDefaultExportDispatch: true, exactActiveHistoryResponse: true, existingNullDetailPrimaryEnriched: true,
    allAirtableRequestsGet: true, newEntitlementReads: 1, additionalSessionRefreshes: 0,
    ownerMismatchFailsBeforeReadAndRefresh: true, inactiveDuplicateUnchanged: true,
    authRecoveryRegionsUnchanged: true, existingDetailsAndMissingRefCollisionPreserved: true });
}
assert.equal(JSON.stringify(entitlement), beforeRows);
await mkdir(outputDir, { recursive: true });
await writeFile(outputDir + "/v622-history-only.js", compositions[0].output);
await writeFile(outputDir + "/combined-line-recovery-and-history.js", compositions[1].output);
await writeFile(outputDir + "/manifest.json", JSON.stringify({ status: "pass", reports }, null, 2) + "\n");
console.log(JSON.stringify({ status: "pass", reports }, null, 2));
