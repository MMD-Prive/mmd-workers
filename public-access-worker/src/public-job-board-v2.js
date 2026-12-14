import { SHORT_FORM_VERSION, SHORT_MEDIA_LIMIT, JOB_INTEREST_CTA, shortMediaSlot, shortProfile, shortFormMarkup, shortFormScript } from "./job-interest-short-form.js";
import { provinceDistrictsResponse } from "./casting-location.js";
import { castingPage, isTarTCasting } from "./casting-recruitment.js";
import { handleBroadcastOwnerBridge } from "./broadcast-owner-store.js";
import { buildModelJobBoardBroadcastLink, buildModelJobBoardMiniAppLink, resolveModelJobBoardNext } from "../../shared/model-job-board-links.mjs";
import { resolveJobBoardEntryMode } from "../../shared/job-board-entry-mode.mjs";
import { MMD_2027_LOGO } from "../../shared/mmd-2027-brand-assets.mjs";
import { directContactMarkup } from "./job-board-direct-contact-form.js";
import { handleCuratedFinalization, handleCuratedContinuation, withCuratedApplication } from "./job-board-curated-release.js";
import { curatedContinuationMarkup, curatedContinuationBootstrap } from "./job-board-curated-continuation.js";
import { handleJobBoardTelegramContact, handleJobBoardTelegramConsume, syncJobBoardTelegramContact, withJobBoardTelegramContact } from "./job-board-telegram-contact.js";
import { jobBoardTelegramMarkup, jobBoardTelegramScript } from "./job-board-telegram-form.js";

const PREFIX = "/public/api/jobs";
const SHORT_PREFIX = "/j";
const PUBLIC_JOB_OG_IMAGE = "https://s3.amazonaws.com/webflow-prod-assets/68f879d546d2f4e2ab186e90/6abb8f0705dd02706846642f_HYPE%20Ner%20Job-p-1080.png";
const PRIVATE_JOB_OG_IMAGE = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6abb912c94dd2bbb082d620e_HYPE%20Private%20Job.webp";
const SHORT_HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const SHORT_CODE_RE = /^[A-F0-9]{12}$/;
const STORE_PREFIX = "public-job-board/v2";
const JOB_STATUSES = new Set(["draft", "published", "paused", "closed", "expired"]);
const JOB_WORLDS = new Set(["public", "private"]);
const OWNER_CONFIRMED_PUBLIC_JOB_IDS = new Set(["JOB-20260928-3DE86201F471"]);
// Owner correction for the public copy on the supplied /j/F7CC26695601 page.
// This does not change its world, confidentiality, original brief or status.
const OWNER_CONFIRMED_COPY_CLEANUP_JOB_ID = "JOB-20261214-F7CC26695601";
const OWNER_DECISIONS = new Set(["approve", "request_more_information", "reject", "bind_to_existing_model", "create_new_model_review"]);
const GENDERS = new Set(["male", "gay", "bisexual", "self_described", "unspecified"]);
const CUSTOMER_SCOPES = new Set(["men", "women", "both"]);
const CUSTOMER_GENDERS = new Set(["male", "female", "couple", "mixed", "unspecified"]);
const IMAGE_TYPES = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_MEDIA = 12;
const DIRECT_CONTACT_MAX_ATTACHMENTS = 5;
const DIRECT_CONTACT_MAX_BYTES = 25 * 1024 * 1024;
const DIRECT_CONTACT_ATTACHMENT_REF = /^DCA-[a-f0-9]{32}$/;
const VIEWER_EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const VIEWER_RECORD_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const VIEWER_ACTIONS = new Set(["restrict_private", "suspend_session", "ban_job_link", "unban"]);
const PUBLIC_VIEWER_EVENTS = new Set(["read_ping", "cta_click"]);
const MODEL_GATE_COOKIE = "mmd_pjb_model_v2";
const MODEL_HANDOFF_PARAM = "mmd_job_board_handoff";
const encoder = new TextEncoder();

export async function handlePublicJobBoardV2Request(request, env = {}) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);

  // Service-binding-only bridge; never reachable through a public hostname.
  if (url.hostname === "public-job-board.internal" && path.startsWith("/__internal/job-board/")) {
    try {
      requireStore(env);
      if (path === "/__internal/job-board/direct-contact-alert/claim") return await claimDirectContactAlert(request, env);
      if (path === "/__internal/job-board/curated-source-check") return await checkCuratedSources(request, env);
      if (path === "/__internal/job-board/curated-finalize") return await handleCuratedFinalization(request, env, curatedApi(env));
      if (path === "/__internal/job-board/telegram/consume") return await handleJobBoardTelegramConsume(request, env);
      return await handleBroadcastOwnerBridge(request, env, {
        createJobRecord, ownerJobView, getJson, putJson, jobKey, shortJobKey,
        reserveShortCode, applyOwnerConfirmedJobCorrections, listApplications, withCuratedApplication,
      });
    } catch (error) {
      return json({ ok: false, error: safeCode(error), outcome: "uncertain" }, statusFor(error));
    }
  }

  if (SHORT_HOSTS.has(url.hostname) && (path === SHORT_PREFIX || path.startsWith(`${SHORT_PREFIX}/`))) {
    try {
      requireStore(env);
      return await handleJobShortLink(request, env, path);
    } catch (error) {
      return json({ ok: false, error: safeCode(error) }, statusFor(error));
    }
  }

  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  const locationRoute = /^\/public\/api\/jobs\/locations\/(\d{2})$/.exec(path);
  if (request.method === "GET" && locationRoute) return provinceDistrictsResponse(locationRoute[1]);

  try {
    requireStore(env);
    const rest = path.slice(PREFIX.length).replace(/^\/+/, "");
    const parts = rest ? rest.split("/").map(decodeURIComponent) : [];

    if (parts[0] === "internal") return await handleOwnerRoute(request, env, parts.slice(1));
    if (parts[0] === "curated") return await handleCuratedContinuation(request, env, curatedApi(env), parts);
    if (parts.length === 3 && parts[1] === "telegram") {
      if (!["start", "status"].includes(parts[2])) return json({ ok: false, error: "not_found" }, 404);
      if (!((request.method === "POST" && parts[2] === "start") || (request.method === "GET" && parts[2] === "status"))) {
        return json({ ok: false, error: "method_not_allowed" }, 405);
      }
      return await handleTelegramContact(request, env, parts[0]);
    }

    const gate = await enforceModelBoardGate(request, env, parts);
    if (gate instanceof Response) return gate;
    if (request.method === "GET" && parts.length === 0) return await renderBoard(request, env);
    if (request.method === "GET" && parts.length === 1 && parts[0] === "data") return json({ ok: true, jobs: await listPublicJobs(env) });
    if (request.method === "POST" && parts.length === 1 && parts[0] === "events") return await receiveViewerEvent(request, env);
    if (request.method === "GET" && parts.length === 1) return await renderJobDetail(request, env, parts[0]);
    if (request.method === "POST" && parts.length === 2 && parts[1] === "reveal") return await revealPrivateJob(request, env, parts[0]);
    if (request.method === "GET" && parts.length === 2 && parts[1] === "apply") return await renderApplication(request, env, parts[0]);
    if (request.method === "POST" && parts.length === 2 && parts[1] === "interest") return await createInterest(request, env, parts[0]);
    if (request.method === "POST" && parts.length === 2 && parts[1] === "direct-contact") return await submitDirectContact(request, env, parts[0]);
    if (request.method === "POST" && parts.length === 3 && parts[1] === "direct-contact" && parts[2] === "upload-grant") {
      return await createDirectContactUploadGrant(request, env, parts[0]);
    }
    if (request.method === "PUT" && parts.length === 4 && parts[1] === "direct-contact" && parts[2] === "uploads") {
      return await acceptDirectContactUpload(request, env, parts[0], parts[3]);
    }
    if (request.method === "POST" && parts.length === 4 && parts[1] === "applications" && parts[3] === "upload-grant") {
      return await createUploadGrant(request, env, parts[0], parts[2]);
    }
    if (request.method === "PUT" && parts.length === 5 && parts[1] === "applications" && parts[3] === "uploads") {
      return await acceptUpload(request, env, parts[0], parts[2], parts[4]);
    }
    if (request.method === "POST" && parts.length === 4 && parts[1] === "applications" && parts[3] === "submit") {
      return await submitApplication(request, env, parts[0], parts[2]);
    }
    return json({ ok: false, error: "not_found" }, 404);
  } catch (error) {
    return json({ ok: false, error: safeCode(error) }, statusFor(error));
  }
}

async function handleOwnerRoute(request, env, parts) {
  if (request.method === "POST" && parts.length === 1 && parts[0] === "session") {
    requireOwnerHeader(request, env);
    const exp = Math.floor(Date.now() / 1000) + 60 * 60;
    const ownerToken = await signToken(env, { typ: "owner", exp });
    return json({ ok: true, expires_at: new Date(exp * 1000).toISOString() }, 200, { "Set-Cookie": `mmd_pjb_owner=${encodeURIComponent(ownerToken)}; Path=${PREFIX}/internal; Max-Age=3600; HttpOnly; Secure; SameSite=Strict` });
  }
  await requireOwnerAccess(request, env);
  if (request.method === "GET" && parts.length === 0) return html(pageShell("จัดการ Public Job Board", ownerPage(), { owner: true }));
  if (request.method === "GET" && parts.length === 1 && parts[0] === "jobs") {
    return json({ ok: true, jobs: await listOwnerJobs(env) });
  }
  if (request.method === "POST" && parts.length === 1 && parts[0] === "jobs") {
    const input = await readJson(request);
    const job = createJobRecord(input);
    await persistNewJob(env, job);
    return json({ ok: true, job: ownerJobView(job) }, 201);
  }
  if (request.method === "GET" && parts.length === 3 && parts[0] === "jobs" && parts[2] === "candidates") {
    const job = await requireJob(env, parts[1], { publicOnly: false });
    const applications = await listApplications(env, job.id);
    return json({ ok: true, job: ownerJobView(job), candidates: applications.map(ownerApplicationView) });
  }
  if (request.method === "POST" && parts.length === 3 && parts[0] === "jobs" && parts[2] === "status") {
    const job = await requireJob(env, parts[1], { publicOnly: false });
    const input = await readJson(request);
    if (input.status !== undefined) {
      const status = token(input.status);
      if (!JOB_STATUSES.has(status)) throw httpError(400, "job_status_invalid");
      job.status = status;
    }
    if (input.world !== undefined) {
      const world = token(input.world);
      if (!JOB_WORLDS.has(world)) throw httpError(400, "job_world_invalid");
      job.public.world = world;
      if (world === "private") job.public.application_entry_mode = "my_model";
      if (world !== "private") job.public.budget_disclosure_approved = false;
    }
    if (typeof input.confidentiality === "boolean") {
      job.public.confidentiality = input.confidentiality;
    }
    if (typeof input.budget_disclosure_approved === "boolean") {
      job.public.budget_disclosure_approved = job.public.world === "private" && input.budget_disclosure_approved;
    }
    if (input.customer_gender !== undefined) {
      job.public.customer_gender = normalizeCustomerGender(input.customer_gender);
    }
    job.updated_at = new Date().toISOString();
    await putJson(env, jobKey(job.id), job);
    return json({ ok: true, job: ownerJobView(job) });
  }
  if (request.method === "POST" && parts.length === 5 && parts[0] === "jobs" && parts[2] === "candidates" && parts[4] === "decision") {
    return await decideApplication(request, env, parts[1], parts[3]);
  }
  if (request.method === "GET" && parts.length === 1 && parts[0] === "viewers") {
    return json({ ok: true, viewers: await listViewerSummaries(env) });
  }
  if (request.method === "GET" && parts.length === 1 && parts[0] === "handoffs") {
    const url = new URL(request.url);
    return json({
      ok: true,
      handoffs: await listModelHandoffReceipts(env, {
        modelRecordId: cleanRecordId(url.searchParams.get("model_record_id")),
        jobId: cleanId(url.searchParams.get("job_id")),
      }),
    });
  }
  if (request.method === "POST" && parts.length === 3 && parts[0] === "viewers" && parts[2] === "action") {
    return await updateViewerControl(request, env, parts[1]);
  }
  return json({ ok: false, error: "not_found" }, 404);
}

export function createJobRecord(input = {}, now = new Date()) {
  const brief = requiredMultiline(input.brief, "brief", 1000);
  const parsed = parsePublicJobBriefV2(brief);
  const status = token(input.status || "draft");
  if (!JOB_STATUSES.has(status)) throw httpError(400, "job_status_invalid");
  const id = cleanId(input.id) || makeRef("JOB", now);
  const mediaRequiredCount = boundedInt(input.media_requirements?.count ?? parsed.media_requirements.count, 1, MAX_MEDIA, 1);
  const confidentiality = Boolean(input.confidentiality ?? parsed.confidentiality);
  const requestedWorld = token(input.world || input.job_visibility || "public");
  const world = requestedWorld === "private" ? "private" : "public";
  const listingKind = input.listing_kind === "recruitment" ? "recruitment" : "job";
  const entryMode = resolveJobBoardEntryMode({ world, listing_kind: listingKind, application_entry_mode: input.application_entry_mode });
  return {
    schema: "mmd_public_job_board_v2.job",
    id,
    status,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    public: {
      listing_kind: listingKind,
      application_entry_mode: entryMode,
      title: clean(input.title || parsed.title, 160),
      listing_description: sanitizePublicText(input.listing_description || input.brief || parsed.deeper_interest_detail, 1000),
      category: token(input.category || parsed.category || "other"),
      duration: clean(input.duration || parsed.duration, 80),
      date: clean(input.date || parsed.date, 80),
      time: clean(input.time || parsed.time, 80),
      area: clean(input.area || parsed.area, 120),
      venue_name: clean(input.venue_name, 160),
      compensation: clean(input.compensation || parsed.compensation, 120),
      customer_count: boundedInt(input.customer_count ?? parsed.customer_count, 1, 200, 1),
      customer_gender: normalizeCustomerGender(input.customer_gender ?? parsed.customer_gender),
      safe_customer_description: sanitizePublicText(input.safe_customer_description || parsed.safe_customer_description, 500),
      required_appearance_profile: sanitizePublicText(input.required_appearance_profile || parsed.required_appearance_profile, 600),
      confidentiality,
      world,
      budget_disclosure_approved: world === "private" && input.budget_disclosure_approved === true,
      media_requirements: { count: mediaRequiredCount, kind: "current_solo_photos" },
    },
    protected: {
      source_brief: brief,
      deeper_interest_detail: sanitizePublicText(input.deeper_interest_detail || parsed.deeper_interest_detail, 1200),
      owner_note: clean(input.owner_note, 1200),
    },
    controls: {
      auto_bind: false,
      auto_rate: false,
      auto_book: false,
      auto_reply: false,
      public_gallery: false,
    },
  };
}

export function parsePublicJobBriefV2(value = "") {
  const lines = String(value).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const first = lines[0] || "งานที่เปิดรับ";
  const joined = lines.join("\n");
  const findLine = (pattern) => lines.find((line) => pattern.test(line)) || "";
  const durationLine = findLine(/(?:⏳|\bงาน\b).*?(\d+(?:\.\d+)?)\s*(?:ชม|ชั่วโมง)/i);
  const whenLine = findLine(/(?:🏡|\b(?:จ|อ|พ|พฤ|ศ|ส|อา)\.?\b).*?(?:\d{1,2}:\d{2})/i);
  const compensationLine = findLine(/(?:💰|บาท|ถึงตัว|ค่าตอบแทน)/i);
  const customerLine = findLine(/(?:👤|ลูกค้า\s*\d+)/i);
  const appearanceLine = findLine(/(?:ขอ|โปรไฟล์|นายแบบ|นักแสดง|หน้าตา|สูง|หุ่น)/i);
  const mediaLine = findLine(/(?:🍌|รูปเดี่ยว|รูปปัจจุบัน|\d+\s*รูป)/i);
  const durationMatch = durationLine.match(/(\d+(?:\.\d+)?)\s*(?:ชม|ชั่วโมง)/i);
  const timeMatch = whenLine.match(/(\d{1,2}:\d{2})/);
  const dateMatch = whenLine.match(/((?:จ|อ|พ|พฤ|ศ|ส|อา)\.?\s*\d{1,2}\s*[^\s,]*|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)/i);
  const areaMatch = whenLine.match(/(?:ย่าน|แถว|บริเวณ)\s*([^,·]+)/i);
  const customerMatch = customerLine.match(/ลูกค้า\s*(\d+)/i);
  const mediaMatch = mediaLine.match(/(\d+)\s*รูป/i);
  return {
    title: first.replace(/^งาน\s*/i, "").slice(0, 160) || "งานที่เปิดรับ",
    category: inferCategory(joined),
    duration: durationMatch ? `${durationMatch[1]} ชั่วโมง` : "",
    date: dateMatch?.[1] || "",
    time: timeMatch?.[1] || "",
    area: areaMatch?.[1]?.trim() || "",
    compensation: sanitizePublicText(compensationLine.replace(/^💰\s*/, ""), 120),
    customer_count: Number(customerMatch?.[1]) || 1,
    customer_gender: inferCustomerGender(joined),
    safe_customer_description: sanitizeCustomerDescription(customerLine),
    required_appearance_profile: sanitizePublicText(appearanceLine, 600),
    confidentiality: /🔐|ความลับ|confidential/i.test(joined),
    media_requirements: { count: boundedInt(Number(mediaMatch?.[1]) || 1, 1, MAX_MEDIA, 1), kind: "current_solo_photos" },
    deeper_interest_detail: sanitizePublicText(lines.slice(1).filter((line) => !/^💰/.test(line)).join("\n"), 1200),
  };
}

async function renderBoard(request, env) {
  const jobs = await listPublicJobs(env);
  const { token: anon, setCookie } = await ensureAnonymousSession(request, env);
  await recordViewerEvent(env, anon, { type: "board_open" });
  const cards = jobs.map(jobCard).join("");
  return html(pageShell("งานที่เปิดรับกับ MMD", `
    <main><section class="hero"><p class="eyebrow">CURATED · JOB BOARD</p><h1>โอกาสร่วมงานที่ตรงกับคุณ</h1><p>เลือกดูงาน Public และ Private อยู่ในกระดานเดียวกัน อ่านโจทย์แล้วฝากโปรไฟล์เมื่อสนใจ</p><p class="hero-note">รายละเอียดงาน Private เปิดเฉพาะด้านใน</p><a class="primary" href="#jobs">ดูงานที่เปิดรับ</a></section><section id="jobs" class="job-world"><p class="eyebrow">งานที่เปิดรับ · PUBLIC + PRIVATE</p><div class="grid">${cards || '<div class="empty">ตอนนี้ยังไม่มีงานที่เปิดรับครับ</div>'}</div></section></main>`), 200, { ...(setCookie ? { "Set-Cookie": setCookie } : {}), "x-mmd-anonymous-session": anon ? "ready" : "missing" });
}

async function renderJobDetail(request, env, jobId) {
  const job = await requireJob(env, jobId, { publicOnly: true });
  const { token: anon, setCookie } = await ensureAnonymousSession(request, env);
  await enforceViewerAccess(env, anon, job);
  const view = publicJobView(job, { detail: true });
  if (view.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon))) {
    await recordViewerEvent(env, anon, { type: "private_gate_open", job_id: job.id, world: "private" });
    return html(pageShell("งานลับ", `<main><a class="back" href="${PREFIX}">← งานทั้งหมด</a><article class="detail private-detail"><p class="eyebrow">PRIVATE JOB</p><h1>งาน Private</h1><p>รายละเอียดของงานนี้จะยังไม่แสดงบนหน้ารวมครับ</p><p>แตะต่อเมื่อคุณต้องการเปิดดูรายละเอียดของงานนี้</p><form method="post" action="${PREFIX}/${encodeURIComponent(job.id)}/reveal"><button class="primary" type="submit">เปิดรายละเอียดงานนี้</button></form></article></main>`, { world: "private" }), 200, setCookie ? { "Set-Cookie": setCookie } : {});
  }
  await recordViewerEvent(env, anon, { type: "brief_open", job_id: job.id, world: view.world });
  if (isTarTCasting(job)) {
    const gate = await modelBoardGateFromCookie(request, env);
    return renderCastingApplication(job, gate, setCookie);
  }
  const detail = `<article class="detail${view.world === "private" ? " private-detail" : ""}"><p class="eyebrow">${esc(view.world === "private" ? "SĪGIL · PRIVATE JOB" : "CURATED · " + categoryLabel(view.category))}</p><h1>${esc(view.title)}</h1><p>${view.listing_kind === "recruitment" ? "ฝากโปรไฟล์และเวลาที่พร้อมให้เราพิจารณา" : "อ่านโจทย์งานและเงื่อนไขก่อนส่งความสนใจ"}</p>${view.listing_description ? `<p>${esc(view.listing_description)}</p>` : ""}${detailRows(view)}<p>${esc(view.safe_customer_description)}</p><p>${esc(view.required_appearance_profile)}</p><a class="primary" data-interest-cta href="${PREFIX}/${encodeURIComponent(job.id)}/apply">${esc(JOB_INTEREST_CTA)}</a>${directContactMarkup(job.id)}</article>`;
  const content = view.world === "public" ? `<div class="job-detail-layout">${detail}${mmdAiInfoPanel()}</div>` : detail;
  return html(pageShell(view.title, `<main><a class="back" href="${PREFIX}">← งานทั้งหมด</a>${content}</main>${viewerSignalScript(job.id)}`, { world: view.world }), 200, setCookie ? { "Set-Cookie": setCookie } : {});
}

function mmdAiInfoPanel() {
  return `<aside class="mmd-ai-aside" aria-label="MMD × AI">
<details class="mmd-ai-info" data-mmd-ai-info>
  <summary><span class="mmd-ai-heading"><strong>MMD × AI</strong><span>ส่งโปรไฟล์ แล้วเราช่วยดูแลต่อ</span></span><span class="mmd-ai-toggle" aria-hidden="true"></span></summary>
  <div class="mmd-ai-copy">
    <p class="mmd-ai-intro">รูปแบบใหม่ที่ช่วยให้ลูกค้าเลือกโปรไฟล์ได้ง่ายขึ้น พร้อมให้ MMD ดูแลงานของคุณต่อ</p>
    <section data-mmd-ai-notifications><h2>แจ้งผลการคัดเลือก</h2><p>หลังส่งงาน ยืนยัน Telegram ไว้เป็นช่องทางรับแจ้งผลการคัดเลือก ทั้งได้รับเลือกและคืนคิว</p></section>
    <section><h2>ใช้โปรไฟล์เดิมดูงานต่อ</h2><p>หากเลือกให้เราช่วยดูงานต่อ เราจะใช้ข้อมูลและรูปที่เคยส่งไว้พิจารณางานที่เหมาะสม ผู้ที่มีโปรไฟล์ใน MY MODEL แล้ว อัปเดตรูปผ่านโปรไฟล์เดิมได้</p></section>
    <section><h2>ดูแลจนจบงาน</h2><p>MMD ช่วยประสานเงื่อนไข ค่าตอบแทน และการเงินตามข้อตกลงของงาน ให้คุณมีคนดูแลต่อเนื่องจนจบ</p></section>
  </div>
</details>
</aside><script data-mmd-ai-disclosure>(function(){const panel=document.querySelector('[data-mmd-ai-info]');if(!panel||typeof window.matchMedia!=='function')return;const desktop=window.matchMedia('(min-width:900px)');panel.open=desktop.matches;if(typeof desktop.addEventListener==='function')desktop.addEventListener('change',function(event){panel.open=event.matches})})();</script>`;
}

async function revealPrivateJob(request, env, jobId) {
  requireWriteOrigin(request, env);
  const job = await requireJob(env, jobId, { publicOnly: true });
  if (job.public.world !== "private") throw httpError(404, "private_job_not_found");
  const anon = await requireAnonymousSession(request, env);
  await enforceViewerAccess(env, anon.id, job);
  await recordViewerEvent(env, anon.id, { type: "private_reveal", job_id: job.id, world: "private" });
  const exp = Math.floor(Date.now() / 1000) + 30 * 60;
  const reveal = await signToken(env, { typ: "private_reveal", job_id: job.id, session_id: anon.id, exp });
  return new Response(null, { status: 303, headers: { location: `${PREFIX}/${encodeURIComponent(job.id)}`, "Set-Cookie": `${revealCookieName(job.id)}=${encodeURIComponent(reveal)}; Path=${PREFIX}/${encodeURIComponent(job.id)}; Max-Age=1800; HttpOnly; Secure; SameSite=Lax`, "cache-control": "no-store" } });
}

async function receiveViewerEvent(request, env) {
  requireWriteOrigin(request, env);
  const anon = await requireAnonymousSession(request, env);
  const input = await readJson(request);
  const type = token(input.type);
  if (!PUBLIC_VIEWER_EVENTS.has(type)) throw httpError(400, "viewer_event_invalid");
  const job = await requireJob(env, input.job_id, { publicOnly: true });
  await enforceViewerAccess(env, anon.id, job);
  if (job.public.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon.id))) throw httpError(403, "job_brief_not_opened");
  await recordViewerEvent(env, anon.id, { type, job_id: job.id, world: job.public.world, read_seconds: boundedInt(input.read_seconds, 0, 600, 0) });
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

// Short-form recommendations are a view of the stored count, not a migration.
// Historical jobs can contain 9–12 photos from the old owner composer.
function shortRecommendedPhotoCount(job) {
  const count = Number(job.public.media_requirements?.count);
  return Number.isInteger(count) && count >= 1 ? Math.min(8, count) : 8;
}

async function renderApplication(request, env, jobId) {
  const job = await requireJob(env, jobId, { publicOnly: false });
  if (!["published", "closed"].includes(job.status)) throw httpError(404, "job_not_open");
  if (job.public.world === "public" && resolveJobBoardEntryMode(job.public) === "direct" &&
      job.status === "published" && !(await readAnonymousSession(request, env))) return returnToJobDetail(job.id);
  const anon = await requireAnonymousSession(request, env);
  const gate = await modelBoardGateFromCookie(request, env);
  if (!gate && job.public.world !== "public") throw httpError(401, "model_login_required");
  await enforceViewerAccess(env, anon.id, job);
  if (job.public.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon.id))) throw httpError(403, "job_brief_not_opened");
  const submitted = await ownedSubmittedShortApplication(env, job.id, anon.id);
  if (submitted) {
    return html(pageShell("ส่งโปรไฟล์แล้ว", `<main><section class="detail jd-short" data-job-submitted><p class="eyebrow">${job.public.world === "private" ? "SĪGIL" : "CURATED"} · PROFILE</p><h1>ส่งโปรไฟล์แล้ว</h1><p>ได้รับข้อมูลสำหรับงานนี้แล้ว ไม่ต้องกรอกหรือส่งรูปซ้ำ</p>${jobBoardTelegramMarkup(submitted.application_ref)}</section></main>${jobBoardTelegramScript(job.id)}`, { world: job.public.world }));
  }
  if (job.status !== "published") throw httpError(404, "job_not_open");
  if (isTarTCasting(job)) return renderCastingApplication(job, gate);
  const form = shortFormMarkup(job.id, job.public.title, esc, { publicJob: job.public.world === "public", recommendedPhotoCount: shortRecommendedPhotoCount(job) });
  const content = gate ? form.replace('</form>', `</form><a class="back" href="https://www.mmdbkk.com/sigil/model/dashboard/photos?source=job_board&job_id=${encodeURIComponent(job.id)}">อัปเดตรูปปัจจุบัน →</a>`) : form;
  return html(pageShell(`สนใจงานนี้ · ${job.public.title}`, content.replace('<p class="eyebrow">Jobs:</p>', `<p class="eyebrow">${job.public.world === "private" ? "SĪGIL" : "CURATED"} · PROFILE</p>`) + shortFormScript(job.id), { world: job.public.world }));
}

async function ownedSubmittedShortApplication(env, jobId, anonymousId) {
  const dedupe = await getJson(env, dedupeKey(jobId, await sha256(`${jobId}:${anonymousId}`)));
  if (!cleanId(dedupe?.application_ref)) return null;
  const application = await getJson(env, applicationKey(jobId, dedupe.application_ref));
  return application?.schema === "mmd_public_job_board_v2.application" && application.job_id === jobId &&
    application.application_ref === dedupe.application_ref && application.form_version === SHORT_FORM_VERSION &&
    application.submission_status === "submitted" && application.application_kind !== "direct_contact" ? application : null;
}

async function handleTelegramContact(request, env, jobId) {
  if (request.method === "POST") {
    requireWriteOrigin(request, env);
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw httpError(403, "origin_not_allowed");
  }
  const anon = await requireAnonymousSession(request, env);
  const job = await requireJob(env, jobId, { publicOnly: false });
  if (!["published", "closed"].includes(job.status)) throw httpError(404, "job_not_open");
  const gate = await modelBoardGateFromCookie(request, env);
  if (!gate && job.public.world !== "public") throw httpError(401, "model_login_required");
  await enforceViewerAccess(env, anon.id, job);
  if (job.public.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon.id))) throw httpError(403, "job_brief_not_opened");
  const applicationRef = request.method === "POST" ? (await readJson(request.clone()))?.application_ref : new URL(request.url).searchParams.get("application_ref");
  if (typeof applicationRef !== "string" || !applicationRef || cleanId(applicationRef) !== applicationRef) throw httpError(400, "telegram_application_required");
  const { application } = await requireOwnedApplication(request, env, job.id, applicationRef);
  if (application.form_version !== SHORT_FORM_VERSION || application.application_kind === "direct_contact" || application.job_id !== job.id ||
      application.application_ref !== applicationRef || application.submission_status !== "submitted") throw httpError(409, "telegram_application_not_submitted");
  return handleJobBoardTelegramContact(request, env, { jobId: job.id, anonymousId: anon.id, applicationRef,
    ...(gate?.model_record_id ? { modelRecordId: gate.model_record_id } : {}) });
}

async function syncSubmittedTelegram(request, env, jobId, anonymousId, applicationRef) {
  try {
    const gate = await modelBoardGateFromCookie(request, env);
    await syncJobBoardTelegramContact(env, { jobId, anonymousId, applicationRef,
      ...(gate?.model_record_id ? { modelRecordId: gate.model_record_id } : {}) });
  } catch {
    // The submitted application stays successful; its contact can be checked
    // again later from the same signed session without sending the form twice.
  }
}

function renderCastingApplication(job, gate, setCookie) {
  const view = publicJobView(job, { detail: true });
  const detailCopy = [view.listing_description, view.required_appearance_profile, view.area && `พื้นที่ · ${view.area}`]
    .filter(Boolean)
    .map(value => `<p>${esc(value)}</p>`)
    .join("");
  const details = detailCopy
    ? `<details class="casting-details"><summary>รายละเอียดการรับสมัคร</summary>${detailCopy}</details>`
    : "";
  const form = shortFormMarkup(job.id, view.title, esc, { casting: true, castingDetails: details });
  const photoLink = gate
    ? `<a class="back" href="https://www.mmdbkk.com/sigil/model/dashboard/photos?source=job_board&amp;job_id=${encodeURIComponent(job.id)}">อัปเดตรูปปัจจุบัน →</a>`
    : "";
  return html(castingPage({
    cta: "#casting-form",
    inlineForm: true,
    content: form + photoLink + shortFormScript(job.id) + viewerSignalScript(job.id),
  }), 200, setCookie ? { "Set-Cookie": setCookie } : {});
}

// Every attachment step rechecks the same live gates as the inquiry itself.
async function requireDirectContactAccess(request, env, jobId) {
  requireWriteOrigin(request, env);
  const job = await requireJob(env, jobId, { publicOnly: true });
  if (isTarTCasting(job)) throw httpError(404, "direct_contact_unavailable");
  const anon = await requireAnonymousSession(request, env);
  const gate = await modelBoardGateFromCookie(request, env);
  if (!gate && job.public.world !== "public") throw httpError(401, "model_login_required");
  await enforceViewerAccess(env, anon.id, job);
  if (job.public.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon.id))) throw httpError(403, "job_brief_not_opened");
  const applicationRef = "APP-CONTACT-" + await sha256(`direct-contact:${job.id}:${anon.id}`);
  return { job, anon, gate, applicationRef };
}

async function requireUnsentDirectContact(env, jobId, applicationRef) {
  if (await getJson(env, applicationKey(jobId, applicationRef))) throw httpError(409, "direct_contact_already_submitted");
}

function directContactAttachmentName(value) {
  if (value != null && typeof value !== "string") throw httpError(400, "attachment_name_invalid");
  return clean(String(value || "attachment").replace(/[\\/]/g, "_").replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ""), 160).replace(/^\.+/, "_") || "attachment";
}

function directContactContentType(value) {
  const type = typeof value === "string" ? value.split(";", 1)[0].trim().toLowerCase() : "";
  return type.length <= 127 && /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(type) ? type : "application/octet-stream";
}

function directContactAttachmentKey(jobId, applicationRef, slot, ref) {
  return `${STORE_PREFIX}/private-media/${jobId}/${applicationRef}/${slot}-${ref}.bin`;
}

function directContactUploadKey(kind, jobId, applicationRef, ref) {
  return `${STORE_PREFIX}/direct-contact-${kind}/${jobId}/${applicationRef}/${ref}.json`;
}

async function createDirectContactUploadGrant(request, env, jobId) {
  const { job, applicationRef } = await requireDirectContactAccess(request, env, jobId);
  await requireUnsentDirectContact(env, job.id, applicationRef);
  const input = await readJson(request);
  const slot = boundedInt(input?.slot, 1, DIRECT_CONTACT_MAX_ATTACHMENTS);
  const size = boundedInt(input?.size, 1, DIRECT_CONTACT_MAX_BYTES);
  const contentType = directContactContentType(input?.content_type);
  const name = directContactAttachmentName(input?.name);
  const ref = "DCA-" + randomHex(16);
  const exp = Math.floor(Date.now() / 1000) + 10 * 60;
  const expiresAt = new Date(exp * 1000).toISOString();
  // The name stays in private storage, never in a signed URL or public response.
  await putJson(env, directContactUploadKey("grants", job.id, applicationRef, ref), {
    schema: "mmd_public_job_board_v2.direct_contact_upload_grant", job_id: job.id,
    application_ref: applicationRef, attachment_ref: ref, slot, name,
    content_type: contentType, size, expires_at: expiresAt,
  }, { onlyIfMissing: true });
  const tokenValue = await signToken(env, { typ: "direct_contact_upload", job_id: job.id, application_ref: applicationRef, attachment_ref: ref, slot, exp });
  return json({ ok: true, upload: {
    method: "PUT", url: `${PREFIX}/${encodeURIComponent(job.id)}/direct-contact/uploads/${slot}?token=${encodeURIComponent(tokenValue)}`,
    content_type: contentType, expires_at: expiresAt,
  } });
}

async function readDirectContactUploadBytes(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) throw httpError(400, "upload_grant_payload_mismatch");
  const chunks = []; let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel(); throw httpError(413, "attachment_payload_invalid"); }
    chunks.push(value);
  }
  if (total !== limit) throw httpError(400, "upload_grant_payload_mismatch");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function directContactStoredFileMatches(env, upload) {
  const object = typeof env.PUBLIC_ACCESS_EVIDENCE.head === "function"
    ? await env.PUBLIC_ACCESS_EVIDENCE.head(upload.key) : await env.PUBLIC_ACCESS_EVIDENCE.get(upload.key);
  return !!object && object.customMetadata?.sha256 === upload.sha256
    && object.customMetadata?.attachment_ref === upload.attachment_ref
    && Number(object.customMetadata?.bytes) === upload.bytes
    && (object.size === undefined || object.size === upload.bytes);
}

async function acceptDirectContactUpload(request, env, jobId, slotRaw) {
  const { job, applicationRef } = await requireDirectContactAccess(request, env, jobId);
  await requireUnsentDirectContact(env, job.id, applicationRef);
  const slot = boundedInt(slotRaw, 1, DIRECT_CONTACT_MAX_ATTACHMENTS);
  let grant;
  try { grant = await verifyToken(env, new URL(request.url).searchParams.get("token") || "", "direct_contact_upload"); }
  catch (error) { if (Number.isInteger(error?.status)) throw error; throw httpError(401, "signed_token_invalid"); }
  const ref = grant.attachment_ref;
  if (grant.job_id !== job.id || grant.application_ref !== applicationRef || Number(grant.slot) !== slot || !DIRECT_CONTACT_ATTACHMENT_REF.test(ref || "")) throw httpError(403, "upload_grant_scope_mismatch");
  const stored = await getJson(env, directContactUploadKey("grants", job.id, applicationRef, ref));
  if (stored?.schema !== "mmd_public_job_board_v2.direct_contact_upload_grant" || stored.job_id !== job.id || stored.application_ref !== applicationRef || stored.attachment_ref !== ref || stored.slot !== slot || Date.parse(stored.expires_at) !== Number(grant.exp) * 1000) throw httpError(403, "upload_grant_scope_mismatch");
  const limit = boundedInt(stored.size, 1, DIRECT_CONTACT_MAX_BYTES);
  if (directContactContentType(request.headers.get("content-type")) !== stored.content_type) throw httpError(400, "upload_grant_payload_mismatch");
  const bytes = await readDirectContactUploadBytes(request, limit);
  // A grant obtained before a job closes or an inquiry sends cannot bypass that change.
  await requireDirectContactAccess(request, env, job.id);
  await requireUnsentDirectContact(env, job.id, applicationRef);
  const digest = await sha256Bytes(bytes);
  const upload = {
    slot, kind: "attachment", attachment_ref: ref, name: stored.name,
    content_type: stored.content_type, bytes: bytes.byteLength, sha256: digest,
    key: directContactAttachmentKey(job.id, applicationRef, slot, ref),
  };
  const saved = await env.PUBLIC_ACCESS_EVIDENCE.put(upload.key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/octet-stream" },
    customMetadata: { schema: "mmd_public_job_board_v2.private_media", job_id: job.id, application_ref: applicationRef, attachment_ref: ref, slot: String(slot), sha256: digest, bytes: String(upload.bytes) },
  });
  if (saved === null && !(await directContactStoredFileMatches(env, upload))) throw httpError(409, "attachment_upload_conflict");
  const receiptKey = directContactUploadKey("attachments", job.id, applicationRef, ref);
  const receipt = {
    schema: "mmd_public_job_board_v2.direct_contact_attachment", job_id: job.id,
    application_ref: applicationRef, attachment_ref: ref, upload,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
  try { await putJson(env, receiptKey, receipt, { onlyIfMissing: true }); }
  catch (error) {
    if (error?.message !== "record_already_exists") throw error;
    const existing = await getJson(env, receiptKey);
    if (existing?.schema !== receipt.schema || existing.job_id !== job.id || existing.application_ref !== applicationRef || existing.attachment_ref !== ref || JSON.stringify(existing.upload) !== JSON.stringify(upload)) throw httpError(409, "attachment_upload_conflict");
  }
  return json({ ok: true, attachment_ref: ref, private: true });
}

async function resolveDirectContactAttachments(env, jobId, applicationRef, refs) {
  if (refs === undefined) return [];
  if (!Array.isArray(refs) || refs.length > DIRECT_CONTACT_MAX_ATTACHMENTS || refs.some(ref => typeof ref !== "string" || !DIRECT_CONTACT_ATTACHMENT_REF.test(ref)) || new Set(refs).size !== refs.length) throw httpError(400, "direct_contact_attachments_invalid");
  const uploads = [], slots = new Set();
  for (const ref of refs) {
    const receipt = await getJson(env, directContactUploadKey("attachments", jobId, applicationRef, ref));
    if (receipt?.schema !== "mmd_public_job_board_v2.direct_contact_attachment" || receipt.job_id !== jobId || receipt.application_ref !== applicationRef || receipt.attachment_ref !== ref) throw httpError(403, "direct_contact_attachment_unavailable");
    if (!Number.isFinite(Date.parse(receipt.expires_at)) || Date.parse(receipt.expires_at) <= Date.now()) throw httpError(410, "direct_contact_attachment_expired");
    const upload = receipt.upload;
    if (!upload || upload.kind !== "attachment" || upload.attachment_ref !== ref || !Number.isInteger(upload.slot) || upload.slot < 1 || upload.slot > DIRECT_CONTACT_MAX_ATTACHMENTS || slots.has(upload.slot) || upload.key !== directContactAttachmentKey(jobId, applicationRef, upload.slot, ref) || !Number.isInteger(upload.bytes) || upload.bytes < 1 || upload.bytes > DIRECT_CONTACT_MAX_BYTES || !/^[a-f0-9]{64}$/.test(upload.sha256 || "") || directContactAttachmentName(upload.name) !== upload.name || directContactContentType(upload.content_type) !== upload.content_type) throw httpError(400, "direct_contact_attachments_invalid");
    if (!(await directContactStoredFileMatches(env, upload))) throw httpError(409, "direct_contact_attachment_unavailable");
    slots.add(upload.slot);
    uploads.push(upload);
  }
  return uploads.sort((a, b) => a.slot - b.slot);
}

// A discreet inquiry is separate from a job application and does not grant profile-sharing consent.
async function submitDirectContact(request, env, jobId) {
  const { job, gate, applicationRef } = await requireDirectContactAccess(request, env, jobId);
  const input = await readJson(request);
  if (input?.contact_requested !== true) throw httpError(400, "direct_contact_confirmation_required");
  for (const field of ["nickname", "line_id", "phone", "message"]) if (input[field] != null && typeof input[field] !== "string") throw httpError(400, "direct_contact_fields_invalid");
  const nickname = clean(input.nickname, 80), lineId = clean(input.line_id, 120), phone = clean(input.phone, 40), message = cleanMultiline(input.message, 1000);
  if (!nickname || (!lineId && !phone) || !message) throw httpError(400, "direct_contact_fields_required");
  // Separate deterministic reference: retries cannot duplicate or overwrite a normal application.
  const key = applicationKey(job.id, applicationRef);
  const existing = await getJson(env, key);
  if (existing) {
    if (existing.schema !== "mmd_public_job_board_v2.application" || existing.job_id !== job.id || existing.application_ref !== applicationRef || existing.application_kind !== "direct_contact") throw httpError(409, "direct_contact_conflict");
    return json({ ok: true, contact_ref: applicationRef, duplicate: true }, 200);
  }
  const uploads = await resolveDirectContactAttachments(env, job.id, applicationRef, input.attachments);
  const now = new Date().toISOString();
  const record = {
    schema: "mmd_public_job_board_v2.application", application_ref: applicationRef, job_id: job.id,
    application_kind: "direct_contact", created_at: now, updated_at: now, submission_status: "submitted",
    workflow_status: "direct_contact_pending_owner", media_status: uploads.length ? "media_received" : "not_requested", owner_decision: null,
    owner_notification: { state: "pending", channel: "telegram" },
    identity: { identity_class: gate ? "VERIFIED_LINE_MODEL" : "UNVERIFIED_CANDIDATE", verified_model_record_id: gate?.model_record_id || null, claim: null },
    applicant: { nickname, line_id: lineId, phone, direct_contact_message: message, contact_requested: true, share_profile_consent: false },
    uploads, controls: { auto_bind: false, auto_rate: false, auto_book: false, auto_reply: false },
  };
  try { await putJson(env, key, record, { onlyIfMissing: true }); }
  catch (error) {
    if (error?.message !== "record_already_exists") throw error;
    const existing = await getJson(env, key);
    if (existing?.schema !== record.schema || existing.job_id !== job.id || existing.application_ref !== applicationRef || existing.application_kind !== "direct_contact") throw httpError(409, "direct_contact_conflict");
    return json({ ok: true, contact_ref: applicationRef, duplicate: true }, 200);
  }
  // Intake is authoritative: a notification error never rolls back a saved inquiry.
  record.owner_notification = await notifyDirectContactOwner(env, job.id, applicationRef);
  try { await putJson(env, key, record); }
  catch { console.warn("direct_contact_notification_receipt_write_failed"); }
  return json({ ok: true, contact_ref: applicationRef, duplicate: false }, 201);
}

async function notifyDirectContactOwner(env, jobId, contactRef) {
  let state = "not_configured";
  if (env.MODEL_AUTH?.fetch) {
    try {
      const response = await env.MODEL_AUTH.fetch(new Request("https://model-auth.internal/__internal/job-board/direct-contact-alert", {
        method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "public-access-worker" },
        body: JSON.stringify({ job_id: jobId, contact_ref: contactRef }), signal: AbortSignal.timeout(15000),
      }));
      const result = await response.json().catch(() => null);
      state = response.ok && result?.ok === true && result.delivery === "sent" ? "sent"
        : ["not_configured", "not_sent"].includes(result?.delivery) ? result.delivery : "unconfirmed";
    } catch { state = "unconfirmed"; }
  }
  return { channel: "telegram", state, checked_at: new Date().toISOString() };
}

// The existing Admin Worker service binding verifies and atomically claims a
// persisted inquiry before dispatch. No message or applicant PII crosses this RPC.
async function claimDirectContactAlert(request, env) {
  if (request.method !== "POST" || request.headers.get("x-mmd-service-caller") !== "admin-worker") throw httpError(403, "service_auth_required");
  const input = await readJson(request);
  const jobId = cleanId(input?.job_id), ref = input?.contact_ref;
  if (!jobId || jobId !== input.job_id || typeof ref !== "string" || !/^APP-CONTACT-[a-f0-9]{64}$/.test(ref)) throw httpError(400, "invalid_contact_ref");
  const row = await getJson(env, applicationKey(jobId, ref));
  if (row?.schema !== "mmd_public_job_board_v2.application" || row.job_id !== jobId || row.application_ref !== ref || row.application_kind !== "direct_contact" || row.submission_status !== "submitted") throw httpError(404, "direct_contact_not_found");
  if (row.owner_notification?.state !== "pending") throw httpError(409, "notification_already_claimed");
  await putJson(env, `${STORE_PREFIX}/direct-contact-alert-claims/${jobId}/${ref}.json`, {
    schema: "mmd_public_job_board_v2.direct_contact_alert_claim", job_id: jobId, contact_ref: ref,
    claimed_at: new Date().toISOString(),
  }, { onlyIfMissing: true });
  return json({ ok: true, job_id: jobId, contact_ref: ref });
}


async function checkCuratedSources(request, env) {
  if (request.method !== "POST" || request.headers.get("x-mmd-service-caller") !== "partner-shortlist-worker") throw httpError(403, "service_auth_required");
  const input = await readJson(request);
  if (input?.audience !== "public" || !Array.isArray(input.candidates) || !input.candidates.length || input.candidates.length > 12) throw httpError(400, "invalid_curated_scope");
  const reviewed = new Set(["candidate_pending_owner","owner_approved","bound_after_owner_review","new_candidate"]);
  let count = 0;
  for (const item of input.candidates) {
    const jobId = cleanId(item?.job_id), ref = cleanId(item?.application_ref);
    if (!jobId || !ref || jobId !== item.job_id || ref !== item.application_ref || !Array.isArray(item.photos) || !item.photos.length || item.photos.length > 4) throw httpError(400, "invalid_curated_scope");
    count += item.photos.length;
    if (count > 20) throw httpError(400, "invalid_curated_scope");
    const rawJob = await getJson(env, jobKey(jobId));
    const job = applyOwnerConfirmedJobCorrections(rawJob);
    const row = await getJson(env, applicationKey(jobId, ref));
    if (job?.schema !== "mmd_public_job_board_v2.job" || job.id !== jobId || job.public?.world !== "public" || job.public?.listing_kind !== "recruitment" || !["published","closed"].includes(job.status) ||
        row?.schema !== "mmd_public_job_board_v2.application" || row.job_id !== jobId || row.application_ref !== ref || row.application_kind === "direct_contact" ||
        row.submission_status !== "submitted" || !reviewed.has(row.workflow_status) || row.applicant?.share_profile_consent !== true) throw httpError(409, "curated_source_review_required");
    const used = new Set();
    for (const photo of item.photos) {
      if (!Number.isInteger(photo?.slot) || photo.slot < 1 || photo.slot > 8 || used.has(photo.slot) || !/^[a-f0-9]{64}$/.test(photo.sha256 || "")) throw httpError(400, "invalid_curated_scope");
      used.add(photo.slot);
      const u = row.uploads?.find(x => x.slot === photo.slot);
      if (!u || u.sha256 !== photo.sha256 || !["image/jpeg","image/png","image/webp"].includes(u.content_type)) throw httpError(409, "curated_source_review_required");
    }
  }
  return json({ok:true});
}

async function createInterest(request, env, jobId) {
  requireWriteOrigin(request, env);
  const job = await requireJob(env, jobId, { publicOnly: true });
  const input = await readJson(request);
  const anon = await requireAnonymousSession(request, env);
  const gate = await modelBoardGateFromCookie(request, env);
  const fastLane = input.fast_lane === true;
  if (!gate && (job.public.world !== "public" || input.form_version !== SHORT_FORM_VERSION || fastLane)) throw httpError(401, "model_login_required");
  await enforceViewerAccess(env, anon.id, job);
  if (job.public.world === "private" && !(await hasPrivateReveal(request, env, job.id, anon.id))) throw httpError(403, "job_brief_not_opened");
  const actorHash = await sha256(fastLane ? `${job.id}:${gate.model_record_id}` : `${job.id}:${anon.id}`);
  const dedupe = await getJson(env, dedupeKey(job.id, actorHash));
  if (dedupe?.application_ref) {
    if (input.form_version === SHORT_FORM_VERSION && !fastLane) {
      const existing = await requireApplication(env, job.id, dedupe.application_ref);
      if (existing.form_version === SHORT_FORM_VERSION && existing.submission_status === "draft") return json({ ok: true, application_ref: existing.application_ref, resumed: true }, 200);
    }
    throw httpError(409, "job_interest_already_exists");
  }

  const applicationRef = makeRef("APP");
  const now = new Date().toISOString();
  const identity = fastLane
    ? {
        identity_class: "APPROVED_LINKED_MODEL",
        workflow_status: "linked_model_fast_lane",
        public_status: "received",
        verified_model_record_id: gate.model_record_id,
        claim: null,
      }
    : gate ? {
        identity_class: "VERIFIED_LINE_MODEL",
        workflow_status: "existing_model_unbound",
        public_status: "received",
        verified_model_record_id: gate.model_record_id,
        claim: clean(input.existing_model_claim, 160) || null,
      } : {
        identity_class: "UNVERIFIED_CANDIDATE",
        workflow_status: "new_candidate",
        public_status: "received",
        verified_model_record_id: null,
        claim: null,
      };
  const application = {
    schema: "mmd_public_job_board_v2.application",
    application_ref: applicationRef,
    job_id: job.id,
    created_at: now,
    updated_at: now,
    submission_status: fastLane ? "submitted" : "draft",
    identity,
    workflow_status: fastLane ? "candidate_pending_owner" : identity.workflow_status,
    owner_decision: null,
    applicant: fastLane ? { model_record_id: gate.model_record_id, fast_lane: true } : null,
    uploads: [],
    ...(input.form_version === SHORT_FORM_VERSION ? { form_version: SHORT_FORM_VERSION } : {}),
    ...(fastLane ? { media_status: "profile_on_file" } : {}),
    controls: { auto_bind: false, auto_rate: false, auto_book: false, auto_reply: false },
  };
  await putJson(env, applicationKey(job.id, applicationRef), application, { onlyIfMissing: true });
  try {
    await putJson(env, dedupeKey(job.id, actorHash), {
      application_ref: applicationRef,
      ...(fastLane ? { model_record_id: gate.model_record_id } : {}),
      created_at: now,
    }, { onlyIfMissing: true });
  } catch (error) {
    await env.PUBLIC_ACCESS_EVIDENCE.delete(applicationKey(job.id, applicationRef));
    throw error;
  }
  await recordViewerEvent(env, anon.id, { type: "interest_started", job_id: job.id, world: job.public.world, applied: true });
  if (fastLane) {
    return json({
      ok: true,
      application_ref: applicationRef,
      status: "ส่งความสนใจให้พี่เปอร์แล้ว",
      fast_lane: true,
      model_record_id: gate.model_record_id,
      auto_bound: false,
      auto_reply: false,
    }, 201);
  }
  return json({
    ok: true,
    application_ref: applicationRef,
    status: identity.public_status,
    media_required_count: input.form_version === SHORT_FORM_VERSION ? 1 : 0,
    media_recommended_count: input.form_version === SHORT_FORM_VERSION ? shortRecommendedPhotoCount(job) : job.public.media_requirements.count,
    interest_detail: gate && job.public.confidentiality ? job.protected.deeper_interest_detail : "",
  }, 201);
}

async function createUploadGrant(request, env, jobId, applicationRef) {
  requireWriteOrigin(request, env);
  const { application } = await requireOwnedApplication(request, env, jobId, applicationRef);
  const job = await requireJob(env, jobId, { publicOnly: true });
  const input = await readJson(request);
  if (application.submission_status === "submitted") throw httpError(409, "application_already_submitted");
  const short = application.form_version === SHORT_FORM_VERSION;
  const slot = boundedInt(input.slot, 1, short ? 10 : job.public.media_requirements.count);
  const contentType = clean(input.content_type, 80).toLowerCase();
  const size = boundedInt(input.size, 1, short ? SHORT_MEDIA_LIMIT : MAX_IMAGE_BYTES);
  if (short ? !shortMediaSlot(slot, contentType) : !IMAGE_TYPES.has(contentType)) throw httpError(415, "image_type_not_allowed");
  const exp = Math.floor(Date.now() / 1000) + 10 * 60;
  const tokenValue = await signToken(env, { typ: "upload", job_id: job.id, application_ref: applicationRef, slot, content_type: contentType, size, exp });
  return json({ ok: true, upload: { method: "PUT", url: `${PREFIX}/${encodeURIComponent(job.id)}/applications/${encodeURIComponent(applicationRef)}/uploads/${slot}?token=${encodeURIComponent(tokenValue)}`, expires_at: new Date(exp * 1000).toISOString() } });
}

async function acceptUpload(request, env, jobId, applicationRef, slotRaw) {
  requireWriteOrigin(request, env);
  await requireOwnedApplication(request, env, jobId, applicationRef);
  const slot = boundedInt(slotRaw, 1, MAX_MEDIA);
  const tokenValue = new URL(request.url).searchParams.get("token") || "";
  const grant = await verifyToken(env, tokenValue, "upload");
  if (grant.job_id !== jobId || grant.application_ref !== applicationRef || Number(grant.slot) !== slot) throw httpError(403, "upload_grant_scope_mismatch");
  const contentType = clean(request.headers.get("content-type"), 80).toLowerCase();
  const limit = Number(grant.size);
  if (!Number.isInteger(limit) || limit < 1 || limit > SHORT_MEDIA_LIMIT) throw httpError(413, "image_payload_invalid");
  const reader = request.body?.getReader();
  if (!reader) throw httpError(400, "upload_grant_payload_mismatch");
  const chunks = []; let total = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel(); throw httpError(413, "image_payload_invalid"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  if (contentType !== grant.content_type || bytes.byteLength !== Number(grant.size)) throw httpError(400, "upload_grant_payload_mismatch");
  const application = await requireApplication(env, jobId, applicationRef);
  if (application.submission_status === "submitted") throw httpError(409, "application_already_submitted");
  await requireJob(env, jobId, { publicOnly: true });
  const short = application.form_version === SHORT_FORM_VERSION;
  const slotMedia = short ? shortMediaSlot(slot, contentType) : null;
  if (bytes.byteLength < 1 || bytes.byteLength > (short ? SHORT_MEDIA_LIMIT : MAX_IMAGE_BYTES) || (short ? !slotMedia : !IMAGE_TYPES.has(contentType))) throw httpError(413, "image_payload_invalid");
  const digest = await sha256Bytes(bytes);
  const key = mediaKey(jobId, applicationRef, slot, short ? slotMedia.extension : IMAGE_TYPES.get(contentType));
  await env.PUBLIC_ACCESS_EVIDENCE.put(key, bytes, { httpMetadata: { contentType }, customMetadata: { schema: "mmd_public_job_board_v2.private_media", job_id: jobId, application_ref: applicationRef, slot: String(slot), sha256: digest } });
  application.uploads = [...application.uploads.filter((item) => Number(item.slot) !== slot), { slot, ...(short ? { kind: slotMedia.kind } : {}), key, content_type: contentType, bytes: bytes.byteLength, sha256: digest }].sort((a, b) => a.slot - b.slot);
  application.updated_at = new Date().toISOString();
  await putJson(env, applicationKey(jobId, applicationRef), application);
  return json({ ok: true, upload_ref: `${applicationRef}:${slot}`, private: true });
}

async function submitApplication(request, env, jobId, applicationRef) {
  requireWriteOrigin(request, env);
  const { application, anon } = await requireOwnedApplication(request, env, jobId, applicationRef);
  const job = await requireJob(env, jobId, { publicOnly: true });
  const input = await readJson(request);
  if (application.form_version === SHORT_FORM_VERSION) {
    if (input.form_version !== SHORT_FORM_VERSION) throw httpError(400, "form_version_mismatch");
    const result = shortProfile(input);
    if (result.error) throw httpError(400, result.error);
    if (!application.uploads.some(item => Number(item.slot) >= 1 && Number(item.slot) <= 8)) throw httpError(400, "current_photo_required");
    if (application.uploads.length > 10 || application.uploads.some(item => !shortMediaSlot(Number(item.slot), item.content_type))) throw httpError(400, "media_count_exceeded");
    if (application.submission_status !== "submitted") {
      application.applicant = result.profile;
      application.media_status = "media_received";
      application.workflow_status = "candidate_pending_owner";
      application.submission_status = "submitted";
      application.updated_at = new Date().toISOString();
      await putJson(env, applicationKey(jobId, applicationRef), application);
    }
    await syncSubmittedTelegram(request, env, job.id, anon.id, applicationRef);
    return json({ ok: true, application_ref: applicationRef, status: "ได้รับข้อมูลสำหรับงานนี้แล้วครับ", media_status: application.media_status, auto_bound: false, auto_reply: false });
  }
  const gender = token(input.gender);
  const customerScope = token(input.customer_scope);
  if (!GENDERS.has(gender)) throw httpError(400, "gender_invalid");
  if (!CUSTOMER_SCOPES.has(customerScope)) throw httpError(400, "customer_scope_invalid");
  if (application.uploads.length > job.public.media_requirements.count) throw httpError(400, "media_count_exceeded");
  const lineId = clean(input.line_id, 120);
  const phone = clean(input.phone, 40);
  application.applicant = {
    nickname: required(input.nickname, "nickname", 80),
    line_id: lineId,
    phone,
    age: boundedInt(input.age, 18, 100),
    height_cm: boundedInt(input.height_cm, 120, 230),
    weight_kg: boundedInt(input.weight_kg, 35, 250),
    profile: cleanMultiline(input.profile, 1500),
    gender,
    gender_note: gender === "self_described" ? required(input.gender_note, "gender_note", 120) : clean(input.gender_note, 120),
    customer_scope: customerScope,
    work_scope: requiredMultiline(input.work_scope, "work_scope", 1500),
    unavailable_scope: requiredMultiline(input.unavailable_scope, "unavailable_scope", 1500),
    clothing_size: clean(input.clothing_size, 120),
  };
  application.media_status = application.uploads.length > 0 ? "media_received" : "needs_media";
  if (application.uploads.length === 0) application.workflow_status = "needs_media";
  application.submission_status = "submitted";
  application.updated_at = new Date().toISOString();
  await putJson(env, applicationKey(jobId, applicationRef), application);
  return json({
    ok: true,
    application_ref: applicationRef,
    status: application.media_status === "needs_media" ? "รับข้อมูลแล้ว · รอรูปเพิ่มเติม" : "ส่งให้พี่พิจารณาแล้ว",
    media_status: application.media_status,
    auto_bound: false,
    auto_reply: false,
  });
}

async function decideApplication(request, env, jobId, applicationRef) {
  await requireJob(env, jobId, { publicOnly: false });
  const application = await requireApplication(env, jobId, applicationRef);
  if (application.application_kind === "direct_contact") throw httpError(409, "direct_contact_not_application");
  if (application.submission_status !== "submitted") throw httpError(409, "application_not_submitted");
  const input = await readJson(request);
  const decision = token(input.decision);
  if (!OWNER_DECISIONS.has(decision)) throw httpError(400, "owner_decision_invalid");
  if (decision === "bind_to_existing_model") {
    const modelRecordId = cleanRecordId(input.model_record_id);
    if (!modelRecordId) throw httpError(400, "model_record_id_required");
    application.identity = { ...application.identity, verified_model_record_id: modelRecordId, binding_source: "owner_decision" };
    application.workflow_status = "bound_after_owner_review";
  } else if (decision === "approve") application.workflow_status = "owner_approved";
  else if (decision === "reject") application.workflow_status = "owner_rejected";
  else application.workflow_status = "identity_review_required";
  application.owner_decision = { decision, note: clean(input.note, 1200), decided_at: new Date().toISOString() };
  application.updated_at = application.owner_decision.decided_at;
  await putJson(env, applicationKey(jobId, applicationRef), application);
  return json({ ok: true, application: ownerApplicationView(application), side_effects: { model_created: false, booked: false, rated: false, customer_replied: false } });
}

async function resolveIdentity(request, env, input) {
  const claim = clean(input.existing_model_claim, 160);
  if (env.PUBLIC_JOB_IDENTITY_RESOLVER?.fetch) {
    try {
      const response = await env.PUBLIC_JOB_IDENTITY_RESOLVER.fetch("https://identity.internal/resolve-public-job-applicant", { method: "POST", headers: { "content-type": "application/json", "authorization": request.headers.get("authorization") || "", "x-line-id-token": request.headers.get("x-line-id-token") || "" }, body: JSON.stringify({ claim }) });
      const data = await response.json().catch(() => ({}));
      const modelRecordId = cleanRecordId(data.model_record_id);
      if (response.ok && data.verified === true && modelRecordId) return { identity_class: "VERIFIED_LINE_MODEL", workflow_status: "existing_model_unbound", public_status: "received", verified_model_record_id: modelRecordId, claim: claim || null };
    } catch { /* fail closed below */ }
  }
  if (claim) return { identity_class: "UNVERIFIED_CANDIDATE", workflow_status: "identity_review_required", public_status: "received", verified_model_record_id: null, claim };
  return { identity_class: "UNVERIFIED_CANDIDATE", workflow_status: "new_candidate", public_status: "received", verified_model_record_id: null, claim: null };
}

function applyOwnerConfirmedJobCorrections(job) {
  if (!job || job.schema !== "mmd_public_job_board_v2.job") return job;
  const id = String(job.id || "");
  if (!OWNER_CONFIRMED_PUBLIC_JOB_IDS.has(id) && id !== OWNER_CONFIRMED_COPY_CLEANUP_JOB_ID) return job;
  const corrected = structuredClone(job);
  if (OWNER_CONFIRMED_PUBLIC_JOB_IDS.has(id)) {
    corrected.public = { ...corrected.public, world: "public", confidentiality: true, budget_disclosure_approved: false };
  }
  if (id === OWNER_CONFIRMED_COPY_CLEANUP_JOB_ID && corrected.public) {
    for (const field of ["area", "listing_description"]) {
      if (typeof corrected.public[field] !== "string") continue;
      corrected.public[field] = corrected.public[field].split(/\r?\n/)
        .filter(line => line.trim() !== "ทดสอบ")
        .map(line => line.replace(/[ \t]*[·•|][ \t]*ทดสอบ[ \t]*$/u, "").trimEnd()).join("\n");
    }
  }
  return corrected;
}

async function listPublicJobs(env) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/jobs/`, limit: 200 });
  const rows = await Promise.all((listed.objects || []).map((item) => getJson(env, item.key)));
  return rows.map(applyOwnerConfirmedJobCorrections).filter(isOpenPublicJob).sort((a, b) => String(a.public.date || "9999").localeCompare(String(b.public.date || "9999"))).map(publicJobView);
}

async function listOwnerJobs(env) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/jobs/`, limit: 500 });
  const rows = await Promise.all((listed.objects || []).map((item) => getJson(env, item.key)));
  return rows.map(applyOwnerConfirmedJobCorrections).filter((job) => job?.schema === "mmd_public_job_board_v2.job").sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).map(ownerJobView);
}

function isOpenPublicJob(job) {
  return job?.schema === "mmd_public_job_board_v2.job" && job.status === "published";
}

async function listApplications(env, jobId) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/applications/${jobId}/`, limit: 500 });
  const rows = (await Promise.all((listed.objects || []).map((item) => getJson(env, item.key)))).filter(Boolean);
  return Promise.all(rows.map(async row => withJobBoardTelegramContact(env, await withCuratedApplication(env, row))));
}

function curatedApi(env) {
  return {
    readJson, signToken, verifyToken, requireWriteOrigin, normalizeJob: applyOwnerConfirmedJobCorrections,
    assertSources: candidates => checkCuratedSources(new Request("https://public-job-board.internal/__internal/job-board/curated-source-check", {
      method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
      body: JSON.stringify({audience: "public", candidates}),
    }), env),
    render: id => html(pageShell("Curated Application", curatedContinuationMarkup(id), {world: "public"})
      .replace("<head>", "<head>" + curatedContinuationBootstrap(id))),
  };
}

async function requireJob(env, jobId, { publicOnly }) {
  const stored = await getJson(env, jobKey(cleanId(jobId)));
  if (!stored || stored.schema !== "mmd_public_job_board_v2.job") throw httpError(404, "job_not_found");
  const job = applyOwnerConfirmedJobCorrections(stored);
  if (publicOnly && !isOpenPublicJob(job)) throw httpError(404, "job_not_open");
  return job;
}

async function requireApplication(env, jobId, applicationRef) {
  const application = await getJson(env, applicationKey(cleanId(jobId), cleanId(applicationRef)));
  if (!application || application.schema !== "mmd_public_job_board_v2.application") throw httpError(404, "application_not_found");
  return application;
}

async function requireOwnedApplication(request, env, jobId, applicationRef) {
  const anon = await requireAnonymousSession(request, env);
  const application = await requireApplication(env, jobId, applicationRef);
  const actorHash = await sha256(`${jobId}:${anon.id}`);
  const dedupe = await getJson(env, dedupeKey(jobId, actorHash));
  if (dedupe?.application_ref !== applicationRef) throw httpError(403, "application_owner_mismatch");
  return { application, anon };
}

function publicJobView(job, { detail = false } = {}) {
  const view = { id: job.id, status: job.status, ...structuredClone(job.public) };
  if (view.world === "private" && !view.budget_disclosure_approved) {
    const budget = view.compensation;
    view.compensation = "";
    for (const field of ["title", "listing_description", "safe_customer_description", "required_appearance_profile"]) {
      view[field] = String(view[field] || "").split("\n").filter(line => !/💰|ค่าตอบแทน|budget|\bTHB\b|฿|[0-9,]+\s*บาท/i.test(line)).join("\n");
      if (budget) view[field] = view[field].split(budget).join("");
    }
  }
  if (view.world === "private" && !detail) {
    // Private teaser exposes only owner-approved compensation. Sensitive job data is only
    // projected after the approved Model explicitly opens the job.
    view.title = "PRIVATE JOB";
    view.listing_description = "";
    view.category = "private";
    view.duration = "";
    view.date = "";
    view.time = "";
    view.area = "";
    view.venue_name = "";
    view.customer_count = null;
    view.customer_gender = "unspecified";
    view.safe_customer_description = "";
    view.required_appearance_profile = "";
  }
  return view;
}

function displayJobDuration(value) {
  const text = String(value ?? "").trim();
  return /^\d+(?:\.\d+)?$/.test(text) ? `${text} ชั่วโมง` : text;
}

function jobCard(job) {
  const meta = [job.date, displayJobDuration(job.duration), job.area].filter(Boolean).join(" · ") || "ดูรายละเอียดในบรีฟ";
  if (job.world === "private") {
    const budget = job.budget_disclosure_approved === true ? String(job.compensation || "").trim() : "";
    return `<article class="job private-card" data-job-id="${esc(job.id)}" data-job-status="${esc(job.status)}"><p class="eyebrow">PRIVATE JOB</p><h2>งาน Private</h2><p>รายละเอียดจะเปิดหลังจากคุณแตะเข้าดูงานนี้</p><a href="${PREFIX}/${encodeURIComponent(job.id)}">${budget ? `ดูงาน Private · ${esc(budget)}` : "แตะเพื่อดูรายละเอียด"}</a></article>`;
  }
  return `<article class="job" data-job-id="${esc(job.id)}" data-job-status="${esc(job.status)}"><p class="eyebrow">${job.listing_kind === "recruitment" ? "เปิดรับโมเดลใหม่ · รอจับคู่งาน" : "PUBLIC JOB"}</p><h2>${esc(job.title)}</h2><p>${esc(meta)}</p><p>${esc(job.required_appearance_profile)}</p><a href="${PREFIX}/${encodeURIComponent(job.id)}">${job.listing_kind === "recruitment" ? "ฝากโปรไฟล์กับเปอร์" : "ดูรายละเอียดงาน"}</a></article>`;
}

async function persistNewJob(env, job) {
  const reservation = await reserveShortCode(env, job.id);
  job.short_code = reservation.code;
  try {
    await putJson(env, jobKey(job.id), job, { onlyIfMissing: true });
  } catch (error) {
    if (reservation.created && typeof env.PUBLIC_ACCESS_EVIDENCE?.delete === "function") {
      await env.PUBLIC_ACCESS_EVIDENCE.delete(shortJobKey(reservation.code)).catch(() => {});
    }
    throw error;
  }
}

async function reserveShortCode(env, jobId) {
  const preferred = canonicalShortCode(jobId);
  const candidates = [preferred, ...await Promise.all([1, 2, 3, 4].map(async (n) => (await sha256(`short:${jobId}:${n}`)).slice(0, 12).toUpperCase()))].filter(Boolean);
  for (const code of candidates) {
    try {
      await putJson(env, shortJobKey(code), {
        schema: "mmd_public_job_board_v2.short",
        code,
        job_id: jobId,
        created_at: new Date().toISOString(),
      }, { onlyIfMissing: true });
      return { code, created: true };
    } catch (error) {
      if (String(error?.message || "") !== "record_already_exists") throw error;
      const existing = await getJson(env, shortJobKey(code));
      if (existing?.schema === "mmd_public_job_board_v2.short" && existing?.job_id === jobId) {
        return { code, created: false };
      }
    }
  }
  throw httpError(503, "job_short_link_unavailable");
}

async function handleJobShortLink(request, env, path) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }
  const rest = path.slice(SHORT_PREFIX.length).replace(/^\/+/, "");
  if (!rest || rest.includes("/")) return json({ ok: false, error: "short_link_not_found" }, 404);
  const code = normalizeShortCode(rest);
  if (!code) return json({ ok: false, error: "short_link_not_found" }, 404);

  let alias = await getJson(env, shortJobKey(code));
  if (!alias) {
    const legacyJob = await findLegacyJobByShortCode(env, code);
    if (!legacyJob) return json({ ok: false, error: "short_link_not_found" }, 404);
    alias = { schema: "mmd_public_job_board_v2.short", code, job_id: legacyJob.id };
    await putJson(env, shortJobKey(code), alias, { onlyIfMissing: true }).catch(() => {});
  }
  if (alias?.schema !== "mmd_public_job_board_v2.short" || !alias?.job_id) {
    return json({ ok: false, error: "short_link_not_found" }, 404);
  }

  const job = await requireJob(env, alias.job_id, { publicOnly: true });
  const location = resolveJobBoardEntryMode(job.public) === "direct"
    ? `https://sigil.mmdbkk.com${PREFIX}/${encodeURIComponent(job.id)}`
    : buildModelJobBoardMiniAppLink({ source: "line_model_group", job_id: job.id });
  const body = isTarTCasting(job)
    ? castingPage({ cta: location })
    : shortJobLandingHtml(job, location);
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow",
    "x-mmd-job-short-link": "v2",
  };
  return request.method === "HEAD"
    ? new Response(null, { status: 200, headers })
    : new Response(body, { status: 200, headers });
}

function shortJobLandingHtml(job, loginUrl) {
  const view = publicJobView(job, { detail: false });
  const privateJob = view.world === "private";
  const confidential = view.confidentiality === true;
  const label = privateJob ? "SĪGIL · PRIVATE JOB" : confidential ? "CURATED · CONFIDENTIAL" : view.listing_kind === "recruitment" ? "CURATED · OPEN CALL" : "CURATED · JOB BOARD";
  const title = privateJob ? "PRIVATE JOB" : (view.title || "งานที่เปิดรับ");
  const meta = privateJob ? "" : [view.date, view.time, displayJobDuration(view.duration), view.area].filter(Boolean).join(" · ");
  const compensation = privateJob ? "" : String(view.compensation || "").trim();
  const description = privateJob ? "งาน Private · รายละเอียดเปิดเฉพาะด้านใน" : ([meta, compensation].filter(Boolean).join(" · ") || "อ่านรายละเอียดงานและฝากโปรไฟล์เมื่อสนใจ");
  const ogImage = privateJob ? PRIVATE_JOB_OG_IMAGE : PUBLIC_JOB_OG_IMAGE;
  const ogImageAlt = privateJob ? "HYPE · Private Job" : "HYPE · New Job";
  const recruitment = view.listing_kind === "recruitment" && !privateJob;
  const directEntry = resolveJobBoardEntryMode(job.public) === "direct";
  const button = JOB_INTEREST_CTA;
  const brand = privateJob ? "SĪGIL" : "MMD";
  const facts = privateJob ? [] : [
    ["วันและเวลา", [view.date, view.time].filter(Boolean).join(" · ")],
    ["ระยะเวลา", displayJobDuration(view.duration)],
    ["เขต", view.area],
    ["ชื่อสถานที่", view.venue_name || "แจ้งภายหลัง"],
  ].filter(([, value]) => value);

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${brand}">
<meta property="og:title" content="${esc(brand + " · " + title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:secure_url" content="${esc(ogImage)}">
<meta property="og:image:type" content="${esc(privateJob ? "image/webp" : "image/png")}">
<meta property="og:image:alt" content="${esc(ogImageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(brand + " · " + title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<meta name="twitter:image:alt" content="${esc(ogImageAlt)}">
<title>${esc(title)} · ${brand}</title>
<style>${curatedJobStyles()}</style>
</head>
<body class="mmd-curated-job-board ${privateJob ? "is-private" : "is-public"}">
<main class="job-landing">
  <article class="landing-card" data-job-id="${esc(job.id)}">
    <header class="landing-cover">${jobBoardBrand(privateJob ? "private" : "public")}${curatedJobGraphic()}</header>
    <div class="landing-body">
      <p class="eyebrow">${esc(label)}</p>
      <h1>${esc(title)}</h1>
      ${facts.length ? `<dl class="landing-facts">${facts.map(([name, value]) => `<div${name === "ชื่อสถานที่" ? ' class="venue-fact"' : ""}><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>` : ""}
      ${compensation ? `<div class="compensation"><span>ค่าตอบแทน (ถึงตัว)</span><strong>${esc(compensation)}</strong></div>` : ""}
      <p class="landing-note">${privateJob ? "รายละเอียดงานเปิดเฉพาะด้านใน" : recruitment ? "ส่งโปรไฟล์และเวลาที่พร้อม เพื่อให้เราตรวจและจับคู่งาน" : "อ่านรายละเอียดและเงื่อนไขก่อนส่งความสนใจ"}</p>
      <a href="${esc(loginUrl)}">${esc(button)} <span aria-hidden="true">→</span></a>
      <small>กรุณาอ่านรายละเอียดงานก่อนส่งงานและฝากโปรไฟล์</small>
    </div>
  </article>
</main>
<script data-mmd-job-miniapp-handoff="v1">
(function(){
  if (${JSON.stringify(directEntry)}) return;
  var target=${JSON.stringify(loginUrl)};
  window.setTimeout(function(){
    window.location.replace(target);
  },60);
})();
</script>
</body>
</html>`;
}

async function findLegacyJobByShortCode(env, code) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/jobs/`, limit: 1000 });
  const suffix = `-${code}.JSON`;
  const matches = (listed.objects || []).filter((item) => String(item.key || "").toUpperCase().endsWith(suffix));
  if (matches.length !== 1) return null;
  const job = await getJson(env, matches[0].key);
  if (!isOpenPublicJob(job) || canonicalShortCode(job.id) !== code) return null;
  return job;
}

function normalizeShortCode(value) {
  const code = String(value || "").trim().toUpperCase();
  return SHORT_CODE_RE.test(code) ? code : "";
}

function canonicalShortCode(jobId) {
  const match = /^JOB-\d{8}-([A-F0-9]{12})$/i.exec(String(jobId || "").trim());
  return match ? match[1].toUpperCase() : "";
}

function makeShortCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function ownerJobView(job) {
  const view = structuredClone(job);
  view.public.application_entry_mode = resolveJobBoardEntryMode(view.public);
  const code = normalizeShortCode(job.short_code) || canonicalShortCode(job.id);
  view.broadcast_url = code
    ? `https://mmdbkk.com/j/${code}`
    : buildModelJobBoardBroadcastLink({
        source: "line_model_group",
        job_id: job.id,
      });
  return view;
}

function ownerApplicationView(application) {
  return structuredClone(application);
}

async function hasPrivateReveal(request, env, jobId, sessionId) {
  const raw = cookieValue(request.headers.get("cookie") || "", revealCookieName(jobId));
  if (!raw) return false;
  try {
    const payload = await verifyToken(env, raw, "private_reveal");
    return payload.job_id === jobId && payload.session_id === sessionId;
  } catch { return false; }
}

function revealCookieName(jobId) {
  return `mmd_pjb_open_${String(jobId).replace(/[^A-Za-z0-9_]/g, "_")}`;
}

async function viewerRef(sessionId) {
  return sha256(`mmd-public-job-board-v2:${sessionId}`);
}

async function recordViewerEvent(env, sessionId, event) {
  if (!sessionId) return null;
  const ref = await viewerRef(sessionId);
  const key = viewerKey(ref);
  const now = Date.now();
  const previous = await getJson(env, key);
  const events = (previous?.events || []).filter((item) => Date.parse(item.at) >= now - VIEWER_EVENT_RETENTION_MS);
  events.push({ type: token(event.type), job_id: cleanId(event.job_id) || null, world: event.world === "private" ? "private" : event.world === "public" ? "public" : null, applied: event.applied === true, read_seconds: Number.isInteger(event.read_seconds) ? Math.min(600, Math.max(0, event.read_seconds)) : null, at: new Date(now).toISOString() });
  const visits = events.filter((item) => ["private_gate_open", "private_reveal", "brief_open"].includes(item.type));
  const applied = events.some((item) => item.applied === true);
  const sameJobVisits = Math.max(0, ...[...new Set(visits.map((item) => item.job_id).filter(Boolean))].map((jobId) => visits.filter((item) => item.job_id === jobId).length));
  const recentHour = events.filter((item) => Date.parse(item.at) >= now - 60 * 60 * 1000);
  const privateJobs = new Set(recentHour.filter((item) => item.type === "private_reveal").map((item) => item.job_id).filter(Boolean));
  const denied = recentHour.filter((item) => item.type === "access_denied").length;
  const alertLevel = denied >= 3 ? "HIGH_RISK" : privateJobs.size >= 3 && !applied ? "SUSPICIOUS" : sameJobVisits >= 3 ? "WATCH" : "NONE";
  const viewerStatus = applied ? "applied" : visits.length > 0 ? "interested_not_applied" : events.length > 1 ? "returning_viewer" : "silent_viewer";
  const record = {
    schema: "mmd_public_job_board_v2.viewer_summary",
    viewer_ref: ref,
    display_label: `Viewer #${ref.slice(-4).toUpperCase()}`,
    viewer_status: viewerStatus,
    alert_level: alertLevel,
    first_seen_at: previous?.first_seen_at || new Date(now).toISOString(),
    last_seen_at: new Date(now).toISOString(),
    expires_at: new Date(now + VIEWER_RECORD_RETENTION_MS).toISOString(),
    controls: previous?.controls || { private_restricted: false, suspended_until: null, blocked_job_ids: [] },
    events: events.slice(-100),
  };
  await putJson(env, key, record);
  if (["SUSPICIOUS", "HIGH_RISK"].includes(alertLevel) && previous?.alert_level !== alertLevel) await sendOwnerViewerAlert(env, record);
  return record;
}

async function sendOwnerViewerAlert(env, record) {
  if (!env.PUBLIC_JOB_OWNER_ALERTS?.fetch) return;
  try {
    await env.PUBLIC_JOB_OWNER_ALERTS.fetch("https://owner-alerts.internal/public-job-viewer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ viewer_ref: record.viewer_ref, display_label: record.display_label, alert_level: record.alert_level, viewer_status: record.viewer_status, last_seen_at: record.last_seen_at }) });
  } catch { /* alert delivery must not expose or break the public flow */ }
}

async function enforceViewerAccess(env, sessionId, job) {
  const ref = await viewerRef(sessionId);
  const record = await getJson(env, viewerKey(ref));
  if (!record) return;
  const suspended = record.controls?.suspended_until && Date.parse(record.controls.suspended_until) > Date.now();
  const blocked = (record.controls?.blocked_job_ids || []).includes(job.id);
  const privateRestricted = job.public.world === "private" && record.controls?.private_restricted === true;
  if (suspended || blocked || privateRestricted) {
    await recordViewerEvent(env, sessionId, { type: "access_denied", job_id: job.id, world: job.public.world });
    throw httpError(404, "job_unavailable");
  }
}

async function listViewerSummaries(env) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/viewers/`, limit: 500 });
  const now = Date.now();
  const rows = await Promise.all((listed.objects || []).map((item) => getJson(env, item.key)));
  return rows.filter((row) => row?.schema === "mmd_public_job_board_v2.viewer_summary" && Date.parse(row.expires_at) > now).sort((a, b) => String(b.last_seen_at).localeCompare(String(a.last_seen_at))).map((row) => structuredClone(row));
}

async function recordModelHandoffReceipt(env, { modelRecordId, jobId = "", targetPath = "" } = {}) {
  const model = cleanRecordId(modelRecordId);
  if (!model) throw httpError(400, "model_record_id_invalid");
  const canonicalJobId = cleanId(jobId);
  const verifiedAt = new Date().toISOString();
  const digest = await sha256(`model-job-handoff:${model}:${canonicalJobId || "board"}:${verifiedAt}:${crypto.randomUUID()}`);
  const receiptRef = `handoff_${digest.slice(0, 24)}`;
  const record = {
    schema: "mmd_public_job_board_v2.model_handoff_receipt",
    receipt_ref: receiptRef,
    model_record_id: model,
    job_id: canonicalJobId || null,
    target_path: clean(targetPath, 220) || PREFIX,
    verified_at: verifiedAt,
    source: "validated_model_handoff",
  };
  await putJson(env, handoffReceiptKey(receiptRef), record, { onlyIfMissing: true });
  return record;
}

async function listModelHandoffReceipts(env, { modelRecordId = "", jobId = "" } = {}) {
  const listed = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${STORE_PREFIX}/handoffs/`, limit: 500 });
  const rows = await Promise.all((listed.objects || []).map((item) => getJson(env, item.key)));
  return rows
    .filter((row) => row?.schema === "mmd_public_job_board_v2.model_handoff_receipt")
    .filter((row) => !modelRecordId || row.model_record_id === modelRecordId)
    .filter((row) => !jobId || row.job_id === jobId)
    .sort((a, b) => String(b.verified_at).localeCompare(String(a.verified_at)))
    .slice(0, 100)
    .map((row) => structuredClone(row));
}

async function mirrorModelHandoffAccessLog(env, receipt) {
  const apiKey = clean(env.AIRTABLE_API_KEY, 1000);
  const baseId = clean(env.AIRTABLE_BASE_ID, 80);
  if (!apiKey || !baseId || !receipt?.receipt_ref) return false;

  const table = clean(env.AIRTABLE_TABLE_ACCESS_LOG || "System — Access Log", 160);
  const endpoint = `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`;
  const fields = {
    "Event ID": receipt.receipt_ref,
    Action: "model_job_board_handoff_validated",
    Target: receipt.job_id || "public_job_board",
    Result: "success",
    "Created At (ISO)": receipt.verified_at,
    "Source Ref": `model-job-board:${receipt.receipt_ref}`,
    Actor: "public_access_worker",
    "Identity Ref": receipt.model_record_id,
  };
  const http = env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP : { fetch: globalThis.fetch.bind(globalThis) };
  const response = await http.fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ fields, typecast: false }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw httpError(502, `handoff_access_log_${response.status}_${body.slice(0, 80)}`);
  }
  return true;
}

async function updateViewerControl(request, env, ref) {
  if (!/^[a-f0-9]{64}$/.test(ref)) throw httpError(400, "viewer_ref_invalid");
  const record = await getJson(env, viewerKey(ref));
  if (!record) throw httpError(404, "viewer_not_found");
  const input = await readJson(request);
  const action = token(input.action);
  if (!VIEWER_ACTIONS.has(action)) throw httpError(400, "viewer_action_invalid");
  const controls = record.controls || { private_restricted: false, suspended_until: null, blocked_job_ids: [] };
  if (action === "restrict_private") controls.private_restricted = true;
  if (action === "suspend_session") controls.suspended_until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  if (action === "ban_job_link") {
    const jobId = cleanId(input.job_id);
    if (!jobId) throw httpError(400, "job_id_required");
    controls.blocked_job_ids = [...new Set([...(controls.blocked_job_ids || []), jobId])];
  }
  if (action === "unban") {
    const jobId = cleanId(input.job_id);
    controls.private_restricted = false;
    controls.suspended_until = null;
    controls.blocked_job_ids = jobId ? (controls.blocked_job_ids || []).filter((id) => id !== jobId) : [];
  }
  record.controls = controls;
  record.owner_action = { action, job_id: cleanId(input.job_id) || null, at: new Date().toISOString() };
  await putJson(env, viewerKey(ref), record);
  return json({ ok: true, viewer: record });
}

function detailRows(view) {
  const rows = [["เวลา", [view.date, view.time].filter(Boolean).join(" · ")], ["ระยะเวลา", displayJobDuration(view.duration)], ["เขต", view.area], ["ชื่อสถานที่", view.venue_name || "แจ้งภายหลัง"], ["ค่าตอบแทน (ถึงตัว)", view.compensation], ["จำนวนลูกค้า", view.customer_count ? `${view.customer_count} ท่าน` : ""]].filter(([, value]) => value);
  return `<dl>${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`;
}

function pageShell(title, body, { world = "public", owner = false } = {}) {
  // The existing owner console retains its own surface and behavior. Public
  // pages use a scoped body so the generic full-screen hero override cannot
  // replace the compact Curated layout or change its contrast.
  if (owner) return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>${esc(title)} · MMD</title><style>${styles()}</style></head><body>${body}</body></html>`;
  const privatePage = world === "private";
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><link rel="icon" href="data:,"><title>${esc(title)} · ${privatePage ? "SĪGIL" : "MMD"}</title><style>${curatedJobStyles()}</style></head><body class="mmd-curated-job-board ${privatePage ? "is-private" : "is-public"}"><header class="board-header"><div class="board-width">${jobBoardBrand(world)}${curatedJobGraphic()}</div></header>${body}</body></html>`;
}

function jobBoardBrand(world) {
  const privatePage = world === "private";
  return `<div class="brand-lockup">${privatePage ? '<span class="sigil-wordmark">SĪGIL</span>' : `<img src="${esc(MMD_2027_LOGO)}" width="118" height="44" alt="MMD Privé">`}<span class="brand-caption">${privatePage ? "PRIVATE" : "CURATED"}<br>JOB BOARD</span></div>`;
}

function curatedJobGraphic() {
  return '<svg class="curated-job-mark" viewBox="0 0 120 90" fill="none" aria-hidden="true" focusable="false"><rect x="18" y="22" width="55" height="55" rx="10" stroke="currentColor" stroke-width="1"/><rect x="47" y="10" width="55" height="55" rx="10" stroke="currentColor" stroke-width="1"/><path d="M18 49H102M59 10V77" stroke="currentColor" stroke-width=".7" opacity=".45"/><circle cx="59" cy="49" r="4" fill="currentColor"/><path d="M87 77H102M102 77V62M18 10H33M18 10V25" stroke="currentColor" stroke-width="1"/></svg>';
}

function curatedJobStyles() {
  return `
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af83c714e7ca09d4d5f_Anuphan-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af8bae381fe8af7b3fd_Anuphan-SemiBold.ttf") format("truetype");font-weight:600;font-style:normal;font-display:swap}
:root{color-scheme:light;font-family:Anuphan,Tahoma,"Noto Sans Thai",sans-serif;font-synthesis:none;--paper:#f4efe6;--card:#fffdf8;--ink:#382a21;--muted:#746459;--brown:#704b30;--line:#d7ccbd;--gold:#f5e2b5;--soft:#ece3d5}
*{box-sizing:border-box}.mmd-curated-job-board{margin:0;min-height:100svh;background:var(--paper);color:var(--ink);font:16px/1.65 Anuphan,Tahoma,"Noto Sans Thai",sans-serif}.mmd-curated-job-board.is-private{color-scheme:dark;--paper:#0B0E10;--card:#171B1D;--ink:#F3F0E8;--muted:#c1b9ad;--brown:#C9B38B;--line:#40423d;--gold:#C9B38B;--soft:#232729}.mmd-curated-job-board main{width:min(100% - 32px,1040px);margin:auto;padding:24px 0 max(36px,env(safe-area-inset-bottom))}.mmd-curated-job-board h1,.mmd-curated-job-board h2,.mmd-curated-job-board h3{color:var(--ink);font-weight:600;line-height:1.4;overflow-wrap:anywhere;letter-spacing:-.025em}.mmd-curated-job-board p{margin:9px 0;color:var(--muted);overflow-wrap:anywhere}.mmd-curated-job-board a{color:var(--brown)}.mmd-curated-job-board button,.mmd-curated-job-board input,.mmd-curated-job-board select,.mmd-curated-job-board textarea{font:inherit}.mmd-curated-job-board :is(a,button,input,select,textarea,summary):focus-visible{outline:3px solid #9a6f28;outline-offset:3px}.mmd-curated-job-board [hidden]{display:none!important}
.board-header{background:#30251f;padding-top:env(safe-area-inset-top);color:var(--gold)}.board-width{width:min(100% - 32px,1040px);margin:auto;min-height:74px;display:flex;align-items:center;justify-content:space-between;gap:18px}.brand-lockup{display:flex;align-items:center;gap:15px;min-width:0}.brand-lockup img{width:118px;height:44px;object-fit:contain;display:block}.brand-caption{font-size:9px;letter-spacing:.15em;line-height:1.65;border-left:1px solid #f5e2b540;padding-left:15px;color:#f5e2b5}.sigil-wordmark{font-family:Didot,"Bodoni MT",Georgia,serif;font-size:30px;letter-spacing:.15em;color:#C9B38B}.curated-job-mark{width:82px;height:62px;flex-shrink:0;color:#C9B38B;opacity:.65}.is-private .board-header,.is-private .landing-cover{background:#0B0E10}
.hero{padding:24px;border:1px solid var(--line);border-radius:18px;background:var(--card)}.hero h1{font-size:clamp(28px,5vw,42px);margin:4px 0 10px}.hero p{max-width:720px}.hero .hero-note{font-size:14px}.mmd-curated-job-board .eyebrow{color:var(--brown);font-size:11px;font-weight:600;letter-spacing:.1em;margin:0 0 10px;line-height:1.6}.primary,.job a{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;border:1px solid var(--ink);border-radius:11px;padding:11px 20px;background:var(--ink);color:var(--gold)!important;text-decoration:none;font-weight:600;cursor:pointer;margin-top:16px}.is-private .primary{background:#C9B38B;color:#0B0E10!important;border-color:#C9B38B}.primary:disabled{opacity:.6;cursor:default}.job-world{padding-top:25px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-top:14px}.job{min-width:0;padding:18px;border:1px solid var(--line);border-radius:15px;background:var(--card);display:flex;flex-direction:column;align-items:flex-start}.job h2{font-size:21px;margin:3px 0 8px}.job p{font-size:14px;line-height:1.7;margin:6px 0}.job a{margin-top:auto;font-size:14px;width:100%;padding:10px 12px}.job p:last-of-type{margin-bottom:18px}.job .eyebrow{font-size:10px}.private-card{background:#171B1D;border-color:#40423d;color:#F3F0E8}.mmd-curated-job-board .private-card h2{color:#F3F0E8}.mmd-curated-job-board .private-card p{color:#c1b9ad}.mmd-curated-job-board .private-card .eyebrow{color:#C9B38B}.private-card a{background:#C9B38B;border-color:#C9B38B;color:#0B0E10!important}.job-cover-meta{display:flex;flex-wrap:wrap;gap:8px}.cover-chip{border:1px solid var(--line);border-radius:7px;padding:4px 8px;font-size:12px}.empty{padding:24px;color:var(--muted);grid-column:1/-1;border:1px dashed var(--line);border-radius:14px}
.back{display:inline-flex;align-items:center;min-height:44px;margin:0 0 12px;text-decoration:none;font-size:14px}.detail{max-width:760px;margin:auto;padding:24px;border:1px solid var(--line);border-radius:18px;background:var(--card)}.detail h1{font-size:clamp(26px,5vw,38px);margin:5px 0 14px;line-height:1.4}.detail p{line-height:1.7}.detail dl,.landing-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;margin:19px 0}.detail dl div,.landing-facts div{padding:12px 14px;min-width:0;background:var(--card);border-bottom:1px solid var(--line)}.detail dl div:nth-child(odd),.landing-facts div:nth-child(even){border-right:1px solid var(--line)}.detail dt,.landing-facts dt{font-size:12px;color:var(--muted)}.detail dd,.landing-facts dd{margin:3px 0 0;font-size:16px;line-height:1.65;color:var(--ink);font-weight:600;overflow-wrap:anywhere}.detail dl div:nth-last-child(-n+2){border-bottom:0}.detail label{display:grid;gap:6px;margin:13px 0;color:var(--ink);font-size:15px;font-weight:600}.detail :is(input,select,textarea){min-width:0;max-width:100%;width:100%;min-height:46px;border:1px solid var(--line);border-radius:9px;padding:11px 12px;background:var(--card);color:var(--ink);font-size:16px}.detail textarea{min-height:108px;resize:vertical}.detail input[type=checkbox]{width:21px;height:21px;min-height:21px;accent-color:var(--brown)}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.mmd-curated-job-board .detail.jd-short{padding:22px;background:var(--card);color:var(--ink);border-color:var(--line);box-shadow:none}.mmd-curated-job-board .jd-short p{font-size:15px}.mmd-curated-job-board .jd-short :is(h1,p,label,legend){color:var(--ink)}.mmd-curated-job-board .jd-short .eyebrow{color:var(--brown)}.mmd-curated-job-board .jd-short fieldset{border:0;padding:0;margin:18px 0}.mmd-curated-job-board .jd-short .primary{width:100%}.mmd-curated-job-board .jd-short .jd-slot{border-color:var(--line)}.mmd-curated-job-board .jd-short .jd-reassurance-trigger{color:var(--brown)}.mmd-curated-job-board .jd-short .jd-bulk{border-color:var(--line)}
.job-detail-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start;max-width:760px;margin:auto}.job-detail-layout>.detail{width:100%;min-width:0;margin:0}.mmd-ai-aside{min-width:0}.mmd-ai-info{border:1px solid var(--line);border-radius:18px;background:var(--card);overflow:hidden}.mmd-ai-info>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:72px;padding:16px 20px;cursor:pointer;list-style:none}.mmd-ai-info>summary::-webkit-details-marker{display:none}.mmd-ai-heading{display:grid;gap:2px;min-width:0}.mmd-ai-heading strong{font-size:21px;line-height:1.35;color:var(--ink);font-weight:600;letter-spacing:-.02em}.mmd-ai-heading>span{font-size:13px;line-height:1.55;color:var(--muted)}.mmd-ai-toggle{flex:none;width:20px;text-align:center;color:var(--brown)}.mmd-ai-toggle:before{content:"+";font-size:23px;line-height:1}.mmd-ai-info[open] .mmd-ai-toggle:before{content:"−"}.mmd-ai-info[open]>summary{border-bottom:1px solid var(--line)}.mmd-ai-copy{padding:0 20px 18px}.mmd-curated-job-board .mmd-ai-copy p{font-size:16px;line-height:1.7;margin:7px 0 0}.mmd-ai-copy .mmd-ai-intro{padding-top:10px}.mmd-ai-copy section{padding-top:15px}.mmd-curated-job-board .mmd-ai-copy h2{margin:0;font-size:16px;line-height:1.6;color:var(--ink)}.is-public .mmd-ai-info{border-color:#8f26362b;background-image:linear-gradient(90deg,#8f2636 0 48px,transparent 48px);background-repeat:no-repeat;background-size:80px 2px;background-position:20px 0}
@media(min-width:900px){.job-detail-layout{grid-template-columns:minmax(0,1fr) 300px;gap:22px;max-width:none}.mmd-ai-info>summary{padding:18px 20px}.mmd-ai-copy{padding-bottom:20px}}

.mmd-curated-job-board main.job-landing{width:min(100% - 28px,540px);padding:20px 0 max(24px,env(safe-area-inset-bottom))}.landing-card{overflow:hidden;border:1px solid var(--line);border-radius:20px;background:var(--card);box-shadow:0 12px 36px #382a210b}.landing-cover{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:100px;padding:16px 20px;background:#30251f}.landing-cover .curated-job-mark{width:78px;height:62px}.landing-body{padding:24px}.landing-body h1{margin:4px 0 0;font-size:clamp(27px,7.5vw,37px);line-height:1.4;color:var(--ink)}.landing-body .eyebrow{margin-bottom:12px}.landing-facts div:first-child{grid-column:1/-1;border-right:0}.landing-facts div:last-child{border-bottom:0}.landing-facts div:nth-last-child(2):not(:first-child){border-bottom:0}.compensation{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid var(--line)}.compensation span{font-size:13px;color:var(--muted)}.compensation strong{font-size:24px;font-weight:600;color:var(--brown);text-align:right;overflow-wrap:anywhere;max-width:65%}.landing-body .landing-note{font-size:15px;margin:17px 0 0;line-height:1.7}.landing-body>a{display:flex;align-items:center;justify-content:center;gap:12px;min-height:50px;margin-top:20px;padding:12px 14px;border-radius:11px;background:var(--ink);color:var(--gold);font-size:15px;font-weight:600;text-decoration:none;text-align:center;line-height:1.55}.is-private .landing-body>a{background:#C9B38B;color:#0B0E10}.landing-body small{display:block;color:var(--muted);font-size:12px;line-height:1.65;text-align:center;margin:12px 0 0}
.landing-facts div:not(:first-child){border-bottom:0}.landing-facts div.venue-fact{grid-column:1/-1;border-right:0;border-top:1px solid var(--line)}
.mmd-curated-job-board.is-public{background-color:var(--paper);background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 300' fill='none'%3E%3Cg stroke='%238f2636' stroke-opacity='.16' stroke-width='.8'%3E%3Crect x='64' y='44' width='172' height='172' rx='26'/%3E%3Crect x='126' y='10' width='172' height='172' rx='26'/%3E%3Cpath d='M32 130H330M166 0V250M284 230H314V200M48 20H78M48 20V50'/%3E%3C/g%3E%3Ccircle cx='166' cy='130' r='3' fill='%238f2636' fill-opacity='.18'/%3E%3C/svg%3E"),radial-gradient(ellipse at 0 22%,#8f263607,transparent 56%);background-repeat:no-repeat;background-size:360px 300px,100% 100%;background-position:right -84px top 82px,center}
.is-public .board-header,.is-public .landing-cover{background-color:#382a21;background-image:linear-gradient(112deg,#382a21 0%,#8f2636 125%)}
.is-public .board-header{box-shadow:inset 0 -1px #f5e2b547}
.is-public .detail,.is-public .hero,.is-public .job:not(.private-card),.is-public .landing-card{border-color:#8f26362b;box-shadow:0 9px 28px #382a2105}
.is-public .detail,.is-public .hero,.is-public .job:not(.private-card){background-image:linear-gradient(90deg,#8f2636 0 48px,transparent 48px);background-repeat:no-repeat;background-size:80px 2px;background-position:20px 0}
.is-public .eyebrow,.is-public .back{color:#8f2636}
.is-public .detail>.primary,.is-public .hero>.primary,.is-public .job:not(.private-card) a,.is-public .landing-body>a,.is-public .jd-short .primary{background:#8f2636;border-color:#8f2636;color:var(--card)!important}
.is-public .landing-body{background-image:linear-gradient(90deg,#8f2636 0 48px,transparent 48px);background-repeat:no-repeat;background-size:80px 2px;background-position:24px 0}
@media(max-width:700px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.job{padding:14px}.job h2{font-size:19px}.job a{font-size:13px}.hero,.detail{padding:20px}.hero .primary,.detail>.primary{width:100%}.detail dl div{padding:11px}.detail h1{font-size:28px}.curated-job-mark{width:66px;height:50px}.board-width{gap:12px}.brand-caption{font-size:8px}.landing-body{padding:22px}.landing-cover{padding:14px 20px}}
@media(max-width:350px){.brand-lockup{gap:10px}.brand-caption{padding-left:10px;letter-spacing:.08em}.brand-lockup img{width:100px;height:40px}.landing-cover .curated-job-mark{width:60px}.landing-body{padding:19px}.landing-body>a{font-size:14px}.compensation strong{font-size:22px}.mmd-curated-job-board main{width:calc(100% - 24px)}.detail{padding:16px}.job{padding:12px}.job h2{font-size:18px}.fields{grid-template-columns:1fr}}
@media(prefers-reduced-motion:no-preference){.primary,.job a,.landing-body>a{transition:filter .16s ease,transform .16s ease}.primary:hover,.job a:hover,.landing-body>a:hover{filter:brightness(1.08)}.primary:active,.job a:active,.landing-body>a:active{transform:translateY(1px)}}`;
}

function styles() {
  return `:root{color-scheme:dark;font-family:Inter,"Noto Sans Thai",system-ui,sans-serif;background:#0b0b0b;color:#f7f3eb}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 10% 0,#292116 0,transparent 36%),#0b0b0b}main{width:min(1180px,calc(100% - 32px));margin:auto;padding:32px 0 72px}.hero,.detail{border:1px solid #3d3224;border-radius:28px;padding:clamp(24px,6vw,64px);background:rgba(17,15,12,.94);box-shadow:0 24px 80px #0008}.hero h1,.detail h1{font-size:clamp(38px,8vw,78px);line-height:1;margin:.15em 0}.hero p,.detail p{color:#d8d0c2;line-height:1.7;max-width:720px}.eyebrow{color:#d6b56f!important;font-size:12px;font-weight:800;letter-spacing:.16em;text-transform:uppercase}.primary,.job a{display:inline-flex;min-height:48px;align-items:center;justify-content:center;border-radius:999px;padding:0 22px;background:#e0bd72;color:#17120b;text-decoration:none;font-weight:800;border:0;cursor:pointer;margin-top:16px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:28px}.owner-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.job{min-width:0;padding:20px;border:1px solid #352c21;border-radius:20px;background:#12110f}.job h2{font-size:22px;line-height:1.25;margin:8px 0;overflow-wrap:anywhere}.job p{color:#bdb4a6;overflow-wrap:anywhere}.job-cover-meta{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 12px}.cover-chip{display:inline-flex;align-items:center;min-height:30px;padding:0 10px;border-radius:999px;border:1px solid rgba(222,189,114,.28);font-size:11px;font-weight:850;letter-spacing:.06em}.private-card{background:radial-gradient(circle at 90% 0,rgba(95,119,154,.11),transparent 34%),linear-gradient(145deg,#12110f,#080807)!important;border-color:rgba(222,189,114,.28)!important}.private-card .budget-chip{background:rgba(222,189,114,.12);color:#f0d99f}.private-card .client-chip{background:rgba(103,126,160,.10);color:#d8e2ef;border-color:rgba(116,143,179,.25)}.money{color:#e5c57e!important;font-weight:700}.back{display:inline-block;color:#d6b56f;margin-bottom:18px}dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:#31291f;border:1px solid #31291f;border-radius:16px;overflow:hidden;margin:24px 0}dl div{background:#12110f;padding:16px}dt{color:#958a7a;font-size:12px}dd{margin:4px 0 0;font-weight:700}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}label{display:grid;gap:7px;margin:14px 0;color:#d8d0c2;font-weight:700}input,select,textarea{width:100%;border:1px solid #4b4031;border-radius:12px;padding:13px;background:#090909;color:#fff;font:inherit}textarea{min-height:112px;resize:vertical}.owner-candidate{border-top:1px solid #3d3224;padding:18px 0}.owner-actions{display:flex;flex-wrap:wrap;gap:8px}.owner-actions button{border:1px solid #665235;border-radius:999px;background:#17130d;color:#e8d4a5;padding:8px 12px;cursor:pointer}.empty{padding:24px;color:#bdb4a6}@media(max-width:640px){main{width:min(100% - 16px,1180px);padding-top:8px}.hero,.detail{border-radius:20px;padding:20px}.hero h1,.detail h1{font-size:34px;line-height:1.08}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.owner-grid,.fields,dl{grid-template-columns:1fr}.job{padding:14px}.job h2{font-size:18px}.job a{width:100%;padding:0 12px;font-size:13px}.primary{width:100%}}`;
}

function linkedInterestScript(jobId) {
  return `<script>(()=>{const b=document.querySelector('[data-linked-interest]'),s=document.querySelector('[data-status]');if(!b||!s)return;const say=(x,bad=false)=>{s.textContent=x;s.style.color=bad?'#ff9b9b':'#d6b56f'};b.addEventListener('click',async()=>{b.disabled=true;try{say('กำลังส่งให้พี่เปอร์…');const r=await fetch('${PREFIX}/${encodeURIComponent(jobId)}/interest',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({fast_lane:true})});const x=await r.json().catch(()=>({}));if(!r.ok)throw Error(x.error||'interest_failed');say(x.status||'ส่งความสนใจให้พี่เปอร์แล้วครับ');b.textContent='ส่งให้พี่เปอร์แล้ว';}catch(err){if(err.message==='job_interest_already_exists'){say('คุณส่งความสนใจงานนี้ไว้แล้วครับ');b.textContent='ส่งให้พี่เปอร์แล้ว';}else{say('ยังส่งไม่สำเร็จ กรุณาลองใหม่',true);b.disabled=false;}}})})();</script>`;
}

function applicationScript(jobId, requiredCount) {
  return `<script>(()=>{const f=document.querySelector('[data-apply]'),s=document.querySelector('[data-status]');const say=(x,b=false)=>{s.textContent=x;s.style.color=b?'#ff9b9b':'#d6b56f'};f.addEventListener('submit',async e=>{e.preventDefault();const d=new FormData(f),files=[...d.getAll('photos')].filter(x=>x&&x.size);if(files.length>${requiredCount})return say('ส่งรูปได้สูงสุด ${requiredCount} รูป',true);const profile=Object.fromEntries([...d.entries()].filter(([k])=>k!=='photos'));if(!String(profile.line_id||'').trim()&&!String(profile.phone||'').trim())return say('ฝาก LINE หรือเบอร์โทรไว้อย่างน้อย 1 ช่องทางนะครับ',true);try{say('กำลังเตรียมข้อมูล…');let r=await fetch('${PREFIX}/${encodeURIComponent(jobId)}/interest',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({existing_model_claim:profile.existing_model_claim||''})});let x=await r.json();if(!r.ok)throw Error(x.error||'interest_failed');for(let i=0;i<files.length;i++){const file=files[i];r=await fetch('${PREFIX}/${encodeURIComponent(jobId)}/applications/'+encodeURIComponent(x.application_ref)+'/upload-grant',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({slot:i+1,content_type:file.type,size:file.size})});let g=await r.json();if(!r.ok)throw Error(g.error||'upload_grant_failed');r=await fetch(g.upload.url,{method:'PUT',credentials:'same-origin',headers:{'content-type':file.type},body:file});if(!r.ok){g=await r.json().catch(()=>({}));throw Error(g.error||'upload_failed')}say('อัปโหลดรูป '+(i+1)+' / '+files.length)}r=await fetch('${PREFIX}/${encodeURIComponent(jobId)}/applications/'+encodeURIComponent(x.application_ref)+'/submit',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(profile)});x=await r.json();if(!r.ok)throw Error(x.error||'submit_failed');f.reset();say(x.media_status==='needs_media'?'รับข้อมูลแล้วครับ · ส่งรูปเพิ่มกับพี่เปอร์ภายหลังได้':'ส่งข้อมูลให้พี่เปอร์พิจารณาแล้วครับ')}catch(err){say(err.message==='job_interest_already_exists'?'คุณส่งความสนใจงานนี้แล้วครับ':err.message==='contact_required'?'ฝาก LINE หรือเบอร์โทรไว้อย่างน้อย 1 ช่องทางนะครับ':'ยังส่งข้อมูลไม่สำเร็จ กรุณาลองใหม่',true)}})})();</script>`;
}

function viewerSignalScript(jobId) {
  return `<script>(()=>{const started=Date.now(),send=type=>{const read_seconds=Math.min(600,Math.max(0,Math.round((Date.now()-started)/1000))),body=JSON.stringify({type,job_id:${JSON.stringify(jobId)},read_seconds});if(type==='read_ping'&&navigator.sendBeacon){navigator.sendBeacon('${PREFIX}/events',new Blob([body],{type:'application/json'}));return}fetch('${PREFIX}/events',{method:'POST',credentials:'same-origin',keepalive:true,headers:{'content-type':'application/json'},body}).catch(()=>{})};addEventListener('pagehide',()=>send('read_ping'),{once:true});document.querySelector('[data-interest-cta]')?.addEventListener('click',()=>send('cta_click'))})();</script>`;
}

function ownerPage() {
  return `<main><section class="hero"><p class="eyebrow">MMD · OWNER</p><h1>Public Job Board</h1><p>วางบรีฟตามภาษาที่เปอร์ใช้ ระบบจะแยกข้อมูลสำหรับหน้า Public โดยเก็บบรีฟต้นฉบับไว้ในพื้นที่ส่วนตัว</p></section><section class="grid owner-grid"><article class="job"><p class="eyebrow">สร้างงาน</p><label>บรีฟงาน<textarea data-owner-brief maxlength="1000" placeholder="รายละเอียดที่ Model จะเห็นบน Job Board · สูงสุด 1,000 ตัวอักษร"></textarea></label><label>สถานะ<select data-owner-status><option value="draft">Draft</option><option value="published">Published</option><option value="paused">Paused</option></select></label><label>เพศลูกค้า<select data-owner-customer-gender><option value="unspecified">ไม่ระบุ</option><option value="male">ชาย</option><option value="female">หญิง</option><option value="couple">คู่ ชาย/หญิง</option><option value="mixed">หลายเพศ</option></select></label><label><input data-owner-private type="checkbox"> งานลับ</label><label><input data-owner-budget type="checkbox"> อนุมัติให้แสดง budget บนปุ่ม</label><button class="primary" type="button" data-owner-create>บันทึกงาน</button><p data-owner-create-status role="status"></p></article><article class="job"><p class="eyebrow">รายการงาน</p><button class="primary" type="button" data-owner-jobs>โหลดรายการงาน</button><p data-owner-jobs-status role="status"></p><div data-owner-jobs-list></div></article><article class="job"><p class="eyebrow">ผู้สนใจต่อ Job</p><label>Job ID<input data-owner-job-id placeholder="JOB-..."></label><button class="primary" type="button" data-owner-load>ดูผู้สนใจ</button><p data-owner-review-status role="status"></p><div data-owner-candidates></div></article><article class="job"><p class="eyebrow">Anonymous viewer watch</p><button class="primary" type="button" data-owner-viewers>ดูรายการล่าสุด</button><p data-owner-viewer-status role="status"></p><div data-owner-viewer-list></div></article></section></main><script>(()=>{const q=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function api(path,opt={}){const r=await fetch('${PREFIX}/internal'+path,{credentials:'same-origin',...opt,headers:{'content-type':'application/json',...(opt.headers||{})}}),d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||('HTTP '+r.status));return d}q('[data-owner-create]').onclick=async()=>{const out=q('[data-owner-create-status]');try{out.textContent='กำลังบันทึก…';const d=await api('/jobs',{method:'POST',body:JSON.stringify({brief:q('[data-owner-brief]').value,status:q('[data-owner-status]').value,customer_gender:q('[data-owner-customer-gender]').value,confidentiality:q('[data-owner-private]').checked,budget_disclosure_approved:q('[data-owner-budget]').checked})});out.textContent='บันทึกแล้ว · '+d.job.id;q('[data-owner-job-id]').value=d.job.id;await loadJobs()}catch(e){out.textContent='ยังบันทึกไม่ได้ · '+e.message}};async function loadJobs(){const out=q('[data-owner-jobs-status]'),box=q('[data-owner-jobs-list]');try{const d=await api('/jobs');out.textContent=d.jobs.length+' งาน';box.innerHTML=d.jobs.map(j=>'<section class="owner-candidate" data-job="'+esc(j.id)+'"><strong>'+esc(j.public.title)+'</strong><p>'+esc(j.status)+' · '+esc(j.public.world)+' · budget '+(j.public.budget_disclosure_approved?'เปิด':'ปิด')+' · ลูกค้า '+esc(customerGenderLabel(j.public.customer_gender))+'</p><div class="owner-actions"><button data-copy-broadcast type="button">Copy LIFF broadcast link</button><button data-job-status="published">Published</button><button data-job-status="paused">Paused</button><button data-job-status="closed">Closed</button><button data-job-private="true">Private</button><button data-job-private="false">Public</button><button data-job-budget="true">เปิด budget</button><button data-job-budget="false">ปิด budget</button></div></section>').join('')||'<p>ยังไม่มีงาน</p>';box.querySelectorAll('[data-copy-broadcast]').forEach(btn=>btn.onclick=async()=>{const section=btn.closest('[data-job]'),job=d.jobs.find(x=>x.id===section.dataset.job),link=job&&job.broadcast_url;if(!link)return;await navigator.clipboard.writeText(link);out.textContent='คัดลอก LIFF Login V2 link แล้ว'});box.querySelectorAll('[data-job-status],[data-job-private],[data-job-budget]').forEach(btn=>btn.onclick=async()=>{const section=btn.closest('[data-job]'),payload={status:btn.dataset.jobStatus||undefined,confidentiality:btn.dataset.jobPrivate===undefined?undefined:btn.dataset.jobPrivate==='true',budget_disclosure_approved:btn.dataset.jobBudget===undefined?undefined:btn.dataset.jobBudget==='true'};await api('/jobs/'+encodeURIComponent(section.dataset.job)+'/status',{method:'POST',body:JSON.stringify(payload)});await loadJobs()})}catch(e){out.textContent='โหลดไม่ได้ · '+e.message}}async function load(){const id=q('[data-owner-job-id]').value.trim(),out=q('[data-owner-review-status]'),box=q('[data-owner-candidates]');try{out.textContent='กำลังโหลด…';const d=await api('/jobs/'+encodeURIComponent(id)+'/candidates');out.textContent=d.candidates.length+' รายการ';box.innerHTML=d.candidates.map(a=>a.application_kind==='direct_contact'?'<section class="owner-candidate"><strong>'+esc(a.applicant?.nickname||'')+' · ขอติดต่อส่วนตัว</strong><p>LINE: '+esc(a.applicant?.line_id||'—')+' · เบอร์: '+esc(a.applicant?.phone||'—')+'</p><p style="white-space:pre-wrap">'+esc(a.applicant?.direct_contact_message||'')+'</p><p>สำหรับติดต่อกลับเท่านั้น ไม่ใช่ใบสมัคร</p></section>':'<section class="owner-candidate" data-app="'+esc(a.application_ref)+'"><strong>'+esc(a.applicant?.nickname||'ยังไม่ส่งข้อมูล')+'</strong><p>'+esc(a.workflow_status)+' · '+esc(a.identity?.identity_class)+'</p><p>'+esc(a.applicant?.profile||'')+'</p><p>'+esc(a.applicant?.gender||'')+' · '+esc(a.applicant?.customer_scope||'')+' · '+esc(a.applicant?.work_scope||'')+' · ไม่รับ '+esc(a.applicant?.unavailable_scope||'')+'</p><p>รูป '+(a.uploads?.length||0)+' ไฟล์</p><div class="owner-actions"><button data-decision="approve">Approve</button><button data-decision="request_more_information">ขอข้อมูลเพิ่ม</button><button data-decision="reject">Reject</button><button data-decision="bind_to_existing_model">ผูก Model เดิม</button><button data-decision="create_new_model_review">สร้าง Model review</button></div></section>').join('')||'<p>ยังไม่มีผู้สนใจ</p>';box.querySelectorAll('[data-decision]').forEach(btn=>btn.onclick=async()=>{const section=btn.closest('[data-app]'),decision=btn.dataset.decision,payload={decision};if(decision==='bind_to_existing_model'){const value=prompt('Model record ID');if(!value)return;payload.model_record_id=value}await api('/jobs/'+encodeURIComponent(id)+'/candidates/'+encodeURIComponent(section.dataset.app)+'/decision',{method:'POST',body:JSON.stringify(payload)});await load()})}catch(e){out.textContent='โหลดไม่ได้ · '+e.message;box.innerHTML=''}}async function loadViewers(){const out=q('[data-owner-viewer-status]'),box=q('[data-owner-viewer-list]');try{const d=await api('/viewers');out.textContent=d.viewers.length+' sessions';box.innerHTML=d.viewers.map(v=>'<section class="owner-candidate" data-viewer="'+esc(v.viewer_ref)+'"><strong>'+esc(v.display_label)+'</strong><p>'+esc(v.viewer_status)+' · '+esc(v.alert_level)+'</p><p>events '+v.events.length+' · '+esc(v.last_seen_at)+'</p><div class="owner-actions"><button data-viewer-action="restrict_private">จำกัด Private</button><button data-viewer-action="suspend_session">ระงับ 24 ชม.</button><button data-viewer-action="ban_job_link">แบน Job</button><button data-viewer-action="unban">ปลดข้อจำกัด</button></div></section>').join('')||'<p>ยังไม่มีรายการ</p>';box.querySelectorAll('[data-viewer-action]').forEach(btn=>btn.onclick=async()=>{const section=btn.closest('[data-viewer]'),action=btn.dataset.viewerAction,payload={action};if(action==='ban_job_link'){const value=prompt('Job ID');if(!value)return;payload.job_id=value}await api('/viewers/'+encodeURIComponent(section.dataset.viewer)+'/action',{method:'POST',body:JSON.stringify(payload)});await loadViewers()})}catch(e){out.textContent='โหลดไม่ได้ · '+e.message}}q('[data-owner-jobs]').onclick=loadJobs;q('[data-owner-load]').onclick=load;q('[data-owner-viewers]').onclick=loadViewers})();</script>`;
}


async function modelBoardGateFromCookie(request, env) {
  const raw = cookieValue(request.headers.get("cookie") || "", MODEL_GATE_COOKIE);
  if (!raw) return null;
  try {
    const payload = await verifyToken(env, raw, "model_gate");
    const modelRecordId = cleanRecordId(payload.model_record_id);
    if (!modelRecordId) return null;
    return { model_record_id: modelRecordId, exp: payload.exp };
  } catch {
    return null;
  }
}

async function requireModelBoardGate(request, env) {
  const gate = await modelBoardGateFromCookie(request, env);
  if (!gate) throw httpError(401, "model_login_required");
  return gate;
}

function requestedBoardNext(url, parts = []) {
  const jobId = parts[0] && !["data", "events", "internal"].includes(parts[0]) ? cleanId(parts[0]) : "";
  return resolveModelJobBoardNext({ job_id: jobId });
}

async function validateModelHandoff(env, tokenValue) {
  if (!env.MODEL_AUTH?.fetch) throw httpError(503, "model_auth_unavailable");
  const response = await env.MODEL_AUTH.fetch(new Request("https://model-auth.internal/__internal/model-job-board/validate", {
    method: "POST",
    headers: { "content-type": "application/json", "x-mmd-service-caller": "public-access-worker" },
    body: JSON.stringify({ token: tokenValue }),
  }));
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok !== true || !cleanRecordId(data.model_record_id)) {
    throw httpError(response.status === 401 || response.status === 403 ? 401 : 503, data?.error || "model_handoff_invalid");
  }
  return data;
}

async function enforceModelBoardGate(request, env, parts = []) {
  const url = new URL(request.url);
  const gate = await modelBoardGateFromCookie(request, env);
  if (gate) return gate;

  const handoff = clean(url.searchParams.get(MODEL_HANDOFF_PARAM), 4096);
  if (handoff) {
    const verified = await validateModelHandoff(env, handoff);
    const requestedJobId = parts[0] && !["data", "events", "internal"].includes(parts[0]) ? cleanId(parts[0]) : "";
    await recordModelHandoffReceipt(env, {
      modelRecordId: verified.model_record_id,
      jobId: requestedJobId,
      targetPath: url.pathname,
    }).then((receipt) => mirrorModelHandoffAccessLog(env, receipt)).catch((error) => {
      console.warn(JSON.stringify({ event: "model_job_board_handoff_receipt_failed", code: safeCode(error) }));
    });
    const exp = Math.floor(Date.now() / 1000) + 60 * 60;
    const tokenValue = await signToken(env, { typ: "model_gate", model_record_id: verified.model_record_id, exp });
    url.searchParams.delete(MODEL_HANDOFF_PARAM);
    return new Response(null, {
      status: 303,
      headers: {
        location: url.toString(),
        "set-cookie": `${MODEL_GATE_COOKIE}=${encodeURIComponent(tokenValue)}; Path=${PREFIX}; Max-Age=3600; HttpOnly; Secure; SameSite=Lax`,
        "cache-control": "no-store",
      },
    });
  }

  // Compact applications and discreet inquiries for an open Public job may
  // proceed with an anonymous session. Private actions retain the Model gate.
  if (parts.length >= 2 && parts[0] && !["internal", "events", "data"].includes(parts[0])) {
    const isForm = request.method === "GET" && parts.length === 2 && parts[1] === "apply";
    const isInterest = request.method === "POST" && parts.length === 2 && ["interest", "direct-contact"].includes(parts[1]);
    const isDirectContactUpload = parts[1] === "direct-contact" && ((request.method === "POST" && parts.length === 3 && parts[2] === "upload-grant") || (request.method === "PUT" && parts.length === 4 && parts[2] === "uploads"));
    const isApplication = parts[1] === "applications" && ((request.method === "POST" && parts.length === 4 && ["upload-grant", "submit"].includes(parts[3])) || (request.method === "PUT" && parts.length === 5 && parts[3] === "uploads"));
    if (isForm || isInterest || isDirectContactUpload || isApplication) {
      const job = await requireJob(env, parts[0], { publicOnly: !isForm });
      const anon = job.public.world === "public" ? await readAnonymousSession(request, env) : null;
      if (isForm && job.status !== "published" && (job.status !== "closed" || !anon ||
          !(await ownedSubmittedShortApplication(env, job.id, anon.id)))) throw httpError(404, "job_not_open");
      if (isForm && job.public.world === "public" && !anon && resolveJobBoardEntryMode(job.public) === "direct") {
        return returnToJobDetail(job.id);
      }
      if (anon) {
        if (isApplication) {
          const { application } = await requireOwnedApplication(request, env, job.id, parts[2]);
          if (application.form_version !== SHORT_FORM_VERSION || application.identity?.identity_class !== "UNVERIFIED_CANDIDATE") throw httpError(401, "model_login_required");
        }
        return null;
      }
    }
  }

  // Public reads and private teasers are safe projections. Private reveal
  // and other protected actions require the signed canonical Model gate.
  if (request.method === "GET" && (parts.length === 0 || (parts.length === 1 && parts[0] !== "events"))) return null;

  const next = requestedBoardNext(url, parts);
  const loginUrl = buildModelJobBoardBroadcastLink({
    source: "job_board_guard",
    job_id: parts[0] && !["data", "events"].includes(parts[0]) ? cleanId(parts[0]) : "",
    next,
  });
  if (request.method === "GET" || request.method === "HEAD") {
    return new Response(null, { status: 302, headers: { location: loginUrl, "cache-control": "no-store" } });
  }
  return json({ ok: false, error: "model_login_required", login_url: loginUrl }, 401);
}

function returnToJobDetail(jobId) {
  // Reuse the existing first-party session setup if a form is opened afresh.
  // This never grants a Model gate or recovers another session's application.
  return new Response(null, { status: 302, headers: {
    location: `${PREFIX}/${encodeURIComponent(jobId)}`, "cache-control": "no-store",
  } });
}

async function ensureAnonymousSession(request, env) {
  const existing = await readAnonymousSession(request, env);
  if (existing) return { token: existing.id, setCookie: "" };
  const id = randomHex(16);
  const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
  const tokenValue = await signToken(env, { typ: "anon", id, exp });
  return { token: id, setCookie: `mmd_pjb=${encodeURIComponent(tokenValue)}; Path=${PREFIX}; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` };
}

async function requireAnonymousSession(request, env) {
  const session = await readAnonymousSession(request, env);
  if (!session) throw httpError(401, "anonymous_session_required");
  return session;
}

async function readAnonymousSession(request, env) {
  const raw = cookieValue(request.headers.get("cookie") || "", "mmd_pjb");
  if (!raw) return null;
  try { return await verifyToken(env, raw, "anon"); } catch { return null; }
}

async function signToken(env, payload) {
  const secret = clean(env.PUBLIC_JOB_BOARD_SIGNING_SECRET, 500);
  if (secret.length < 32) throw httpError(503, "public_job_board_signing_unavailable");
  const body = base64Url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return `${body}.${base64UrlBytes(signature)}`;
}

async function verifyToken(env, value, type) {
  const [body, signature] = String(value).split(".");
  if (!body || !signature) throw httpError(401, "signed_token_invalid");
  const expected = await signToken(env, JSON.parse(base64UrlDecode(body)));
  if (!timingSafeEqual(expected, value)) throw httpError(401, "signed_token_invalid");
  const payload = JSON.parse(base64UrlDecode(body));
  if (payload.typ !== type || Number(payload.exp) <= Math.floor(Date.now() / 1000)) throw httpError(401, "signed_token_expired");
  return payload;
}

function requireOwnerHeader(request, env) {
  const expected = clean(env.INTERNAL_TOKEN, 500);
  const supplied = clean(request.headers.get("x-internal-token"), 500);
  if (!expected || !supplied || !timingSafeEqual(expected, supplied)) throw httpError(403, "owner_auth_required");
}

async function requireOwnerAccess(request, env) {
  const expected = clean(env.INTERNAL_TOKEN, 500);
  const supplied = clean(request.headers.get("x-internal-token"), 500);
  if (expected && supplied && timingSafeEqual(expected, supplied)) return;
  const raw = cookieValue(request.headers.get("cookie") || "", "mmd_pjb_owner");
  if (!raw) throw httpError(403, "owner_auth_required");
  try { await verifyToken(env, raw, "owner"); } catch { throw httpError(403, "owner_auth_required"); }
}

function requireWriteOrigin(request, env) {
  const origin = request.headers.get("origin") || "";
  if (!origin) return;
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
  if (!allowed.includes(origin)) throw httpError(403, "origin_not_allowed");
}

function requireStore(env) {
  if (!env.PUBLIC_ACCESS_EVIDENCE?.get || !env.PUBLIC_ACCESS_EVIDENCE?.put || !env.PUBLIC_ACCESS_EVIDENCE?.list) throw httpError(503, "public_job_board_store_unavailable");
}

async function getJson(env, key) {
  if (!key) return null;
  const object = await env.PUBLIC_ACCESS_EVIDENCE.get(key);
  if (!object) return null;
  try { return JSON.parse(await object.text()); } catch { throw httpError(500, "stored_record_invalid"); }
}

async function putJson(env, key, value, { onlyIfMissing = false } = {}) {
  const options = { httpMetadata: { contentType: "application/json" }, customMetadata: { schema: clean(value.schema || "mmd_public_job_board_v2.index", 100) } };
  if (onlyIfMissing) options.onlyIf = { etagDoesNotMatch: "*" };
  const result = await env.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify(value), options);
  if (onlyIfMissing && result === null) throw httpError(409, "record_already_exists");
}

function jobKey(id) { return id ? `${STORE_PREFIX}/jobs/${id}.json` : ""; }
function shortJobKey(code) { return code ? `${STORE_PREFIX}/short/${code}.json` : ""; }
function applicationKey(jobId, applicationRef) { return jobId && applicationRef ? `${STORE_PREFIX}/applications/${jobId}/${applicationRef}.json` : ""; }
function dedupeKey(jobId, actorHash) { return `${STORE_PREFIX}/dedupe/${jobId}/${actorHash}.json`; }
function mediaKey(jobId, applicationRef, slot, ext) { return `${STORE_PREFIX}/private-media/${jobId}/${applicationRef}/${slot}.${ext}`; }
function viewerKey(ref) { return `${STORE_PREFIX}/viewers/${ref}.json`; }
function handoffReceiptKey(ref) { return ref ? `${STORE_PREFIX}/handoffs/${ref}.json` : ""; }

function inferCategory(value) {
  if (/กินข้าว|dining|ร้านอาหาร/i.test(value)) return "dining";
  if (/ถ่าย|shoot|ถ่ายแบบ|โฆษณา/i.test(value)) return "shooting";
  if (/นักแสดง|แสดง|acting/i.test(value)) return "acting";
  if (/งานอีเวนต์|event|ปาร์ตี้/i.test(value)) return "event";
  return "other";
}

function categoryLabel(value) {
  return ({ dining: "งานร่วมรับประทานอาหาร", shooting: "งานถ่ายภาพ", acting: "งานแสดง", event: "งานอีเวนต์", other: "งานที่เปิดรับ" })[value] || "งานที่เปิดรับ";
}

function normalizeCustomerGender(value) {
  const out = token(value);
  return CUSTOMER_GENDERS.has(out) ? out : "unspecified";
}

function inferCustomerGender(value) {
  const text = String(value || "");
  if (/(?:ลูกค้า|ผู้ว่าจ้าง)[^\n]{0,30}(?:คู่ชายหญิง|ชาย\s*\/\s*หญิง|ชายและหญิง|ทั้งชายและหญิง)/i.test(text)) return "couple";
  if (/(?:ลูกค้า|ผู้ว่าจ้าง)[^\n]{0,24}(?:ผู้หญิง|เพศหญิง)/i.test(text)) return "female";
  if (/(?:ลูกค้า|ผู้ว่าจ้าง)[^\n]{0,24}(?:ผู้ชาย|เพศชาย)/i.test(text)) return "male";
  if (/(?:ลูกค้า|ผู้ว่าจ้าง)[^\n]{0,30}(?:หลายเพศ|mixed)/i.test(text)) return "mixed";
  return "unspecified";
}

function customerGenderLabel(value) {
  return ({ male: "ชาย", female: "หญิง", couple: "คู่ ชาย/หญิง", mixed: "หลายเพศ", unspecified: "ไม่ระบุ" })[normalizeCustomerGender(value)] || "ไม่ระบุ";
}

function sanitizeCustomerDescription(value) {
  return sanitizePublicText(String(value).replace(/(?:ชื่อ|คุณ)\s*[A-Za-zก-๙]+/g, "ลูกค้า").replace(/\b\d{8,}\b/g, ""), 500);
}

function sanitizePublicText(value, max) {
  return cleanMultiline(value, max)
    .replace(/(?:line\s*id|ไลน์|โทร|phone)\s*[:：]?\s*\S+/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "")
    .replace(/\b\d{8,}\b/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function cleanRecordId(value) { const out = clean(value, 32); return /^rec[A-Za-z0-9]{14}$/.test(out) ? out : ""; }
function cleanId(value) { const out = clean(value, 100); return /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(out) ? out : ""; }
function clean(value, max = 160) { return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
function cleanMultiline(value, max = 1600) { return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\r/g, "").trim().slice(0, max); }
function required(value, field, max = 160) { const out = clean(value, max); if (!out) throw httpError(400, `${field}_required`); return out; }
function requiredMultiline(value, field, max) { const out = cleanMultiline(value, max); if (!out) throw httpError(400, `${field}_required`); return out; }
function boundedInt(value, min, max, fallback) { if ((value === undefined || value === null || value === "") && fallback !== undefined) return fallback; const n = Number(value); if (!Number.isInteger(n) || n < min || n > max) throw httpError(400, "number_out_of_range"); return n; }
function token(value) { return clean(value, 80).toLowerCase(); }
function normalizePath(value) { return String(value).replace(/\/+$/, "") || "/"; }
function cookieValue(header, name) { for (const part of header.split(";")) { const [key, ...rest] = part.trim().split("="); if (key === name) return decodeURIComponent(rest.join("=")); } return ""; }
function makeRef(prefix, now = new Date()) { return `${prefix}-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${randomHex(6).toUpperCase()}`; }
function randomHex(size) { return [...crypto.getRandomValues(new Uint8Array(size))].map((n) => n.toString(16).padStart(2, "0")).join(""); }
async function sha256(value) { return sha256Bytes(encoder.encode(value)); }
async function sha256Bytes(value) { const digest = await crypto.subtle.digest("SHA-256", value); return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, "0")).join(""); }
function base64Url(value) { return base64UrlBytes(encoder.encode(value)); }
function base64UrlBytes(value) { let binary = ""; for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte); return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""); }
function base64UrlDecode(value) { const normalized = value.replaceAll("-", "+").replaceAll("_", "/"); return atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)); }
function timingSafeEqual(a, b) { const left = encoder.encode(String(a)); const right = encoder.encode(String(b)); if (left.length !== right.length) return false; let result = 0; for (let i = 0; i < left.length; i += 1) result |= left[i] ^ right[i]; return result === 0; }
async function readJson(request) { try { return await request.json(); } catch { throw httpError(400, "invalid_json"); } }
function httpError(status, code) { const error = new Error(code); error.status = status; return error; }
function statusFor(error) { return Number.isInteger(error?.status) ? error.status : 500; }
function safeCode(error) { const code = String(error?.message || "internal_error"); return /^[a-z0-9_]+$/i.test(code) ? code : "internal_error"; }
function esc(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function json(value, status = 200, extra = {}) { return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } }); }
function html(value, status = 200, extra = {}) { return new Response(value, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...extra } }); }

export const PUBLIC_JOB_BOARD_V2_INTERNALS = {
  applicationKey,
  dedupeKey,
  jobKey,
  mediaKey,
  parsePublicJobBriefV2,
  publicJobView,
};
