import { resolveModelJobBoardNext } from "../../shared/model-job-board-links.mjs";
import {
  MODEL_R5_JOB_BOARD_PATH, MODEL_R5_ROOT, r5JobBoardOptions,
  r5JobBoardEntryUrl, r5JobBoardVerifyUrl, r5JobBoardHomeUrl,
} from "../../shared/model-r5-job-board-navigation.mjs";
import { MODEL_JSON_DEADLINE_RUNTIME } from "../../model-dashboard-presentation-worker/src/model-json-deadline-runtime.js";

const escape = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

export function stagingJobBoardOptions(url) {
  const keys = [...url.searchParams.keys()];
  if (keys.some(key => !["job_id", "lang"].includes(key)) ||
      keys.some(key => url.searchParams.getAll(key).length !== 1)) return null;
  if (url.searchParams.has("job_id") && !url.searchParams.get("job_id")) return null;
  if (url.searchParams.has("lang") && !url.searchParams.get("lang")) return null;
  try {
    return r5JobBoardOptions({ jobId: url.searchParams.get("job_id") || "", lang: url.searchParams.get("lang") || "th" });
  } catch { return null; }
}

export function isStagingJobBoardPath(path) {
  return path.replace(/\/$/, "") === MODEL_R5_JOB_BOARD_PATH;
}

export function stagingJobBoardHtml(options = {}) {
  const { jobId, lang } = r5JobBoardOptions(options);
  const next = resolveModelJobBoardNext({ job_id: jobId });
  const endpoint = new URL("https://mmdbkk.com/v1/model/job-board/handoff");
  if (jobId) endpoint.searchParams.set("job_id", jobId);
  endpoint.searchParams.set("next", next);
  const config = JSON.stringify({ endpoint: endpoint.pathname + endpoint.search, next,
    verify: r5JobBoardVerifyUrl({ jobId, lang }), lang }).replaceAll("<", "\\u003c");
  const copy = {
    th: ["กำลังเปิด Job Board", "กำลังเปิดงานที่คุณสนใจ…", "ลองเปิดอีกครั้ง", "กลับหน้าแรก", "ยังเปิด Job Board ไม่สำเร็จ ลองอีกครั้งได้"],
    en: ["Opening Job Board", "Opening the opportunity you selected…", "Try again", "Back to home", "Job Board could not be opened. Please try again."],
    zh: ["正在打开工作看板", "正在打开您选择的工作…", "重试", "返回首页", "暂时无法打开工作看板，请重试。"],
  }[lang];
  return `<!doctype html><html lang="${lang === "zh" ? "zh-CN" : lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Job Board · MY MODEL</title><link rel="stylesheet" href="${MODEL_R5_ROOT}/assets/r5-home.css"><link rel="stylesheet" href="${MODEL_R5_ROOT}/assets/r5-worker.css"></head><body data-fold-world="neutral"><main class="model-v1-app qa-r5" data-r5-job-board-entry><div class="neutral"><h1>${copy[0]}</h1><p id="r5-board-status" role="status">${copy[1]}</p><p><a id="r5-board-retry" href="${escape(r5JobBoardEntryUrl({ jobId, lang }))}" hidden>${copy[2]}</a></p><a href="${escape(r5JobBoardHomeUrl({ lang }))}">${copy[3]}</a></div></main><script data-r5-job-board-handoff>
(async function(config){
  "use strict";
  var left=false;
  window.addEventListener("pagehide",function(){left=true;});
  window.addEventListener("pageshow",function(event){if(event.persisted)window.location.reload();});
  ${MODEL_JSON_DEADLINE_RUNTIME}
  try{
    var response=await boundedFetch(config.endpoint,{method:"GET",credentials:"include",cache:"no-store",redirect:"error",headers:{accept:"application/json"}},15000);
    var data=await response.json().catch(function(){return null;});
    if(left)return;
    if(response.status===401||response.status===403&&/^model_session_(required|invalid|expired)$/.test(String(data&&data.error||""))){window.location.replace(config.verify);return;}
    if(!response.ok||!data||data.ok!==true||typeof data.redirect_url!=="string")throw new Error("handoff_unavailable");
    var destination=new URL(data.redirect_url);
    var expected=new URL(config.next);
    if(destination.origin!==expected.origin||destination.pathname!==expected.pathname||destination.username||destination.password||destination.hash||
      destination.searchParams.getAll("mmd_job_board_handoff").length!==1||!destination.searchParams.get("mmd_job_board_handoff")||
      Array.from(destination.searchParams.keys()).some(function(key){return key!=="mmd_job_board_handoff";}))throw new Error("handoff_invalid");
    destination.searchParams.set("model_ui","r5");
    destination.searchParams.set("lang",config.lang);
    if(!left)window.location.replace(destination.toString());
  }catch(_){
    if(left)return;
    document.getElementById("r5-board-status").textContent=${JSON.stringify(copy[4])};
    document.getElementById("r5-board-retry").hidden=false;
  }
})(${config});
</script></body></html>`;
}
