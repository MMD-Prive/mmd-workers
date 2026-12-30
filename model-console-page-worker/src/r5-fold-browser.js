import { foldJobPage } from "../../r5/worker/fold-job-pages.mjs";
import { foldCopy } from "../../r5/worker/fold-copy.mjs";
import { assets, root, esc, link, strings } from "../../r5/worker/r5-ui.mjs";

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
  const styles = ["r5-home.css", "r5-console.css", "r5-worker.css", "r5-language.css"].map(file =>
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
  // The Fold previews the current authorized job. Retain the existing Jobs,
  // account and earnings surfaces with their own canonical API checks.
  html = html.replaceAll('href="' + link(root, lang) + '#jobs"',
    'href="' + link("/sigil/model/dashboard/jobs", lang) + '"');
  html = html.replaceAll('href="#jobs"',
    'href="' + link("/sigil/model/dashboard/jobs", lang) + '"');
  const account = /(<details class="model-fold" id="account">[\s\S]*?<div class="r5-panel">)[\s\S]*?(<\/div><\/details>)/;
  if (account.test(html)) html = html.replace(account, (_, start, end) => start + accountLinks(lang, model) + end);
  else html = html.replace('</main>', '<div class="r5-panel">' + accountLinks(lang, model) + '</div></main>');
  if (url.pathname === root + "/job" && session) {
    const action = '<a class="max-cta" data-r5-console-link href="' +
      link(root + "/job", lang, session.session_id) + '">' + copy.console + '</a>';
    html = html.replace('<a class="r5-return"', action + '<a class="r5-return"');
  }
  return html;
}

export async function renderProductionFold(inputUrl, fetcher = globalThis.fetch, onJob) {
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
  if (empty && selected !== null) return problem(url, 404, "not_found", true);
  const session = empty ? null : current.data?.session;
  if (!empty && (current.data?.ok !== true || !validSession(session))) return problem(url, 409, "review_required", true);
  if (session && selected !== null && session.session_id !== selected) return problem(url, 404, "not_found", true);

  // R7 renders both the real current job and its own neutral no-job diagnostic.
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
  if (rendered.ok && session && url.pathname === root + "/job") onJob?.(session);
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

function privateTravelControls(win, card, job, lang) {
  const initial = job.normalized_state || job.state;
  if (!["confirmed", "en_route", "nearby"].includes(initial)) return () => {};
  const labels = lang === "zh"
    ? ["刷新此工作", "等待客户确认工作", "等待您确认工作", "开始出发", "请在此更新行程", "请刷新此工作"]
    : lang === "en"
      ? ["Refresh this job", "Waiting for the customer to confirm the job", "Waiting for your confirmation", "Start travel", "Update your travel status here", "Refresh to check this job"]
      : ["ตรวจสอบสถานะงานนี้อีกครั้ง", "รอลูกค้ายืนยันงาน", "รอคุณยืนยันงาน", "เริ่มเดินทาง", "อัปเดตการเดินทางได้ที่นี่", "กรุณาตรวจสอบสถานะงานนี้อีกครั้ง"];
  const doc = win.document;
  const link = card.querySelector("[data-r5-console-link]");
  if (link) {
    const url = new URL(win.location.pathname, win.location.origin);
    url.searchParams.set("session_id", job.session_id);
    url.searchParams.set("lang", lang);
    link.href = url.href;
    link.textContent = labels[0];
  }
  const hint = card.querySelector(".smcv3-helper");
  if (hint) hint.textContent = labels[4];
  if (initial !== "confirmed") return () => {};
  const stage = card.querySelector(".smcv3-state");
  const info = doc.createElement("p");
  info.setAttribute("role","status");
  info.dataset.travelGate = "";
  stage.querySelector("[data-stage-title]").after(info);
  let group = stage.querySelector("[data-primary-actions]");
  if (!group) {
    group = doc.createElement("div");
    group.dataset.primaryActions = "";
    info.after(group);
  }
  return next => {
    if (group.dataset.saving || !group.isConnected) return;
    const valid = next && (next.normalized_state || next.state) === "confirmed";
    const pending = valid && next.pending_confirmation;
    const ready = valid && !pending && next.allowed_actions.includes("start_travel");
    const message = !valid ? labels[5] : pending === "customer_confirmation_pending" ? labels[1]
      : pending === "model_confirmation_pending" ? labels[2] : "";
    if (info.textContent !== message) info.textContent = message;
    info.hidden = !message;
    let start = group.querySelector("[data-action=start_travel]");
    if (!ready) {
      start?.remove();
      group.previousElementSibling?.matches("[data-travel-send]") && group.previousElementSibling.remove();
      return;
    }
    if (start?.onclick) return;
    if (!start) {
      start = doc.createElement("button");
      start.type = "button";
      start.dataset.action = "start_travel";
      group.append(start);
    }
    mountPrivateArrival(win, next, lang, labels[3]);
  };
}

function mountPrivateArrival(win, job, lang, startLabel) {
  if (!validSession(job) || job.model_work_lane !== "private_model") return;
  const state = job.normalized_state || job.state;
  if (!["en_route", "nearby"].includes(state) && !(startLabel && state === "confirmed")) return;
  const doc = win.document, id = job.session_id;
  const card = doc.querySelector('#sigil-model-console-v3[data-fold-side="sigil"]');
  const group = card?.querySelector("[data-primary-actions]");
  const matches = () => group?.isConnected && card.querySelector("[data-session-id]")?.textContent === id;
  if (!matches()) return;
  const labels = lang === "en"
    ? ["Almost there", "At the meeting point", "Tap to notify the customer via LINE.", "Saving…", "Saved · Sent to LINE", "Saved · LINE delivery unconfirmed", "Check status"]
    : lang === "zh"
      ? ["即将到达", "已到达约定地点", "点击后将通过 LINE 通知客户。", "保存中…", "已保存 · 已发送至 LINE", "已保存 · LINE 发送待确认", "查看状态"]
      : ["ใกล้ถึงแล้ว", "ถึงจุดนัดหมายแล้ว", "กดเพื่อแจ้งลูกค้าทาง LINE", "กำลังบันทึก…", "บันทึกแล้ว · ส่งเข้า LINE แล้ว", "บันทึกแล้ว · ยังไม่ยืนยันการส่ง LINE", "ตรวจสอบสถานะอีกครั้ง"];
  const choices = state === "confirmed" ? (job.allowed_actions.includes("start_travel") && !job.pending_confirmation
    ? [["start_travel", "en_route", startLabel]] : []) : [
    ["mark_nearby", "nearby", labels[0]],
    ["mark_arrived", "arrived", labels[1]]
  ].filter(([action]) => job.allowed_actions.includes(action) && (action !== "mark_nearby" || state === "en_route"));
  const buttons = [], note = doc.createElement("p");
  note.setAttribute("role", "status");
  note.dataset.travelSend = "";
  note.textContent = labels[2];
  let locked = false;
  for (const [action, target, label] of choices) {
    const button = group.querySelector('[data-action="' + action + '"]');
    if (!button) continue;
    buttons.push(button);
    button.textContent = label;
    button.disabled = false;
    button.onclick = async () => {
      if (locked || button.disabled || !matches()) return;
      locked = true;
      group.dataset.saving = "true";
      for (const other of buttons) other.disabled = true;
      note.textContent = labels[3];
      try {
        const res = await win.fetch("/v1/model/session/action", {
          method: "POST", credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(30000),
          headers: { "content-type": "application/json" }, body: JSON.stringify({ action, session_id: id })
        });
        const data = await res.json(), saved = data?.session;
        if (!matches()) return;
        if (!res.ok || data?.ok !== true || saved?.session_id !== id || saved.model_work_lane !== "private_model" ||
            (saved.normalized_state || saved.state) !== target) throw Error();
        if (data.notification?.delivered === true) {
          note.textContent = labels[4];
          win.setTimeout(() => { if (matches()) win.location.reload(); }, 1500);
          return;
        }
        note.textContent = labels[5];
      } catch {
        if (!matches()) return;
        note.textContent = labels[6];
      }
      // A timeout can follow a successful write. Re-read the job, never replay the action.
      button.textContent = labels[6];
      button.onclick = () => win.location.reload();
      button.disabled = false;
    };
  }
  if (buttons.length) group.before(note);
}

// Private My Console only. Read the verified status, never payment amounts or slip data.
function mountPrivatePayment(win, job, lang) {
  if (job?.model_work_lane !== "private_model") return;
  const doc = win.document;
  const card = doc.querySelector('#sigil-model-console-v3[data-fold-side="sigil"]');
  const summary = card?.querySelector(".smcv3-summary");
  const id = job.session_id;
  const matches = () => card?.isConnected && card.querySelector("[data-session-id]")?.textContent === id;
  if (!summary || !matches() || summary.querySelector("[data-customer-payment]")) return;

  const copy = lang === "en"
    ? ["Customer payment", "Awaiting verification", "Deposit verified", "Paid in full", "Status unavailable"]
    : lang === "zh"
      ? ["客户付款", "等待核实", "定金已确认", "已付全款", "暂时无法查询"]
      : ["การชำระเงินของลูกค้า", "รอยืนยันการชำระเงิน", "ชำระมัดจำแล้ว", "ชำระครบแล้ว", "ตรวจสอบสถานะไม่ได้"];
  const row = doc.createElement("dl");
  row.className = "fold-facts";
  row.setAttribute("data-customer-payment", "");
  const label = doc.createElement("dt");
  label.textContent = copy[0];
  const value = doc.createElement("dd");
  value.setAttribute("role", "status");
  value.setAttribute("aria-atomic", "true");
  value.setAttribute("aria-label", copy[0]);
  value.style.fontWeight = "600";
  row.append(label, value);
  summary.append(row);

  function show(payment) {
    const status = payment?.schema === "model_customer_payment_v1" &&
      payment.source === "payments_verified_ledger" && payment.session_id === id
      ? payment.status : null;
    const text = status === "fully_paid" ? copy[3] : status === "deposit_paid" ? copy[2]
      : status === "pending" ? copy[1] : copy[4];
    if (value.textContent !== text) value.textContent = text;
  }
  const updateTravel = privateTravelControls(win, card, job, lang);
  updateTravel(job);
  show(job.customer_payment);
  const url = new URL("/v1/model/session/current", win.location.origin);
  url.searchParams.set("session_id", id);
  let timer, request, stopped = false;
  function pause() {
    win.clearTimeout(timer);
    request?.abort();
    request = null;
  }
  function stop() {
    stopped = true;
    pause();
    doc.removeEventListener("visibilitychange", resume);
    win.removeEventListener("online", resume);
    win.removeEventListener("offline", resume);
    win.removeEventListener("pagehide", stop);
  }
  function schedule() {
    if (!stopped && !doc.hidden && win.navigator.onLine !== false) {
      timer = win.setTimeout(refresh, 30000);
    }
  }
  async function refresh() {
    if (stopped || request || doc.hidden) return;
    if (!matches() || !row.isConnected) return stop();
    const controller = new AbortController();
    request = controller;
    const deadline = win.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await win.fetch(url.href, {
        method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
        referrerPolicy: "no-referrer", headers: { Accept: "application/json" }, signal: controller.signal
      });
      const data = response.ok ? await response.json() : null;
      if (request !== controller || stopped) return;
      if (!matches() || !row.isConnected) return stop();
      const next = data?.session;
      if (controller.signal.aborted || !response.ok || data?.ok !== true || !validSession(next) ||
          next.session_id !== id || next.model_work_lane !== "private_model") {
        updateTravel(null);
        show(null);
      } else {
        updateTravel(next);
        show(next.customer_payment);
      }
    } catch {
      if (request === controller && !stopped) { updateTravel(null); show(null); }
    } finally {
      win.clearTimeout(deadline);
      if (request === controller) {
        request = null;
        schedule();
      }
    }
  }
  function resume() {
    pause();
    if (win.navigator.onLine === false) show(null);
    else if (!doc.hidden) void refresh();
  }
  doc.addEventListener("visibilitychange", resume);
  win.addEventListener("online", resume);
  win.addEventListener("offline", resume);
  win.addEventListener("pagehide", stop, { once: true });
  if (win.navigator.onLine === false) show(null);
  else schedule();
}

export async function bootProductionFold(win = globalThis.window) {
  const shell = win?.document?.querySelector("[data-r5-fold-shell]");
  if (!shell) return;
  const paths = {
    fold: shellPath(shell, "data-r5-fold-root", root),
    assets: shellPath(shell, "data-r5-assets-prefix", R5_FOLD_ASSET_PREFIX, true),
    login: shellPath(shell, "data-r5-login-path", "/sigil/model/login"),
    account: shellPath(shell, "data-r5-account-root", "/sigil/model/dashboard"),
    board: shellPath(shell, "data-r5-job-board-path", ""),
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
  let currentJob;
  const response = await renderProductionFold(renderUrl, win.fetch.bind(win), job => { currentJob = job; });
  const html = await response.text();
  if (leaving) return;
  const parsed = new win.DOMParser().parseFromString(html, "text/html");
  rewritePresentationPaths(parsed, paths);
  // Keep the archived R7 renderer and the session data unchanged.
  const jobTitle = currentJob && parsed.querySelector(".smcv3-summary h1");
  if (jobTitle?.textContent.trim().toLowerCase() === "pn") jobTitle.textContent = "PN";
  // Only a server-supplied Stage shell opts in. Reuse the approved account
  // links and leave the original four-item dock and job actions intact.
  const jobsLink = parsed.querySelector("[data-r5-jobs-link]");
  if (paths.board && jobsLink) {
    const lang = ["th", "en", "zh"].includes(renderUrl.searchParams.get("lang")) ? renderUrl.searchParams.get("lang") : "th";
    const copy = { th: ["Job Board · งานเปิดรับ", "งานที่ได้รับมอบหมาย"], en: ["Job Board · Open opportunities", "Assigned jobs"], zh: ["工作看板 · 招募机会", "已分配工作"] }[lang];
    const board = parsed.createElement("a");
    board.setAttribute("data-r5-jobboard-link", "");
    board.setAttribute("href", paths.board + "?lang=" + lang);
    board.textContent = copy[0];
    jobsLink.before(board);
    jobsLink.textContent = copy[1];
  }
  const scripts = [...parsed.querySelectorAll("script")];
  scripts.forEach(script => script.remove());
  win.document.documentElement.lang = parsed.documentElement.lang;
  win.document.documentElement.dataset.world = parsed.documentElement.dataset.world;
  win.document.head.replaceChildren(...parsed.head.childNodes);
  win.document.body.dataset.foldWorld = parsed.body.dataset.foldWorld;
  win.document.body.dataset.r5FoldState = response.headers.get("X-MMD-Fold-State");
  win.document.body.replaceChildren(...parsed.body.childNodes);
  if (currentJob) mountPrivatePayment(win, currentJob, foldCopy(renderUrl.searchParams.get("lang")).lang);
  if (currentJob) mountPrivateArrival(win, currentJob, foldCopy(renderUrl.searchParams.get("lang")).lang);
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
