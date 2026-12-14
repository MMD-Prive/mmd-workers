import { RETAINED_ACCOUNT_TEMPLATES } from "./artifacts/retained-account-templates.js";
import { attachModelProfileReadiness } from "../../model-dashboard-presentation-worker/src/model-profile-readiness.js";

const origin = "https://mmdbkk.com";
const canonicalRoot = "/sigil/model/dashboard";
const stageRoot = "/sigil/model/dashboard/r5-qa";
const views = new Set(["jobs", "profile", "availability", "photos", "support", "more"]);

function retainedView(path) {
  if (typeof path !== "string" || !path.startsWith(stageRoot + "/")) return null;
  const view = path.slice(stageRoot.length + 1).replace(/\/$/, "");
  return views.has(view) ? view : null;
}

export function isRetainedAccountPath(path) {
  return retainedView(path) !== null;
}

export function renderRetainedAccountPage(request) {
  if (!["GET", "HEAD"].includes(request.method)) return null;
  const url = new URL(request.url);
  const view = retainedView(url.pathname);
  if (url.origin !== origin || !view) return null;
  const keys = [...url.searchParams.keys()];
  if (keys.length > 1 || keys.some(key => key !== "lang")) return null;
  const lang = url.searchParams.get("lang");
  if (lang !== null && !["th", "en", "zh"].includes(lang)) return null;
  const query = lang === null ? "" : "?lang=" + lang;

  // These are the original factory's bounded language href slots, including
  // canonical Console links. All six public templates came from the saved live
  // module; no current-repository UI, identity or API data is merged into them.
  let html = RETAINED_ACCOUNT_TEMPLATES[view].replace(
    /href="(\/sigil\/model\/(?:dashboard(?:\/(?:jobs|profile|availability|photos|support|more))?|console))\?lang=th"/g,
    (_, path) => 'href="' + path + query + '"',
  );
  // Rewrite only the existing presentation destinations, including the Home
  // href emitted by the existing LV15 decorator. API and asset paths do not
  // match this whitelist; Console and Rules remain on their canonical owners.
  html = html.replace(
    /(["'])(\/sigil\/model\/dashboard(?:\/(?:jobs|profile|availability|photos|support|more))?)(?=[?"'#])/g,
    (_, quote, path) => quote + (path === canonicalRoot ? stageRoot + "/fold" : stageRoot + path.slice(canonicalRoot.length)),
  );
  const reverify = 'function reverify(){var u=new URL(MINI);u.searchParams.set("source","model_dashboard_reverify");location.assign(u.toString())}';
  if (html.split(reverify).length !== 2) throw new Error("model_r5_retained_reverify_template_mismatch");
  return attachModelProfileReadiness(html.replace(reverify, 'function reverify(){location.assign("' + stageRoot + '")}'));
}
