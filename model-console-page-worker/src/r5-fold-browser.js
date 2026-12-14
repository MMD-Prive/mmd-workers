import { foldJobPage } from "../../r5/worker/fold-job-pages.mjs";
import { foldCopy, languages } from "../../r5/worker/fold-copy.mjs";
import { assets, root, esc, link, strings, bar, dock } from "../../r5/worker/r5-ui.mjs";

// Presentation bridge only. The existing /v1/model cookie, LINE exchange,
// ownership checks, actions, profile and payout authorities remain unchanged.
export const R5_FOLD_ASSET_PREFIX = "/sigil/model/console/r5-assets/";
const views = new Map([[root, 0], [root + "/job", 1], [root + "/tart", 2]]);
const sessionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const noJobCodes = new Set(["session_not_found", "active_session_not_found"]);
const labels = {
  th: { jobs: "งานทั้งหมด", profile: "โปรไฟล์ของฉัน", history: "ประวัติงานและรายได้", availability: "สถานะรับงาน", photos: "รูปและวิดีโอของฉัน", console: "เปิด Console เพื่ออัปเดตงาน", retry: "ลองอีกครั้ง", review: "กำลังตรวจสอบข้อมูลงาน", saved: "ข้อมูลโปรไฟล์ที่บันทึกไว้", height: "ส่วนสูง", weight: "น้ำหนัก", languages: "ภาษา", skills: "จุดเด่น / Skill", experience: "ประสบการณ์", thai: "ไทย", english: "English", cm: "ซม.", kg: "กก." },
  en: { jobs: "All jobs", profile: "My profile", history: "Work history and earnings", availability: "Availability", photos: "My photos and videos", console: "Open Console to update this job", retry: "Try again", review: "Your job information needs review", saved: "Saved profile details", height: "Height", weight: "Weight", languages: "Languages", skills: "Skills", experience: "Experience", thai: "Thai", english: "English", cm: "cm", kg: "kg" },
  zh: { jobs: "全部工作", profile: "我的资料", history: "工作记录和收入", availability: "工作状态", photos: "我的照片和视频", console: "打开控制台更新工作", retry: "重试", review: "工作资料需要核查", saved: "已保存的个人资料", height: "身高", weight: "体重", languages: "语言", skills: "技能", experience: "经历", thai: "泰语", english: "英语", cm: "厘米", kg: "公斤" },
};

function pageResponse(html, status, state) {
  return new Response(html.replaceAll(assets, R5_FOLD_ASSET_PREFIX), {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-MMD-Fold-State": state,
    },
  });
}

function profileSummary(lang, model) {
  if (!model || typeof model !== "object") return "";
  const copy = labels[lang];
  const number = (value, unit) => typeof value === "number" && Number.isFinite(value) && value > 0
    ? new Intl.NumberFormat(lang === "zh" ? "zh-CN" : lang).format(value) + " " + unit : "";
  const text = value => typeof value === "string" ? value.trim() : "";
  // Only fields from the successfully authenticated profile response are shown.
  // Missing fields are not replaced by sample data, and account presentation
  // never changes work-lane, payout or identity authority.
  const languages = Array.isArray(model.languages) ? [...new Set(model.languages)]
    .filter(value => value === "thai" || value === "english").map(value => copy[value]).join(" · ") : "";
  const fields = [
    ["height_cm", copy.height, number(model.height_cm, copy.cm)],
    ["weight_kg", copy.weight, number(model.weight_kg, copy.kg)],
    ["languages", copy.languages, languages],
    ["skills_summary", copy.skills, text(model.skills_summary)],
    ["experience_summary", copy.experience, text(model.experience_summary)],
  ];
  const rows = fields.filter(([, , value]) => value).map(([field, label, value]) =>
    '<dt>' + esc(label) + '</dt><dd data-r5-profile-field="' + field + '">' + esc(value) + '</dd>').join("");
  return rows ? '<dl class="fold-facts" data-r5-profile-summary aria-label="' + esc(copy.saved) + '">' + rows + '</dl>' : "";
}

function accountLinks(lang, model) {
  const copy = labels[lang];
  return profileSummary(lang, model) + '<a data-r5-jobs-link href="' + link("/sigil/model/dashboard/jobs", lang) + '">' + copy.jobs + '</a>' +
    '<a data-r5-profile-link href="' + link("/sigil/model/dashboard/profile", lang) + '">' + copy.profile + '</a>' +
    '<a data-r5-availability-link href="' + link("/sigil/model/dashboard/availability", lang) + '">' + copy.availability + '</a>' +
    '<a data-r5-photos-link href="' + link("/sigil/model/dashboard/photos", lang) + '">' + copy.photos + '</a>' +
    '<a data-r5-history-link href="' + link("/sigil/model/dashboard/more", lang) + '#history">' + copy.history + '</a>';
}

function problem(url, status, state = "unavailable", verified = false) {
  const { lang, htmlLang, text } = foldCopy(url.searchParams.get("lang"));
  const view = views.get(url.pathname) ?? 0;
  const needsLogin = state === "auth_required";
  const message = needsLogin ? text.verify : state === "review_required" ? labels[lang].review :
    state === "not_found" ? text.missing : text.failed;
  const back = needsLogin ? link("/sigil/model/login", lang) : link(root, lang);
  const styles = ["r5-home.css", "r5-console.css", "r5-worker.css"].map(file =>
    '<link rel="stylesheet" href="' + assets + file + '">').join("");
  return pageResponse('<!doctype html><html lang="' + htmlLang + '" data-world="neutral"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + text.title[view] + ' · MY MODEL</title>' + styles +
    '</head><body data-fold-world="neutral"><main class="model-v1-app qa-r5"><div class="neutral"><h1>' + text.title[view] +
    '</h1><p class="error" role="status">' + message + '</p><a' + (needsLogin ? ' data-r5-login-link' : '') +
    ' href="' + back + '">' + (needsLogin ? text.verify : labels[lang].retry) + '</a>' +
    (verified ? accountLinks(lang) : '') + '</div></main></body></html>', status, state);
}

async function readJson(url, fetcher) {
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), 15000);
  try {
    const response = await fetcher(url.toString(), {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: abort.signal,
    });
    const data = await response.json();
    return { status: response.status, data };
  } catch {
    return { status: 503, data: { ok: false, error: "unavailable" } };
  } finally {
    clearTimeout(deadline);
  }
}

function failureState(result) {
  if (result.status === 401 || result.status === 403 &&
      /^model_session_(required|invalid|expired)$/.test(String(result.data?.error || ""))) return "auth_required";
  if (result.status === 202 || result.status === 409 || result.status === 403) return "review_required";
  return "unavailable";
}

function validSession(session) {
  if (!session || typeof session !== "object" || Array.isArray(session) ||
      typeof session.session_id !== "string" || !sessionIdPattern.test(session.session_id)) return false;
  if (session.model_work_lane !== "public_model" && session.model_work_lane !== "private_model") return false;
  if (session.payout_terms != null && (typeof session.payout_terms !== "object" ||
      Array.isArray(session.payout_terms) || session.payout_terms.money_lane !== session.model_work_lane)) return false;
  if (!Array.isArray(session.allowed_actions) || session.allowed_actions.some(action => typeof action !== "string")) return false;
  if (session.pay_model_thb != null && (typeof session.pay_model_thb !== "number" ||
      !Number.isFinite(session.pay_model_thb) || session.pay_model_thb < 0)) return false;
  return typeof (session.normalized_state || session.state) === "string" &&
    Boolean((session.normalized_state || session.state).trim());
}

function productionNavigation(html, url, session, model) {
  const { lang } = foldCopy(url.searchParams.get("lang"));
  const copy = labels[lang];
  // Keep the approved r5 structure and pictures. Existing operational pages
  // continue to own edits, actions and history; this bridge does not create them.
  html = html.replaceAll(esc(strings(lang).readonly), esc(copy.console));
  // The Fold previews the current authorized job; all-jobs links keep the
  // existing complete list and its Public/SĪGIL permission checks reachable.
  html = html.replaceAll('href="' + link(root, lang) + '#jobs"',
    'href="' + link("/sigil/model/dashboard/jobs", lang) + '"');
  html = html.replaceAll('href="#jobs"',
    'href="' + link("/sigil/model/dashboard/jobs", lang) + '"');
  html = html.replace('href="' + link(root, lang) + '#account"',
    'href="' + link("/sigil/model/dashboard/profile", lang) + '"');
  const account = /(<details class="model-fold" id="account">[\s\S]*?<div class="r5-panel">)[\s\S]*?(<\/div><\/details>)/;
  if (account.test(html)) html = html.replace(account, (_, start, end) => start + accountLinks(lang, model) + end);
  else html = html.replace('</main>', '<div class="r5-panel">' + accountLinks(lang, model) + '</div></main>');
  if (url.pathname === root + "/job" && session) {
    const action = '<a class="max-cta" data-r5-console-link href="' +
      link("/sigil/model/console", lang, session.session_id) + '">' + copy.console + '</a>';
    html = html.replace('<a class="r5-return"', action + '<a class="r5-return"');
  }
  return html;
}

// The canonical profile has no trusted lane field when no job is assigned.
// Reuse the existing MMD/TarT brand artwork and r5 Home components, but keep
// the world neutral, with no job-specific hero, permission or fake job data.
function renderEmptyHome(url, model) {
  const { lang, htmlLang, text } = foldCopy(url.searchParams.get("lang"));
  const c = strings(lang);
  const languageLinks = '<nav class="r5-lang">' + languages.map(([key, label, name]) => '<a lang="' + (key === "zh" ? "zh-Hans" : key) + '" href="' + link(root, key) + '" aria-label="' + name + '"' + (lang === key ? ' aria-current="true"' : "") + ">" + label + "</a>").join("") + "</nav>";
  const homeStyles = ["r5-home.css", "r5-console.css", "r5-worker.css"].map((file) => '<link rel="stylesheet" href="' + assets + file + '">').join("");
  const header = bar("neutral", c, languageLinks, "dashboard", text, lang);
  const greeting = '<div class="max-greeting"><div><p>' + c.hello + "</p><h1>" + esc(typeof model.working_name === "string" ? model.working_name : "") + "</h1></div><span>" + c.verified + "</span></div>";
  const hero = '<div class="preview-tart-hero preview-tart--dashboard" data-r5-brand-art><img data-portrait="opening" alt="TarT" src="' + assets + 'tart-opening-public-r5.png"><span class="preview-tart-copy"><b>MY MODEL</b><small>' + c.dashboard + "</small></span></div>";
  const card = '<section data-view="dashboard"><div class="surface-card r5-card"><article class="max-job"><div class="max-job-meta"><span>' + c.assigned + '</span></div><h2 role="status">' + text.empty + '</h2><a class="max-cta" href="' + link("/sigil/model/dashboard/jobs", lang) + '">' + labels[lang].jobs + "</a></article></div></section>";
  const account = '<details class="model-fold" id="account" open><summary>' + c.info + '<span>+</span></summary><div class="r5-panel">' + accountLinks(lang, model) + "</div></details>";
  const footer = dock(c, lang, void 0, "dashboard").replace('href="' + link(root, lang) + '#jobs"', 'href="' + link("/sigil/model/dashboard/jobs", lang) + '"').replace('href="' + link(root + "/job", lang) + '"', 'href="' + link("/sigil/model/console", lang) + '"').replace('href="' + link(root, lang) + '#account"', 'href="' + link("/sigil/model/dashboard/profile", lang) + '"');
  return pageResponse('<!doctype html><html lang="' + htmlLang + '" data-world="neutral"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MY MODEL</title>' + homeStyles + '</head><body data-fold-world="neutral"><main class="model-v1-app qa-r5" data-r5-empty-home>' + header + '<div id="jobs">' + greeting + hero + card + account + "</div>" + footer + "</main></body></html>", 200, "empty");
}

export async function renderProductionFold(inputUrl, fetcher = globalThis.fetch) {
  const url = new URL(inputUrl);
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (!views.has(url.pathname)) return problem(url, 404, "not_found");
  const selected = url.searchParams.get("session_id");
  if (url.searchParams.getAll("session_id").length > 1 || selected !== null && !sessionIdPattern.test(selected)) {
    return problem(url, 400, "not_found");
  }

  // Browser fetches send the host-only, /v1/model-scoped cookie to its existing
  // API path. A server-side fetch from /sigil/model/console/fold cannot do that.
  const profile = await readJson(new URL("/v1/model/profile", url), fetcher);
  if (profile.status !== 200) return problem(url, profile.status, failureState(profile));
  if (profile.data?.ok !== true || !/^rec[A-Za-z0-9]+$/.test(profile.data.model?.id || "")) {
    return problem(url, 503);
  }
  const currentUrl = new URL("/v1/model/session/current", url);
  if (selected !== null) currentUrl.searchParams.set("session_id", selected);
  const current = await readJson(currentUrl, fetcher);
  const empty = current.status === 404 && noJobCodes.has(current.data?.error);
  if (current.status !== 200 && !empty) return problem(url, current.status, failureState(current), true);
  if (empty && url.pathname === root && selected === null) return renderEmptyHome(url, profile.data.model);
  const session = empty ? null : current.data?.session;
  if (!empty && (current.data?.ok !== true || !validSession(session))) return problem(url, 409, "review_required", true);
  if (session && selected !== null && session.session_id !== selected) return problem(url, 404, "not_found", true);

  // The singleton is the job selected and authorized by the existing backend.
  // Never merge browser-supplied jobs, profile.jobs, history, or QA permissions.
  const profileWorker = { fetch: async () => Response.json({
    ok: true,
    model: {
      working_name: typeof profile.data.model.working_name === "string" ? profile.data.model.working_name : "",
      jobs: session ? [session] : [],
      private_jobs_enabled: false,
    },
  }) };
  const rendered = await foldJobPage(new Request(url), {}, profileWorker);
  const html = productionNavigation(await rendered.text(), url, session, profile.data.model);
  return pageResponse(html, rendered.status, rendered.status === 200 ? (empty ? "empty" : "ready") : "not_found");
}

function shellPath(shell, attribute, fallback, assetDirectory = false) {
  const value = shell.getAttribute(attribute);
  // The Worker supplies these presentation paths. Keep every override relative
  // to the current origin; query parameters cannot select a route or authority.
  if (!value || !/^\/[A-Za-z0-9_/-]+$/.test(value) || value.includes("//")) return fallback;
  const path = value.replace(/\/+$/, "");
  return path ? path + (assetDirectory ? "/" : "") : fallback;
}

function rewritePresentationPaths(parsed, paths) {
  const rewriteRoute = (value, from, to) => value === from ||
    ["/", "?", "#"].some(separator => value.startsWith(from + separator)) ? to + value.slice(from.length) : value;
  for (const element of parsed.querySelectorAll("[href], [src]")) {
    for (const attribute of ["href", "src"]) {
      const current = element.getAttribute(attribute);
      if (!current) continue;
      let next = current.startsWith(R5_FOLD_ASSET_PREFIX) ? paths.assets + current.slice(R5_FOLD_ASSET_PREFIX.length) : current;
      if (attribute === "href") {
        const account = rewriteRoute(current, "/sigil/model/dashboard", paths.account);
        if (account !== current) next = account;
        next = rewriteRoute(next, root, paths.fold);
        next = rewriteRoute(next, "/sigil/model/login", paths.login);
      }
      if (next !== current) element.setAttribute(attribute, next);
    }
  }
}

export async function bootProductionFold(win = globalThis.window) {
  const shell = win?.document?.querySelector("[data-r5-fold-shell]");
  if (!shell) return;
  const paths = {
    fold: shellPath(shell, "data-r5-fold-root", root),
    assets: shellPath(shell, "data-r5-assets-prefix", R5_FOLD_ASSET_PREFIX, true),
    login: shellPath(shell, "data-r5-login-path", "/sigil/model/login"),
    account: shellPath(shell, "data-r5-account-root", "/sigil/model/dashboard"),
  };
  const renderUrl = new URL(win.location.href);
  if (renderUrl.pathname === paths.fold || renderUrl.pathname.startsWith(paths.fold + "/")) {
    renderUrl.pathname = root + renderUrl.pathname.slice(paths.fold.length);
  }
  let leaving = false;
  win.addEventListener("pagehide", () => {
    leaving = true;
    // Do not keep an authenticated job snapshot in the back-forward cache.
    win.document.body.replaceChildren();
  }, { once: true });
  win.addEventListener("pageshow", event => {
    if (event.persisted) win.location.reload();
  });
  const response = await renderProductionFold(renderUrl, win.fetch.bind(win));
  const html = await response.text();
  if (leaving) return;
  const parsed = new win.DOMParser().parseFromString(html, "text/html");
  rewritePresentationPaths(parsed, paths);
  const scripts = [...parsed.querySelectorAll("script")];
  scripts.forEach(script => script.remove());
  win.document.documentElement.lang = parsed.documentElement.lang;
  win.document.documentElement.dataset.world = parsed.documentElement.dataset.world;
  win.document.head.replaceChildren(...parsed.head.childNodes);
  win.document.body.dataset.foldWorld = parsed.body.dataset.foldWorld;
  win.document.body.dataset.r5FoldState = response.headers.get("X-MMD-Fold-State");
  win.document.body.replaceChildren(...parsed.body.childNodes);
  // DOMParser intentionally leaves scripts inert. Restart only the existing
  // approved opening animation after the rendered dashboard has been mounted.
  for (const script of scripts) {
    if (script.getAttribute("src") !== paths.assets + "r5-opening.js") continue;
    const live = win.document.createElement("script");
    live.src = script.getAttribute("src");
    live.defer = true;
    win.document.body.append(live);
  }
}

if (typeof window !== "undefined" && window.document?.querySelector("[data-r5-fold-shell]")) {
  void bootProductionFold(window);
}
