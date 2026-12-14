import { createR5OriginalApi } from "./r5-original-api.js";
export { prepareR5OriginalEntry } from "./r5-original-entry.js";

const productionRoot = "/sigil/model/console/fold";
const stagingRoot = "/sigil/model/dashboard/r5-qa/fold";
const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;

// This is the original component's normalized empty VIEW, not a backend job
// or an eligibility decision. The existing Public palette is the same visual
// fallback used by the approved Login; SĪGIL still follows an authorized job.
export function withOriginalNoJobSkin(view) {
  if (view?.has_active_job !== false || view.session_id !== null || view.state !== null ||
      view.normalized_state !== null || view.route !== null || view.skin_world !== "neutral" ||
      !Array.isArray(view.allowed_actions) || view.allowed_actions.length !== 0) return view;
  return Object.freeze({ ...view, skin_world: "curated" });
}

// Deployment configuration comes from the Worker shell, never a world,
// identity, API origin or permission supplied in a query string.
export function readR5OriginalDeployment(document, location) {
  const shell = document.getElementById("root");
  const root = shell?.getAttribute("data-r5-original-root");
  const expectedAssets = root === productionRoot ? "/sigil/model/console/r5-assets/"
    : root === stagingRoot ? "/sigil/model/dashboard/r5-qa/assets/" : null;
  if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(location.origin)
    || !expectedAssets || shell.getAttribute("data-r5-original-assets") !== expectedAssets
    || root === stagingRoot && location.origin !== "https://mmdbkk.com"
    || !(location.pathname === root || location.pathname.startsWith(root + "/"))) {
    throw new Error("model_r5_original_deployment_invalid");
  }
  return Object.freeze({
    origin: location.origin, root, assets: expectedAssets,
    verifyPath: root === stagingRoot ? "/sigil/model/dashboard/r5-qa" : "/sigil/model/dashboard",
  });
}

export function originalSelectedSession(location) {
  const values = new URL(location.href).searchParams.getAll("session_id");
  if (values.length > 1 || values.length === 1 && !sessionPattern.test(values[0])) {
    const error = new Error("ไม่พบข้อมูลงานที่เลือก กรุณาเปิดลิงก์งานอีกครั้ง");
    Object.assign(error, { status: 400, code: "invalid_session_id", backendUnavailable: true });
    throw error;
  }
  return values[0] ?? null;
}

export function originalVerifyUrl(deployment, location, chooseAccount = false) {
  const target = new URL(deployment.verifyPath, deployment.origin);
  target.searchParams.set("flow", "verify");
  target.searchParams.set("source", "model_dashboard_reverify");
  const current = new URL(location.href);
  const language = current.searchParams.get("lang");
  if (["th", "en", "zh"].includes(language)) target.searchParams.set("lang", language);
  const environments = current.searchParams.getAll("liff_env");
  if (deployment.root === productionRoot && environments.length === 1
    && ["review", "developing"].includes(environments[0])) target.searchParams.set("liff_env", environments[0]);
  if (chooseAccount) target.searchParams.set("account", "change");
  // A selected job must survive authentication. It is still authorized by
  // /v1/model/session/current and the existing job-specific Verify flow.
  if (!chooseAccount && deployment.root === productionRoot) {
    const selected = originalSelectedSession(location);
    if (selected) target.searchParams.set("session_id", selected);
  }
  return target.href;
}

// Reuse the original React route components. Only their transport and the
// page/session boundary change; no replacement Home, profile or dock is built.
export function installR5OriginalBoundary(deployment, bindings, window = globalThis.window) {
  // Only the original known-no-job sentinel changes its visual preset. All
  // session IDs, actions, states and backend responses remain unchanged.
  bindings.setNoJobView(withOriginalNoJobSkin);
  let leaving = false, cleared = false;
  const clear = () => {
    if (cleared) return;
    cleared = true;
    api.clear();
    bindings.unmount();
    bindings.queryClient.clear();
    window.document.getElementById("root")?.replaceChildren();
  };
  const verify = (chooseAccount = false) => {
    if (leaving) return;
    leaving = true;
    const destination = originalVerifyUrl(deployment, window.location, chooseAccount);
    clear();
    window.location.replace(destination);
  };
  const api = createR5OriginalApi({
    origin: deployment.origin,
    fetcher: window.fetch.bind(window),
    getSessionId: () => originalSelectedSession(window.location),
    onIdentityChange: () => verify(true),
  });
  bindings.setRequest(api.request);
  bindings.setLineUrl(() => originalVerifyUrl(deployment, window.location));
  bindings.setLineInitialization(async () => {
    verify();
    throw new Error("line_entry_required");
  });
  window.addEventListener("pagehide", clear);
  window.addEventListener("pageshow", event => { if (event.persisted) window.location.reload(); });
  window.document.documentElement.dataset.modelR5Source = "original";
  return { clear };
}
