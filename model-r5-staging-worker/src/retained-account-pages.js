import { RETAINED_ACCOUNT_TEMPLATES } from "./artifacts/retained-account-templates.js";
import { attachModelProfileReadiness } from "../../model-dashboard-presentation-worker/src/model-profile-readiness.js";

const origin = "https://mmdbkk.com";
const canonicalRoot = "/sigil/model/dashboard";
const stageRoot = "/sigil/model/dashboard/r5-qa";
const stageConsole = stageRoot + "/fold/job";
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

  let html = RETAINED_ACCOUNT_TEMPLATES[view];
  const dynamicLink = 'a.href="/sigil/model/console";';
  const dynamicCard = 'href="/sigil/model/console" style=';
  const renderSession = 'function renderSession(){';
  if ([dynamicLink, dynamicCard, renderSession].some(anchor => html.split(anchor).length !== 2)) {
    throw new Error("model_r5_retained_console_template_mismatch");
  }
  // The existing authenticated current-session response is the only source of
  // the job target. The destination and language are bounded Stage values.
  const consoleHref = `function stageConsoleHref(){var u=new URL(${JSON.stringify(stageConsole)},location.origin);var id=current&&current.session_id;if(typeof id==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id))u.searchParams.set("session_id",id);${lang === null ? "" : `u.searchParams.set("lang",${JSON.stringify(lang)});`}return u.pathname+u.search}`;
  const staticLinks = `document.querySelectorAll('a[href="${stageConsole}"],a[href^="${stageConsole}?"]').forEach(function(a){a.href=stageConsoleHref()});`;
  html = html.replace(dynamicLink, 'a.href=stageConsoleHref();')
    .replace(dynamicCard, 'href="\'+stageConsoleHref()+\'" style=')
    .replace(renderSession, consoleHref + "\n" + renderSession + staticLinks);
  // These are the original factory's bounded language href slots. The six
  // public templates and all API contracts remain from the saved live module.
  html = html.replace(
    /href="(\/sigil\/model\/(?:dashboard(?:\/(?:jobs|profile|availability|photos|support|more))?|console))\?lang=th"/g,
    (_, path) => 'href="' + path + query + '"',
  );
  // Rewrite only the existing presentation destinations, including the Home
  // href emitted by the existing LV15 decorator. API and asset paths do not
  // match this whitelist. Console uses its original operational runtime at
  // the Stage Fold/job path; Rules keep their existing owners.
  html = html.replace(
    /(["'])(\/sigil\/model\/dashboard(?:\/(?:jobs|profile|availability|photos|support|more))?)(?=[?"'#])/g,
    (_, quote, path) => quote + (path === canonicalRoot ? stageRoot + "/fold" : stageRoot + path.slice(canonicalRoot.length)),
  );
  html = html.replace(/(["'])\/sigil\/model\/console(?=[?"'#])/g, (_, quote) => quote + stageConsole);
  const reverify = 'function reverify(){var u=new URL(MINI);u.searchParams.set("source","model_dashboard_reverify");location.assign(u.toString())}';
  if (html.split(reverify).length !== 2) throw new Error("model_r5_retained_reverify_template_mismatch");
  return attachModelProfileReadiness(html.replace(reverify, 'function reverify(){location.assign("' + stageRoot + '")}'));
}
