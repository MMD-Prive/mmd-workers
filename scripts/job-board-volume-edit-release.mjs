// Restore merged PR #3711 over the observed Production artifacts only.
// Admin already contains the reviewed UI. Public Access and Admin remain read-only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {release,validatePlan} from './job-board-coordinated-release.mjs';
export const pins = [
  {
    "name": "public-access-worker",
    "deploy": "54c515ff-a743-4df1-806a-a730727bc4b2",
    "base": "598af0c9-9068-457c-bb81-918939e3d40b",
    "latest": "598af0c9-9068-457c-bb81-918939e3d40b",
    "entry": "index.js",
    "hash": "d08fa15da402795c5bdbc292efad30cfa1fc69f7bdf85b08a0e370e4fabfdb1d",
    "count": 12,
    "expected": "d08fa15da402795c5bdbc292efad30cfa1fc69f7bdf85b08a0e370e4fabfdb1d"
  },
  {
    "name": "partner-shortlist-worker",
    "deploy": "b75d51e0-46ab-41fb-ac19-62e20f52459f",
    "base": "64f4cf2d-cacf-477e-b7bf-d710e11f5090",
    "latest": "64f4cf2d-cacf-477e-b7bf-d710e11f5090",
    "entry": "worker.js",
    "hash": "5d885a01f8833fbe7f1c23cfc81cc4f7a7533897730ca430d5b775dbab6f355a",
    "count": 5,
    "expected": "4281b844271aaf4dbb23567d3be10f50eff6b60c06b93f9b83153df92201de9b"
  },
  {
    "name": "admin-worker",
    "deploy": "88cb2b42-b287-4cc6-98fc-dced802869e7",
    "base": "78ead94e-9454-41fa-91d9-19278eab55ef",
    "latest": "78ead94e-9454-41fa-91d9-19278eab55ef",
    "entry": "admin-login-hero-worker.js",
    "hash": "1f74541cefef6eeddb718e2edd47772445a8ed01739d4f1ade201a4b6e84be74",
    "count": 153,
    "expected": "1f74541cefef6eeddb718e2edd47772445a8ed01739d4f1ade201a4b6e84be74",
    "readOnly": true
  },
  {
    "name": "immigrate-worker",
    "deploy": "b9db0fd8-cb6e-4bc2-87cf-74d353ef6bd7",
    "base": "1e30c738-bab7-472d-9792-f0decad9362d",
    "latest": "1e30c738-bab7-472d-9792-f0decad9362d",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "36179e590dee368fd7dc9c301943b88c098a5d3a2a7db84857e04ffcdf065828",
    "count": 36,
    "expected": "c1c8e748bc03defc302571ad80da836b5949784e58608b83de4938687812a408"
  }
];
validatePlan(pins);
const base = '85fcacde1c67d903d24e37fa65cb7dd135ec44ec';
const reviewed = '33f4be15fcab8c7bc3232bb6a53de3ba0f1be4a5';
const edits = {
  "partner-shortlist-worker": [
    {
      "before": "      participant.receipts.every(receipt => participant.role === \"primary\" && object(receipt.shareLink)));\n}\n\nasync function ownerSelectionUpdate(request, env, h, cookie, firstEntry, input) {\n  if (!firstEntry) fail(\"not_found\", 404);\n  const appending = input.action === \"append_volume\";\n  const preparing = input.action === \"prepare_candidates\";\n  const allowed = [\"action\", \"record_id\", \"operation_id\", \"selection_version\", ...(appending ? [\"candidates\"] : preparing ? [\"candidates\", \"remove_model_ids\"] : [\"deadlines\", \"job_schedule\"])];\n  if (input.action === \"fulfill_revision\") allowed.push(\"revision_request_id\", \"candidates\", \"brief\");\n  if (Object.keys(input).some(key => !allowed.includes(key)) || input.selection_version === undefined) fail(\"invalid_selection_update\");",
      "after": "      participant.receipts.every(receipt => participant.role === \"primary\" && object(receipt.shareLink)));\n}\n\n// Vol. 2 model-list edit: owner may add or remove models on the existing link\n// as long as nobody has sent an answer back to MMD. It never uses a customer\n// revision round, and removed models also leave every participant's stars.\nfunction canEditModels(value, requireSecondVolume = true) {\n  return (!requireSecondVolume || hasSecondVolume(value)) && active(value) && REF.test(value.sourceJobId || \"\") &&\n    value.models.every(model => model.jobId === value.sourceJobId) &&\n    !value.paymentLink && !value.finalization && !pendingRevision(value) &&\n    Date.now() < Date.parse(deadlines(value).customerReturnAt) &&\n    value.participants.every(participant => participant.status === \"pending\" && participant.response === null &&\n      participant.queueRequest == null && participant.profile == null);\n}\n\nasync function ownerSelectionUpdate(request, env, h, cookie, firstEntry, input) {\n  if (!firstEntry) fail(\"not_found\", 404);\n  const appending = input.action === \"append_volume\";\n  const editing = input.action === \"edit_models\";\n  const preparing = input.action === \"prepare_candidates\" || editing;\n  const allowed = [\"action\", \"record_id\", \"operation_id\", \"selection_version\", ...(appending ? [\"candidates\"] : preparing ? [\"candidates\", \"remove_model_ids\"] : [\"deadlines\", \"job_schedule\"])];\n  if (input.action === \"fulfill_revision\") allowed.push(\"revision_request_id\", \"candidates\", \"brief\");\n  if (Object.keys(input).some(key => !allowed.includes(key)) || input.selection_version === undefined) fail(\"invalid_selection_update\");"
    },
    {
      "before": "      return json({ok: true, item: ownerProjection(value), receipt_id: prior.id, duplicate: true});\n    }\n    if (appending && !canAppendVolume(value)) fail(\"volume_closed\", 409);\n    if (preparing && !canPrepareCandidates(value)) fail(\"preparation_closed\", 409);\n    if (value.finalization) fail(\"selection_finalized\", 409);\n    assertVersion(value, version);\n    if ((value.ownerReceipts || []).length >= MAX_RECEIPTS) fail(\"submission_limit\", 429);",
      "after": "      return json({ok: true, item: ownerProjection(value), receipt_id: prior.id, duplicate: true});\n    }\n    if (appending && !canAppendVolume(value)) fail(\"volume_closed\", 409);\n    if (editing && !canEditModels(value)) fail(\"edit_closed\", 409);\n    if (preparing && !editing && !canPrepareCandidates(value)) fail(\"preparation_closed\", 409);\n    if (value.finalization) fail(\"selection_finalized\", 409);\n    assertVersion(value, version);\n    if ((value.ownerReceipts || []).length >= MAX_RECEIPTS) fail(\"submission_limit\", 429);"
    },
    {
      "before": "      ...value, ...(preparing ? {} : {deadlines: nextDeadlines, jobSchedule: schedule === undefined ? value.jobSchedule || null : schedule, brief: revisedBrief || value.brief}),\n      models: [...retainedModels, ...(newModels || [])], revisionRequests,\n      selectionVersion: nextVersion,\n      participants: !preparing && changed ? value.participants.map(p => ({...p, queueRequest: null,\n        // A deadline edit changes the concurrency token, not the saved choice.\n        // Never promote a response already stale from an earlier model/brief edit.\n        response: !selectionChanged && p.response && responseVersion(p) === selectionVersion(value)",
      "after": "      ...value, ...(preparing ? {} : {deadlines: nextDeadlines, jobSchedule: schedule === undefined ? value.jobSchedule || null : schedule, brief: revisedBrief || value.brief}),\n      models: [...retainedModels, ...(newModels || [])], revisionRequests,\n      selectionVersion: nextVersion,\n      participants: editing ? value.participants.map(p => ({...p,\n        starredModelIds: (p.starredModelIds || []).filter(id => !(input.remove_model_ids || []).includes(id))})) :\n        !preparing && changed ? value.participants.map(p => ({...p, queueRequest: null,\n        // A deadline edit changes the concurrency token, not the saved choice.\n        // Never promote a response already stale from an earlier model/brief edit.\n        response: !selectionChanged && p.response && responseVersion(p) === selectionVersion(value)"
    },
    {
      "before": "    // A slow media read cannot use a stale source consent or bypass link closure.\n    await assertAccessible(env, next);\n    if (appending && !canAppendVolume(value)) fail(\"volume_closed\", 409);\n    if (preparing && !canPrepareCandidates(next)) fail(\"preparation_closed\", 409);\n    if (input.deadlines !== undefined) deadlineInput(input.deadlines, value.expiresAt);\n    if (input.action === \"fulfill_revision\") assertDeadline(next, value.participants.find(p => p.role === \"primary\"));\n    validateSelectionSettings(next);",
      "after": "    // A slow media read cannot use a stale source consent or bypass link closure.\n    await assertAccessible(env, next);\n    if (appending && !canAppendVolume(value)) fail(\"volume_closed\", 409);\n    if (editing && !canEditModels(next, false)) fail(\"edit_closed\", 409);\n    if (preparing && !editing && !canPrepareCandidates(next)) fail(\"preparation_closed\", 409);\n    if (input.deadlines !== undefined) deadlineInput(input.deadlines, value.expiresAt);\n    if (input.action === \"fulfill_revision\") assertDeadline(next, value.participants.find(p => p.role === \"primary\"));\n    validateSelectionSettings(next);"
    },
    {
      "before": "    ...(requestActive && canReissue(value) ? {can_reissue: true} : {}),\n    can_append_volume: requestActive && canAppendVolume(value),\n    can_prepare_candidates: requestActive && canPrepareCandidates(value),\n    expires_at: value.expiresAt, request_active: requestActive, revision: value.revision, brief: {...value.brief},\n    models: value.models.map(m => ({\n      ...(m.volume === 2 ? {volume: 2} : {}), id: m.id, name: m.name, job_id: m.jobId, application_ref: m.applicationRef,",
      "after": "    ...(requestActive && canReissue(value) ? {can_reissue: true} : {}),\n    can_append_volume: requestActive && canAppendVolume(value),\n    can_prepare_candidates: requestActive && canPrepareCandidates(value),\n    can_edit_models: requestActive && canEditModels(value),\n    expires_at: value.expiresAt, request_active: requestActive, revision: value.revision, brief: {...value.brief},\n    models: value.models.map(m => ({\n      ...(m.volume === 2 ? {volume: 2} : {}), id: m.id, name: m.name, job_id: m.jobId, application_ref: m.applicationRef,"
    },
    {
      "before": "  if (url.pathname.replace(/\\/+$/, \"\") !== OWNER) fail(\"not_found\", 404);\n  if (![\"GET\", \"POST\"].includes(request.method)) fail(\"method_not_allowed\", 405);\n  const input = request.method === \"GET\" ? {action: \"inspect\", record_id: url.searchParams.get(\"record_id\")} : await h.body(request);\n  if (![\"inspect\", \"generate\", \"reissue\", \"revoke\", \"rotate_link\", \"attach_payment\", \"configure\", \"fulfill_revision\", \"prepare_candidates\", \"append_volume\"].includes(input.action)) fail(\"invalid_action\");\n  const scope = await ownerScope(request, env, h, cookie, input.record_id);\n  const id = await idFor(h, scope.canonical_client_id, scope.request_id);\n  let existing = await read(env, h, id, false);",
      "after": "  if (url.pathname.replace(/\\/+$/, \"\") !== OWNER) fail(\"not_found\", 404);\n  if (![\"GET\", \"POST\"].includes(request.method)) fail(\"method_not_allowed\", 405);\n  const input = request.method === \"GET\" ? {action: \"inspect\", record_id: url.searchParams.get(\"record_id\")} : await h.body(request);\n  if (![\"inspect\", \"generate\", \"reissue\", \"revoke\", \"rotate_link\", \"attach_payment\", \"configure\", \"fulfill_revision\", \"prepare_candidates\", \"edit_models\", \"append_volume\"].includes(input.action)) fail(\"invalid_action\");\n  const scope = await ownerScope(request, env, h, cookie, input.record_id);\n  const id = await idFor(h, scope.canonical_client_id, scope.request_id);\n  let existing = await read(env, h, id, false);"
    },
    {
      "before": "    fail(\"revision_conflict\", 409);\n  }\n  if (scope.active === false) fail(\"link_closed\", 410);\n  if ([\"configure\", \"fulfill_revision\", \"prepare_candidates\", \"append_volume\"].includes(input.action)) return ownerSelectionUpdate(request, env, h, cookie, existing, input);\n  if (input.action === \"attach_payment\") {\n    if (input.reviewed !== true || !/^[-\\w]{1,180}$/.test(input.session_id || \"\") ||\n        !Array.isArray(input.payable_model_ids) || !input.payable_model_ids.length ||",
      "after": "    fail(\"revision_conflict\", 409);\n  }\n  if (scope.active === false) fail(\"link_closed\", 410);\n  if ([\"configure\", \"fulfill_revision\", \"prepare_candidates\", \"edit_models\", \"append_volume\"].includes(input.action)) return ownerSelectionUpdate(request, env, h, cookie, existing, input);\n  if (input.action === \"attach_payment\") {\n    if (input.reviewed !== true || !/^[-\\w]{1,180}$/.test(input.session_id || \"\") ||\n        !Array.isArray(input.payable_model_ids) || !input.payable_model_ids.length ||"
    }
  ],
  "immigrate-worker": [
    {
      "before": "          autoAddPending=false;volume.open=true;queueMicrotask(()=>{if(volume.isConnected)load.click();});\n        }\n      }\n      if(item.can_prepare_candidates===true&&section.dataset.jbIntent!=='volume'){\n        const preparation=node('details'),send=node('button','บันทึกการแก้ไข Presentation');\n        preparation.className='curated-revision';preparation.dataset.curatedPreparation='true';send.type='button';send.className='curated-primary';\n        const remove=new Set(),retained=()=>item.models.filter(model=>!remove.has(model.id));\n        const existing=node('div'),remaining=node('p');remaining.textContent='เก็บไว้ '+item.models.length+' โมเดล';",
      "after": "          autoAddPending=false;volume.open=true;queueMicrotask(()=>{if(volume.isConnected)load.click();});\n        }\n      }\n      if((item.can_prepare_candidates===true||item.can_edit_models===true)&&section.dataset.jbIntent!=='volume'){\n        const preparation=node('details'),send=node('button',item.can_edit_models===true?'บันทึกรายชื่อ Vol. 2':'บันทึกการแก้ไข Presentation'),saveAction=item.can_edit_models===true?'edit_models':'prepare_candidates';\n        preparation.className='curated-revision';preparation.dataset.curatedPreparation='true';send.type='button';send.className='curated-primary';\n        const remove=new Set(),retained=()=>item.models.filter(model=>!remove.has(model.id));\n        const existing=node('div'),remaining=node('p');remaining.textContent='เก็บไว้ '+item.models.length+' โมเดล';"
    },
    {
      "before": "          label.append(check,document.createTextNode(' นำออก · '+model.name));existing.append(label);\n        }\n        const {extra,load,includeLabel}=additionalCandidates(item,preparation,retained,true);\n        preparation.append(node('summary','แก้รายชื่อ Presentation'),node('p','ติ๊กคนที่จะนำออก หรือเลือกคนใหม่เพิ่ม แล้วบันทึก · ใช้ลิงก์เดิม · ไม่ใช้รอบขอปรับของลูกค้า'),existing,remaining,includeLabel,load,extra,send);\n        send.onclick=()=>{\n          const candidates=selectedCandidates(extra),error=candidateError(candidates,retained());\n          if(error||(!candidates.length&&!remove.size)){status.textContent=error||'เลือกคนที่จะนำออกหรือเพิ่มคนใหม่ก่อนบันทึก';return;}\n          if(!retained().length&&!candidates.length){status.textContent='ต้องเหลืออย่างน้อย 1 โมเดลใน Presentation';return;}\n          perform('prepare_candidates',operation('prepare_candidates',{candidates,...(remove.size?{remove_model_ids:[...remove]}:{})}));\n        };\n        result.append(preparation);\n        if(autoAddPending&&section.dataset.jbIntent!=='volume'){autoAddPending=false;preparation.open=true;queueMicrotask(()=>{if(preparation.isConnected)load.click();});}",
      "after": "          label.append(check,document.createTextNode(' นำออก · '+model.name));existing.append(label);\n        }\n        const {extra,load,includeLabel}=additionalCandidates(item,preparation,retained,true);\n        preparation.append(node('summary',item.can_edit_models===true?'แก้รายชื่อโมเดล Vol. 2':'แก้รายชื่อ Presentation'),node('p',item.can_edit_models===true?'ติ๊กคนที่จะนำออก หรือเลือกคนใหม่เพิ่ม แล้วบันทึก · ใช้ลิงก์เดิม · ไม่นับรอบขอปรับ · ★ ของคนที่นำออกจะหายไป · แก้ได้จนกว่าจะมีคนส่งคำตอบกลับ':'ติ๊กคนที่จะนำออก หรือเลือกคนใหม่เพิ่ม แล้วบันทึก · ใช้ลิงก์เดิม · ไม่ใช้รอบขอปรับของลูกค้า'),existing,remaining,includeLabel,load,extra,send);\n        send.onclick=()=>{\n          const candidates=selectedCandidates(extra),error=candidateError(candidates,retained());\n          if(error||(!candidates.length&&!remove.size)){status.textContent=error||'เลือกคนที่จะนำออกหรือเพิ่มคนใหม่ก่อนบันทึก';return;}\n          if(!retained().length&&!candidates.length){status.textContent='ต้องเหลืออย่างน้อย 1 โมเดลใน Presentation';return;}\n          perform(saveAction,operation(saveAction,{candidates,...(remove.size?{remove_model_ids:[...remove]}:{})}));\n        };\n        result.append(preparation);\n        if(autoAddPending&&section.dataset.jbIntent!=='volume'){autoAddPending=false;preparation.open=true;queueMicrotask(()=>{if(preparation.isConnected)load.click();});}"
    }
  ]
};
const paths = {
  'partner-shortlist-worker':'partner-shortlist-worker/src/curated-presentation.js',
  'immigrate-worker':'admin-worker/src/applicant-matching-page.js'
};
function swap(code,before,after){
  const parts=code.split(before);
  assert.equal(parts.length,2,'reviewed hunk must match exactly once');
  return parts.join(after);
}
function patch(name,code){
  assert.ok(Object.hasOwn(edits,name),'read-only worker');
  for(const {before,after} of edits[name]){
    const escaped = name==='immigrate-worker';
    code=swap(code,escaped?JSON.stringify(before).slice(1,-1):before,escaped?JSON.stringify(after).slice(1,-1):after);
  }
  return code;
}
if(process.argv[2]==='--test-bundle'){
  for(const [name,path] of Object.entries(paths)){
    const get=ref=>execFileSync('git',['show',ref+':'+path],{encoding:'utf8'});
    let proof=get(base);
    for(const {before,after} of edits[name])proof=swap(proof,before,after);
    assert.equal(proof,get(reviewed),'only reviewed #3711 changes');
    const fixture=key=>edits[name].map(h=>name==='immigrate-worker'?JSON.stringify(h[key]).slice(1,-1):h[key]).join('\n');
    assert.equal(patch(name,fixture('before')),fixture('after'));
    assert.throws(()=>patch(name,fixture('after')));
  }
  for(const name of ['admin-worker','public-access-worker'])assert.throws(()=>patch(name,''));
}else{
  assert.deepEqual(process.argv.slice(2),['--execute-approved']);
  await release({pins,patch,message:'Restore merged Job Board #3711 edit models on existing presentation',receiptName:'job-board-volume-edit-receipt.json'});
}
