// Add a readiness gate to the retained profile client without replacing its
// fields, API calls, identity resolver or save payloads. A blank form is not
// evidence that the saved profile is empty, and must never be submitted while
// the canonical profile read is pending or failed.
export function attachModelProfileReadiness(html) {
  // Self-contained so the same bounded adapter can be included in the pinned
  // live presentation bundle without rebuilding unrelated Production pages.
  const LOADING = "กำลังโหลดข้อมูลที่บันทึกไว้…";
  const READY = "โหลดข้อมูลเดิมแล้ว";
  const UNAVAILABLE = "ยังโหลดข้อมูลเดิมไม่ได้ กรุณาลองอีกครั้ง";

  function replaceOnce(input, anchor, replacement) {
    if (input.split(anchor).length !== 2) {
      throw new Error("model_profile_readiness_template_mismatch");
    }
    return input.replace(anchor, () => replacement);
  }

  const READ_START = 'async function loadProfile(){try{var d=await api("/v1/model/profile");profile=modelOf(d);';
  const READ_END = '$("#telegram-action").hidden=tg}catch(e){if(e.status===401)return reverify();';
  const PROFILE_SAVE = '$("#profile-form").onsubmit=async function(e){e.preventDefault();var p=';
  const AVAILABILITY_SAVE = 'async function saveAvailability(p){try{';

  const readinessClient = `var modelProfileReady=false;
function setModelProfileReadiness(state){
  modelProfileReady=state==="ready";
  $$("#profile-form input,#profile-form textarea,#profile-save,[data-status],#available-now").forEach(function(control){control.disabled=!modelProfileReady});
  $$("#profile-form,#screen-availability").forEach(function(section){section.setAttribute("data-model-profile-read-state",state);section.setAttribute("aria-busy",String(state==="loading"))});
  ["#profile-msg","#availability-msg"].forEach(function(selector){
    var message=$(selector);if(!message)return;
    message.textContent=state==="ready"?${JSON.stringify(READY)}:state==="loading"?${JSON.stringify(LOADING)}:${JSON.stringify(UNAVAILABLE)};
    if(state==="unavailable"){var retry=document.createElement("a");retry.setAttribute("href","");retry.setAttribute("data-model-profile-retry","");retry.textContent="โหลดข้อมูลอีกครั้ง";message.append(document.createTextNode(" · "),retry)}
  });
}
function validatedExistingModelProfile(data){
  var model=data&&data.model;
  if(data?.ok!==true||!model||typeof model!=="object"||Array.isArray(model)||typeof model.id!=="string"||!/^rec[A-Za-z0-9]+$/.test(model.id))throw new Error(${JSON.stringify(UNAVAILABLE)});
  var required=["height_cm","weight_kg","languages","skills_summary","experience_summary","available_now","availability_status"];
  var numberOrNull=function(value){return value===null||typeof value==="number"&&Number.isFinite(value)};
  if(!required.every(function(field){return Object.prototype.hasOwnProperty.call(model,field)})||
    !numberOrNull(model.height_cm)||!numberOrNull(model.weight_kg)||
    !Array.isArray(model.languages)||model.languages.some(function(value){return value!=="thai"&&value!=="english"})||
    typeof model.skills_summary!=="string"||typeof model.experience_summary!=="string"||
    typeof model.available_now!=="boolean"||typeof model.availability_status!=="string")throw new Error(${JSON.stringify(UNAVAILABLE)});
  return model;
}
async function readExistingModelProfile(){
  var controller=new AbortController(),deadline;
  var timeout=new Promise(function(_,reject){deadline=setTimeout(function(){controller.abort();reject(new Error(${JSON.stringify(UNAVAILABLE)}))},15000)});
  try{return await Promise.race([api("/v1/model/profile",{signal:controller.signal}),timeout])}finally{clearTimeout(deadline)}
}
`;

  if (typeof html !== "string") throw new TypeError("model_profile_readiness_html_required");

  // Render disabled controls before the inline client runs as well. Keep the
  // original elements and layout, including the retained availability buttons.
  for (const [tag, id] of [["input", "height"], ["input", "weight"], ["input", "lang-th"], ["input", "lang-en"], ["textarea", "skills"], ["textarea", "experience"]]) {
    const anchor = '<' + tag + ' id="' + id + '"';
    html = replaceOnce(html, anchor, anchor + " disabled");
  }
  for (const anchor of [
    '<button class="primary" id="profile-save"',
    '<button class="switch" id="available-now"',
    '<button data-status="available"',
    '<button data-status="busy"',
    '<button data-status="vacation"',
  ]) html = replaceOnce(html, anchor, anchor + " disabled");
  html = replaceOnce(html, '<form id="profile-form" class="form">', '<form id="profile-form" class="form" data-model-profile-read-state="loading" aria-busy="true">');
  for (const id of ["profile-msg", "availability-msg"]) {
    const anchor = '<div class="statusline" id="' + id + '"></div>';
    html = replaceOnce(html, anchor, '<div class="statusline" id="' + id + '" role="status" aria-live="polite">' + LOADING + "</div>");
  }

  html = replaceOnce(html, READ_START, readinessClient + 'async function loadProfile(){setModelProfileReadiness("loading");try{var d=await readExistingModelProfile();profile=validatedExistingModelProfile(d);');
  html = replaceOnce(html, READ_END, '$("#telegram-action").hidden=tg;setModelProfileReadiness("ready")}catch(e){setModelProfileReadiness("unavailable");if(e.status===401)return reverify();');
  html = replaceOnce(html, PROFILE_SAVE, '$("#profile-form").onsubmit=async function(e){e.preventDefault();if(!modelProfileReady)return;var p=');
  html = replaceOnce(html, AVAILABILITY_SAVE, 'async function saveAvailability(p){if(!modelProfileReady)return;try{');
  return html;
}
