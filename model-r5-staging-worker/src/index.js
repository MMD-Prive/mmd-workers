import { modelLiffDigitalBootstrapHtml } from "../../model-dashboard-presentation-worker/src/model-liff-digital-shell.js";
import { isR5FoldPath, renderR5Shell, serveR5Asset } from "../../model-console-page-worker/src/r5-routes.js";
import { attachModelAccountRecovery, modelAccountResetResponse } from "../../model-dashboard-presentation-worker/src/model-account-recovery.js";
import { isRetainedAccountPath, renderRetainedAccountPage } from "./retained-account-pages.js";
import { isR5ConsolePath, r5ConsoleResponse } from "../../model-console-page-worker/src/r5-console-routes.js";
import { cleanModelJobBoardJobId } from "../../shared/model-job-board-links.mjs";
import { MODEL_R5_JOB_BOARD_PATH, r5JobBoardPhotosUrl } from "../../shared/model-r5-job-board-navigation.mjs";
import { isStagingJobBoardPath, stagingJobBoardOptions, stagingJobBoardHtml } from "./job-board.js";

export const STAGING_ORIGIN = "https://mmdbkk.com";
export const STAGING_ROOT = "/sigil/model/dashboard/r5-qa";
export const STAGING_VERIFY_URL = `${STAGING_ORIGIN}${STAGING_ROOT}`;
export const STAGING_LOGIN_REDIRECT_URI = `${STAGING_VERIFY_URL}?flow=verify`;
export const STAGING_FOLD_ROOT = `${STAGING_ROOT}/fold`;
export const STAGING_ASSET_PREFIX = `${STAGING_ROOT}/assets/`;
export const PUBLISHED_MODEL_LIFF_ID = "2010864854-N34SgCqq";
export const STAGING_LINE_URL = `https://miniapp.line.me/${PUBLISHED_MODEL_LIFF_ID}/r5-qa?flow=verify`;

const WORKER_NAME = "model-r5-staging-worker";
const LIFF_SDK = "https://static.line-scdn.net/liff/edge/2/sdk.js";
// Preserve the selector contract already enforced by the Model API and Fold.
const sessionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
// Match only the existing host-only navigation hint. Identity and selected-job
// cookies retain their existing values, paths and authority.
const CLEAR_PRIMARY_BOOTSTRAP_HINT = "mmd_liff_boot=; Path=/; Max-Age=0; Secure; SameSite=Lax";
const FOLD_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
// Only the Verify document loads the unchanged LINE SDK and existing Verify
// artwork/fonts. The Fold document uses the narrower, same-origin policy above.
const VERIFY_CSP = "default-src 'none'; script-src 'self' https://static.line-scdn.net 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://s3.amazonaws.com https://cdn.prod.website-files.com; font-src 'self' https://cdn.prod.website-files.com; connect-src 'self' https://*.line.me https://*.line-scdn.net; frame-src https://access.line.me https://liff.line.me https://miniapp.line.me; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
// Retained public presentation only. Its unchanged client calls the existing
// authenticated Model APIs; no identity or job data is rendered by this Worker.
const ACCOUNT_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' https://cdn.prod.website-files.com https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
// Previous React bookmarks keep their existing account destinations. The R7
// Fold owns only Dashboard, Console and TarT; it does not replace those APIs.
const previousFoldPages = new Map([
  ...["jobs", "profile", "availability", "photos", "support", "more"]
    .map(view => [`${STAGING_FOLD_ROOT}/${view}`, `${STAGING_ROOT}/${view}`]),
  [`${STAGING_FOLD_ROOT}/my-card`, `${STAGING_FOLD_ROOT}#account`],
]);

function previousFoldDestination(url) {
  const destination = previousFoldPages.get(url.pathname.replace(/\/$/, ""));
  if (!destination) return null;
  const languages = url.searchParams.getAll("lang");
  if (languages.length > 1 || languages.length === 1 && !["th", "en", "zh"].includes(languages[0])) return null;
  const target = new URL(destination, STAGING_ORIGIN);
  if (languages.length) target.searchParams.set("lang", languages[0]);
  // Identity, job, environment and return URLs from an old bookmark cannot
  // change the retained page's authority or choose a different destination.
  return target.pathname + target.search + target.hash;
}

function verifyReturnOptions(url) {
  for (const key of ["return_to", "session_id", "job_id", "lang"]) {
    if (url.searchParams.getAll(key).length > 1) return null;
  }
  const returnTo = url.searchParams.get("return_to");
  const sessionId = url.searchParams.get("session_id");
  const jobId = url.searchParams.get("job_id");
  const lang = url.searchParams.get("lang");
  if (returnTo !== null && !["console", "job_board", "job_board_photos"].includes(returnTo) ||
      sessionId !== null && (returnTo !== "console" || !sessionIdPattern.test(sessionId)) ||
      jobId !== null && (!["job_board", "job_board_photos"].includes(returnTo) || !jobId || cleanModelJobBoardJobId(jobId) !== jobId) ||
      lang !== null && !["th", "en", "zh"].includes(lang)) return null;
  return { returnTo, sessionId, jobId, lang };
}

export function stagingVerifyHtml({ chooseAccount = false, returnTo = null, sessionId = null, jobId = null, lang = null } = {}) {
  const verify = new URL(STAGING_LOGIN_REDIRECT_URI);
  const destination = new URL(STAGING_FOLD_ROOT, STAGING_ORIGIN);
  if (returnTo !== null) verify.searchParams.set("return_to", returnTo);
  if (sessionId !== null) verify.searchParams.set("session_id", sessionId);
  if (jobId !== null) verify.searchParams.set("job_id", jobId);
  if (lang !== null) verify.searchParams.set("lang", lang);
  if (!verifyReturnOptions(verify)) throw new Error("model_r5_verify_return_invalid");
  const boardReturn = returnTo === "job_board" || returnTo === "job_board_photos";
  // An explicit account change discards the previous account's navigation
  // target. Returning to a job never grants access to that job.
  if (chooseAccount === true && !boardReturn) {
    verify.search = new URL(STAGING_LOGIN_REDIRECT_URI).search;
  } else {
    if (returnTo === "console") destination.pathname += "/job";
    if (returnTo === "job_board") {
      destination.pathname = MODEL_R5_JOB_BOARD_PATH;
      if (jobId !== null) destination.searchParams.set("job_id", jobId);
    }
    if (returnTo === "job_board_photos") {
      const photos = new URL(r5JobBoardPhotosUrl({ jobId: jobId || "", lang: lang || "th" }));
      destination.pathname = photos.pathname;
      destination.search = photos.search;
    }
    if (sessionId !== null) destination.searchParams.set("session_id", sessionId);
    if (lang !== null) destination.searchParams.set("lang", lang);
  }
  const scoped = (chooseAccount !== true || boardReturn) && (returnTo !== null || lang !== null);
  const html = modelLiffDigitalBootstrapHtml({
    liffId: PUBLISHED_MODEL_LIFF_ID,
    fallback: scoped ? verify.href : STAGING_VERIFY_URL,
    sdk: LIFF_SDK,
    environment: "published",
    mode: "primary",
    foldAfterVerify: true,
  });
  const recovered = attachModelAccountRecovery(adaptStagingVerifyHtml(html), {
    enabled: true,
    verifyUrl: STAGING_LOGIN_REDIRECT_URI,
    resetUrl: STAGING_VERIFY_URL,
    chooseAccount: chooseAccount === true,
  });
  if (!scoped) return recovered;
  const login = `window.liff.login({redirectUri:${JSON.stringify(STAGING_LOGIN_REDIRECT_URI)}});`;
  const target = `var dashboard=new URL(${JSON.stringify(STAGING_FOLD_ROOT)},window.location.origin);`;
  if (recovered.split(login).length !== 2 || recovered.split(target).length !== 2) {
    throw new Error("model_r5_verify_template_mismatch");
  }
  // Apply the bounded presentation return after the shared account-recovery
  // template is attached. Its sign-out/restart still returns to fresh Verify.
  let scopedHtml = recovered.replace(login, `window.liff.login({redirectUri:${JSON.stringify(verify.href)}});`)
    .replace(target, `var dashboard=new URL(${JSON.stringify(destination.pathname + destination.search)},window.location.origin);`);
  if (boardReturn) {
    const reset = JSON.stringify({ verifyUrl: STAGING_LOGIN_REDIRECT_URI, resetUrl: STAGING_VERIFY_URL, chooseAccount: chooseAccount === true });
    const contextualReset = JSON.stringify({ verifyUrl: verify.href, resetUrl: STAGING_VERIFY_URL, chooseAccount: chooseAccount === true });
    if (scopedHtml.split(reset).length !== 2) throw new Error("model_r5_job_board_recovery_template_mismatch");
    // A public opportunity remains the navigation target after an explicit
    // account switch. No Model or confirmed-Session selector crosses it.
    scopedHtml = scopedHtml.replace(reset, contextualReset);
  }
  if (returnTo === "job_board") {
    const exchange = 'body:JSON.stringify({idToken:idToken,environment:"published"})';
    if (scopedHtml.split(exchange).length !== 2) throw new Error("model_r5_job_board_verify_template_mismatch");
    // Keep the existing identity-review hold. Opening the other origin without
    // a verified fresh handoff could reuse a previous account's Board cookie.
    // Public direct applications retain their original entry outside r5.
    scopedHtml = scopedHtml.replace(exchange, 'body:JSON.stringify({idToken:idToken,environment:"published",intent:"job_board",job_id:' + JSON.stringify(jobId || "") + '})');
  }
  return scopedHtml;
}

export function adaptStagingVerifyHtml(html) {
  // The direct stage entry needs an explicit return URI for external LINE
  // login. Keep primary SDK initialization and never read a token or exchange
  // identity before the SDK reports a logged-in account. The production
  // generator, primary route and API authority are unchanged. MINIAPP concat
  // carries flow=verify inside liff.state through the configured primary root.
  const initialize = "      await initializeLine();";
  const stageLogin = `${initialize}
      /* model-r5-staging-external-login */
      if(typeof window.liff.isLoggedIn!=="function"||typeof window.liff.isInClient!=="function")throw new Error("line_sdk_unavailable");
      if(window.liff.isLoggedIn()!==true){
        if(window.liff.isInClient()!==false)throw new Error("line_connection_failed");
        if(typeof window.liff.login!=="function")throw new Error("line_sdk_unavailable");
        window.liff.login({redirectUri:${JSON.stringify(STAGING_LOGIN_REDIRECT_URI)}});return;
      }
      /* end-model-r5-staging-external-login */`;
  const destination = 'var dashboard=new URL("/sigil/model/console/fold",window.location.origin);';
  if (html.split(initialize).length !== 2 || html.split(destination).length !== 2) {
    throw new Error("model_r5_verify_template_mismatch");
  }
  return html.replace(initialize, stageLogin)
    .replace(destination, `var dashboard=new URL(${JSON.stringify(STAGING_FOLD_ROOT)},window.location.origin);`)
    .replace("<body>", '<body data-model-r5-staging="verify">');
}

function responseHeaders(type = "text/plain; charset=utf-8", csp = FOLD_CSP) {
  return new Headers({
    "Content-Type": type,
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": csp,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "X-MMD-Worker": WORKER_NAME,
    "X-MMD-R5-Environment": "staging",
  });
}

function reply(request, body, status = 200, type, csp) {
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: responseHeaders(type, csp),
  });
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (env.MODEL_R5_FOLD_ENABLED !== "true" || url.origin !== STAGING_ORIGIN) {
      return reply(request, "Not Found", 404);
    }
    const verify = url.pathname === STAGING_ROOT || url.pathname === `${STAGING_ROOT}/`;
    const fold = isR5FoldPath(url.pathname, STAGING_FOLD_ROOT);
    const previousFold = previousFoldDestination(url);
    const asset = url.pathname.startsWith(STAGING_ASSET_PREFIX);
    const account = isRetainedAccountPath(url.pathname);
    const jobBoard = isStagingJobBoardPath(url.pathname);
    if (!verify && !fold && !previousFold && !asset && !account && !jobBoard) return reply(request, "Not Found", 404);
    if (verify && request.method.toUpperCase() === "POST") {
      return modelAccountResetResponse(request, { enabled: true, origin: STAGING_ORIGIN, path: url.pathname });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      const response = reply(request, "Method Not Allowed", 405);
      response.headers.set("Allow", "GET, HEAD");
      return response;
    }
    if (previousFold) {
      const response = reply(request, null, 302);
      response.headers.set("Location", previousFold);
      return response;
    }
    if (jobBoard) {
      const options = stagingJobBoardOptions(url);
      return options ? reply(request, stagingJobBoardHtml(options), 200, "text/html; charset=utf-8", ACCOUNT_CSP)
        : reply(request, "Invalid Job Board return", 400);
    }
    if (account) {
      const html = renderRetainedAccountPage(request);
      return html === null ? reply(request, "Not Found", 404)
        : reply(request, html, 200, "text/html; charset=utf-8", ACCOUNT_CSP);
    }
    if (asset) {
      const response = await serveR5Asset(request, env, { assetPrefix: STAGING_ASSET_PREFIX });
      if (!response) return reply(request, "Not Found", 404);
      const headers = new Headers(response.headers);
      headers.set("X-MMD-Worker", WORKER_NAME);
      headers.set("X-MMD-R5-Environment", "staging");
      headers.set("X-Robots-Tag", "noindex, nofollow");
      return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers });
    }
    if (isR5ConsolePath(url.pathname, STAGING_FOLD_ROOT)) {
      const response = await r5ConsoleResponse(request, {
        foldRoot: STAGING_FOLD_ROOT,
        assetPrefix: STAGING_ASSET_PREFIX,
        loginPath: STAGING_ROOT,
        accountRoot: STAGING_ROOT,
      });
      const headers = new Headers(response.headers);
      headers.set("X-MMD-Worker", WORKER_NAME);
      headers.set("X-MMD-R5-Environment", "staging");
      headers.set("X-Robots-Tag", "noindex, nofollow");
      return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers });
    }
    if (verify) {
      const navigation = verifyReturnOptions(url);
      if (!navigation) return reply(request, "Invalid Verify return", 400);
      const response = reply(request, stagingVerifyHtml({ ...navigation, chooseAccount: url.searchParams.get("account") === "change" }), 200, "text/html; charset=utf-8", VERIFY_CSP);
      // The unchanged primary root must run liff.init when LINE returns there.
      // Its short navigation hint may survive a previous entry; it is not auth.
      response.headers.set("Set-Cookie", CLEAR_PRIMARY_BOOTSTRAP_HINT);
      return response;
    }
    return reply(request, renderR5Shell({
      foldRoot: STAGING_FOLD_ROOT,
      assetPrefix: STAGING_ASSET_PREFIX,
      loginPath: STAGING_ROOT,
      accountRoot: STAGING_ROOT,
      jobBoardPath: MODEL_R5_JOB_BOARD_PATH,
    }), 200, "text/html; charset=utf-8");
  },
};
