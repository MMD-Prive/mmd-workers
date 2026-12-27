import { cleanModelJobBoardJobId, resolveModelJobBoardNext } from "./model-job-board-links.mjs";

// Presentation-only destinations. None of these values chooses a Model or a
// confirmed Session; the existing authenticated APIs retain that authority.
export const MODEL_R5_ORIGIN = "https://mmdbkk.com";
export const MODEL_R5_ROOT = "/sigil/model/dashboard/r5-qa";
export const MODEL_R5_JOB_BOARD_PATH = `${MODEL_R5_ROOT}/job-board`;
export const MODEL_R5_BOARD_PARAM = "model_ui";
const languages = new Set(["th", "en", "zh"]);

export function r5JobBoardOptions({ jobId = "", lang = "th" } = {}) {
  if (typeof jobId !== "string" || jobId && cleanModelJobBoardJobId(jobId) !== jobId ||
      !languages.has(lang)) throw new Error("model_r5_job_board_navigation_invalid");
  return { jobId, lang };
}

export function readR5JobBoardContext(input) {
  let url;
  try { url = new URL(typeof input === "string" ? input : input.url || input.href); } catch { return null; }
  if (url.searchParams.getAll(MODEL_R5_BOARD_PARAM).length !== 1 ||
      url.searchParams.get(MODEL_R5_BOARD_PARAM) !== "r5" ||
      url.searchParams.getAll("lang").length > 1) return null;
  const lang = url.searchParams.get("lang") || "th";
  return languages.has(lang) ? { lang } : null;
}

export function r5JobBoardEntryUrl(options = {}) {
  const { jobId, lang } = r5JobBoardOptions(options);
  const url = new URL(MODEL_R5_JOB_BOARD_PATH, MODEL_R5_ORIGIN);
  if (jobId) url.searchParams.set("job_id", jobId);
  url.searchParams.set("lang", lang);
  return url.toString();
}

export function r5JobBoardVerifyUrl(options = {}) {
  const { jobId, lang } = r5JobBoardOptions(options);
  const url = new URL(MODEL_R5_ROOT, MODEL_R5_ORIGIN);
  url.searchParams.set("flow", "verify");
  url.searchParams.set("return_to", "job_board");
  if (jobId) url.searchParams.set("job_id", jobId);
  url.searchParams.set("lang", lang);
  return url.toString();
}

export function r5JobBoardPublicUrl(options = {}) {
  const { jobId, lang } = r5JobBoardOptions(options);
  const url = new URL(resolveModelJobBoardNext({ job_id: jobId }));
  url.searchParams.set(MODEL_R5_BOARD_PARAM, "r5");
  url.searchParams.set("lang", lang);
  return url.toString();
}

export function r5JobBoardHomeUrl({ lang = "th" } = {}) {
  r5JobBoardOptions({ lang });
  return `${MODEL_R5_ORIGIN}${MODEL_R5_ROOT}/fold?lang=${lang}`;
}

export function r5JobBoardPhotosUrl(options = {}) {
  const { jobId, lang } = r5JobBoardOptions(options);
  const url = new URL(`${MODEL_R5_ROOT}/photos`, MODEL_R5_ORIGIN);
  url.searchParams.set("return_to", "job_board");
  if (jobId) url.searchParams.set("job_id", jobId);
  url.searchParams.set("lang", lang);
  return url.toString();
}
