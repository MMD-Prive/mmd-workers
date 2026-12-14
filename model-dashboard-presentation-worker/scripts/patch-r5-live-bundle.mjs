// Offline byte patch only. Never rebuild the production dashboard from the
// repository entrypoint: that would discard the newer deployed Fold overlay.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { attachModelAccountRecovery, modelAccountResetResponse } from "../src/model-account-recovery.js";
import { attachModelProfileReadiness } from "../src/model-profile-readiness.js";
import { isModelR5AccountPage } from "../src/index.js";

export const BASELINE_SHA256 = "9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b";
export const OUTPUT_SHA256 = "1e3ecb06b4dffe6d93c006b871d8d9673ebaf66bf96418ca0da09f216689cf82";
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const genericGuard = String.raw`function isModelR5FoldEntry(request, env = {}) {
  if (env.MODEL_R5_FOLD_ENABLED !== "true") return false;
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) return false;
  const url = new URL(request.url);
  if (normalizePath(url.pathname).replace(/\/$/, "") !== UI_PREFIX2) return false;
  if (!["", "verify"].includes(boundedParam(url, "flow"))) return false;
  if (!["", "model_login", "model_verify", "model_dashboard_reverify"].includes(boundedParam(url, "source"))) return false;
  if (["activation", "intent", "handoff", "brief_id", "briefs", "return_to", "next", "job_id", "session_id", "launch"]
    .some((name) => Boolean(boundedParam(url, name)))) return false;
  const states = [...url.searchParams.getAll("liff.state"), ...url.searchParams.getAll("liff_state")];
  if (states.length > 1 || states.some((state) => !["", "/"].includes(state.split(/[?#]/, 1)[0]))) return false;
  return boundedParam(url, "account") === "change"
    || (!selectedJobReturnTo(request) && !selectedJobSessionId(request));
}

`;

// These exports are deliberately self-contained. Serializing only the reviewed
// routing/recovery helpers leaves the deployed renderer and outer overlay intact.
const accountRecoveryDeclarations = [attachModelAccountRecovery, modelAccountResetResponse, isModelR5AccountPage, attachModelProfileReadiness]
  .map((fn) => fn.toString()).join("\n\n") + "\n\n";

const originalBootstrap = String.raw`function liffPrimaryBootstrapHtml(request) {
  const environment = resolveLiffEnvironmentFromRequest(request);
  const jobBoard = resolveJobBoardContextFromRequest(request);
  return modelLiffDigitalBootstrapHtml({
    liffId: MODEL_LIFF_IDS[environment],
    fallback: safeMiniAppUrlForBootstrap(request),
    sdk: LIFF_SDK_URL,
    returnTo: jobBoard ? "" : selectedJobReturnTo(request) || modelConsoleReturnTo(request),
    selectedSessionId: jobBoard ? "" : selectedJobSessionId(request),
    jobBoard,
    environment,
    mode: "primary"
  });
}`;

const recoveryBootstrap = String.raw`function liffPrimaryBootstrapHtml(request, env = {}) {
  const environment = resolveLiffEnvironmentFromRequest(request);
  const foldAfterVerify = isModelR5FoldEntry(request, env);
  const accountChoice = foldAfterVerify && boundedParam(new URL(request.url), "account") === "change";
  const jobBoard = foldAfterVerify ? null : resolveJobBoardContextFromRequest(request);
  const html = modelLiffDigitalBootstrapHtml({
    liffId: MODEL_LIFF_IDS[environment],
    fallback: accountChoice
      ? miniAppPermanentLink(MODEL_LIFF_IDS[environment], new URLSearchParams({ flow: "verify", liff_env: environment }))
      : safeMiniAppUrlForBootstrap(request),
    sdk: LIFF_SDK_URL,
    returnTo: foldAfterVerify || jobBoard ? "" : selectedJobReturnTo(request) || modelConsoleReturnTo(request),
    selectedSessionId: foldAfterVerify || jobBoard ? "" : selectedJobSessionId(request),
    jobBoard,
    environment,
    mode: "primary",
    foldAfterVerify,
  });
  if (!foldAfterVerify) return html;
  const url = new URL(request.url);
  const verifyUrl = new URL(UI_PREFIX2, url.origin);
  verifyUrl.searchParams.set("flow", "verify");
  verifyUrl.searchParams.set("source", "model_verify");
  if (environment !== "published") verifyUrl.searchParams.set("liff_env", environment);
  return attachModelAccountRecovery(html, {
    enabled: true,
    verifyUrl: verifyUrl.href,
    resetUrl: new URL(UI_PREFIX2, url.origin).href,
    chooseAccount: accountChoice,
  });
}`;

// Each anchor is searched in the original verified bytes. Edits cannot overlap,
// and every byte outside these spans is copied directly from the live module.
const replacements = [
  {
    name: "renderer-default-off-option",
    before: '  environment = "published",\n  mode = "primary"\n} = {}) {',
    after: '  environment = "published",\n  mode = "primary",\n  foldAfterVerify = false\n} = {}) {',
    count: 1,
  },
  {
    name: "generic-fold-exchange-deadline",
    before: '      var exchange=await fetch("/v1/model/liff/exchange",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({idToken:idToken,environment:${safeEnvironment}})});',
    after: '      var exchange=await ${foldAfterVerify === true ? "boundedFetch" : "fetch"}("/v1/model/liff/exchange",{method:"POST",credentials:"include",cache:"no-store",headers:{accept:"application/json","content-type":"application/json"},body:JSON.stringify({idToken:idToken,environment:${safeEnvironment}})}${foldAfterVerify === true ? ",15000" : ""});',
    count: 1,
  },
  {
    name: "generic-fold-exchange-review-gate",
    before: '      if(!exchange.ok||!exchangeBody||exchangeBody.ok!==true)throw new Error("model_session_exchange_failed");',
    after: `      \${foldAfterVerify === true ? 'if(exchangeBody&&(exchangeBody.state==="identity_review_required"||exchangeBody.error==="identity_review_required"))throw new Error("identity_review_required");\\n      if(exchange.status===202||!exchange.ok||!exchangeBody||exchangeBody.ok!==true)' : 'if(!exchange.ok||!exchangeBody||exchangeBody.ok!==true)'}throw new Error("model_session_exchange_failed");`,
    count: 1,
  },
  {
    name: "verified-generic-destination",
    before: '      var dashboard=new URL("/sigil/model/dashboard",window.location.origin);',
    after: '      var dashboard=new URL(${JSON.stringify(foldAfterVerify === true ? "/sigil/model/console/fold" : "/sigil/model/dashboard")},window.location.origin);',
    count: 1,
  },
  {
    name: "generic-bootstrap-account-recovery",
    before: originalBootstrap,
    after: accountRecoveryDeclarations + genericGuard + recoveryBootstrap,
    count: 1,
  },
  {
    name: "response-env-parameter",
    before: "function liffPrimaryBootstrapResponse(request) {",
    after: "function liffPrimaryBootstrapResponse(request, env) {",
    count: 1,
  },
  {
    name: "response-renderer-env",
    before: 'return new Response(request.method.toUpperCase() === "HEAD" ? null : liffPrimaryBootstrapHtml(request), {',
    after: 'return new Response(request.method.toUpperCase() === "HEAD" ? null : liffPrimaryBootstrapHtml(request, env), {',
    count: 1,
  },
  {
    name: "existing-bootstrap-call-env",
    before: "return liffPrimaryBootstrapResponse(request);",
    after: "return liffPrimaryBootstrapResponse(request, env);",
    count: 3,
  },
  {
    name: "exact-root-browser-account-reset",
    before: '    const path = normalizePath(new URL(request.url).pathname);\n    if (isPartnerLinePrimaryRequest(request)) return partnerLinePrimaryResponse(request);',
    after: `    const path = normalizePath(new URL(request.url).pathname);
    if (env?.MODEL_R5_FOLD_ENABLED === "true" && request.method.toUpperCase() === "POST"
      && [UI_PREFIX2, \`\${UI_PREFIX2}/\`].includes(new URL(request.url).pathname)) {
      const url = new URL(request.url);
      return modelAccountResetResponse(request, { enabled: true, origin: url.origin, path: url.pathname });
    }
    if (isPartnerLinePrimaryRequest(request)) return partnerLinePrimaryResponse(request);`,
    count: 1,
  },
  {
    name: "generic-entry-before-webflow",
    before: "    if (isPresentationUiPath(path)) {\n      if (shouldServeWebflowDashboard(request)) return proxyWebflowDashboard(request);",
    after: `    if (isPresentationUiPath(path)) {
      if (isModelR5FoldEntry(request, env)) {
        if (boundedParam(new URL(request.url), "account") === "change"
          || hasLineRedirectContext(request) || isLineInAppBrowser(request) || hasLiffPrimaryBootstrapCookie(request)) {
          return liffPrimaryBootstrapResponse(request, env);
        }
        const handoff = miniAppHandoff(request);
        handoff.headers.set("location", safeMiniAppUrlForBootstrap(request));
        return handoff;
      }
      if (shouldServeWebflowDashboard(request)) return proxyWebflowDashboard(request);`,
    count: 1,
  },
  {
    name: "retained-account-pages-before-miniapp-handoff",
    before: "      if (shouldHandoffToMiniApp(request)) return miniAppHandoff(request);",
    after: "      if (isModelR5AccountPage(request, env)) return digitalDashboardResponse(request, true);\n      if (shouldHandoffToMiniApp(request)) return miniAppHandoff(request);",
    count: 1,
  },
  {
    name: "retained-profile-protection-default-off",
    before: "function digitalDashboardResponse(request) {",
    after: "function digitalDashboardResponse(request, protectProfile = false) {",
    count: 1,
  },
  {
    name: "retained-profile-read-before-edit",
    before: '    mediaJsPath: MODEL_MEDIA_UPLOAD_JS_PATH,\n    miniAppUrl: MODEL_LIFF_URL\n  });\n  return new Response(request.method.toUpperCase() === "HEAD" ? null : html, {',
    after: '    mediaJsPath: MODEL_MEDIA_UPLOAD_JS_PATH,\n    miniAppUrl: MODEL_LIFF_URL\n  });\n  return new Response(request.method.toUpperCase() === "HEAD" ? null : protectProfile ? attachModelProfileReadiness(html) : html, {',
    count: 1,
  },
];

export function buildR5LiveBundle(input) {
  assert.ok(Buffer.isBuffer(input) || input instanceof Uint8Array, "live module bytes required");
  const baseline = Buffer.from(input);
  assert.equal(sha256(baseline), BASELINE_SHA256, "live dashboard baseline SHA-256 mismatch; do not rebuild or patch an unknown version");

  const spans = [];
  const counts = [];
  for (const patch of replacements) {
    const before = Buffer.from(patch.before);
    const after = Buffer.from(patch.after);
    const offsets = [];
    for (let start = 0, at; (at = baseline.indexOf(before, start)) !== -1; start = at + before.length) offsets.push(at);
    assert.equal(offsets.length, patch.count, `replacement count mismatch: ${patch.name}`);
    counts.push({ name: patch.name, expected: patch.count, actual: offsets.length });
    for (const start of offsets) spans.push({ name: patch.name, start, before, after });
  }
  spans.sort((a, b) => a.start - b.start);

  const chunks = [], edits = [];
  let originalOffset = 0, outputOffset = 0;
  for (const span of spans) {
    assert.ok(span.start >= originalOffset, `overlapping replacements: ${span.name}`);
    const preserved = baseline.subarray(originalOffset, span.start);
    chunks.push(preserved, span.after);
    outputOffset += preserved.length;
    edits.push({
      name: span.name,
      baseline_offset: span.start,
      output_offset: outputOffset,
      removed_bytes: span.before.length,
      added_bytes: span.after.length,
    });
    outputOffset += span.after.length;
    originalOffset = span.start + span.before.length;
  }
  chunks.push(baseline.subarray(originalOffset));
  const bytes = Buffer.concat(chunks);
  assert.equal(sha256(bytes), OUTPUT_SHA256, "patched dashboard output SHA-256 mismatch");
  return {
    bytes,
    manifest: {
      worker: "model-dashboard-presentation-worker",
      baseline_sha256: BASELINE_SHA256,
      output_sha256: sha256(bytes),
      baseline_bytes: baseline.length,
      output_bytes: bytes.length,
      replacement_counts: counts,
      edits,
      build_method: "exact-byte-replacements-on-pinned-live-module",
      source_rebuild: false,
      feature_flag: "MODEL_R5_FOLD_ENABLED",
      feature_flag_default: false,
    },
  };
}

async function writeNewOrIdentical(path, bytes) {
  try {
    await writeFile(path, bytes, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    assert.ok((await readFile(path)).equals(bytes), "existing output differs; choose a new output path");
  }
}

export async function writeR5LiveBundle(inputPath, outputPath) {
  const input = resolve(inputPath);
  const output = resolve(outputPath);
  assert.notEqual(input, output, "never overwrite the production baseline");
  const result = buildR5LiveBundle(await readFile(input));
  await mkdir(dirname(output), { recursive: true });
  await writeNewOrIdentical(output, result.bytes);
  await writeNewOrIdentical(output + ".manifest.json", Buffer.from(JSON.stringify(result.manifest, null, 2) + "\n"));
  return { output, ...result.manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [input, output = fileURLToPath(new URL("../dist/r5-live/entry.mjs", import.meta.url)), ...extra] = process.argv.slice(2);
    assert.ok(input && extra.length === 0, "usage: node patch-r5-live-bundle.mjs <downloaded-entry.js> [output.mjs]");
    process.stdout.write(JSON.stringify(await writeR5LiveBundle(input, output), null, 2) + "\n");
  } catch (error) {
    process.stderr.write(String(error.message) + "\n");
    process.exitCode = 1;
  }
}
