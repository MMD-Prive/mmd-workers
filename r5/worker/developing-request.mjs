// Developing-only intake. A display name filters a request, never an assignment.
// These records are deliberately separate from claims and cannot authorize a job.
const slot = 'developing:unmatched:v1';
const lifetime = 24*60*60*1000;
const reply = (status, data={}) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function intakeEnabled(env) {
  return env.VERIFY_FOLD_DEVELOPING_ENABLED === 'true' &&
    env.VERIFY_FOLD_REQUEST_LABEL === 'Hiright';
}
function requestStore(env,operation,body) {
  const stub=env.VERIFY_FOLD_DEVELOPING_QUEUE.getByName(slot);
  return stub.fetch('https://verify-fold-queue.internal/'+operation,{method:'POST',body:JSON.stringify(body)});
}

// Called after the existing server-side LINE validation. No client-supplied profile fields.
const isPhone=ua=>/\biPhone\b/i.test(ua??'');
const lane=row=>row.device??'android'; // v26 records predate the device field.
const phoneLabel='Per MMD';
// The iPhone reviewer is the only prelinked tester in this isolated QA directory.
// Refuse ambiguity or a missing mapping. A display name cannot select an account.
function phoneModel(env,accountRef) {
  const map=env.QA_MODEL_BY_REF??{};
  const id=map[accountRef.slice(0,32)];
  return Object.keys(map).length===1 && typeof id==='string' && id ? id : null;
}
export async function requestLink(env, verifiedName, accountRef, userAgent) {
  const device=isPhone(userAgent)?'iphone':'android';
  if (!intakeEnabled(env) || !/^[0-9a-f]{64}$/.test(accountRef)) return null;
  if (device==='iphone') {
    if (!phoneModel(env,accountRef)) return null;
  } else if (typeof verifiedName!=='string' ||
      verifiedName.trim().toLowerCase()!==env.VERIFY_FOLD_REQUEST_LABEL.toLowerCase() ||
      env.QA_MODEL_BY_REF?.[accountRef.slice(0,32)]) return null;
  const res=await requestStore(env,'request-link',{accountRef,device});
  if (!res.ok) throw Error('request_unavailable');
  return device==='iphone'?'linked_trial':'awaiting_match';
}

export async function requestStatus(env) {
  const r=await requestStore(env,'unmatched',{});
  if (!r.ok) return reply(503);
  const {requests}=await r.json();
  return reply(200,{items:[],next:null,unmatched:requests.map(row=>({label:row.device==='iphone'?phoneLabel:env.VERIFY_FOLD_REQUEST_LABEL,...row}))});
}

// A trial never changes the model directory or the approval of a model claim.
export async function offerTrial(env, selection) {
  if (!intakeEnabled(env) || !Number.isSafeInteger(selection?.at) || typeof selection.review!=='string') return reply(400);
  const {at,review,device='android'}=selection;
  if (!['android','iphone'].includes(device)) return reply(400);
  return requestStore(env,'offer-trial',{at,review,device});
}

export async function intakeStorage(storage,operation,accountRef,data={}) {
  if (!['/request-link','/unmatched','/offer-trial','/my-trial','/accept-trial'].includes(operation)) return null;
  const now=Date.now();
  const pending=(await storage.get('unmatched')??[]).filter(row=>row.at+lifetime>now);
  if (operation==='/request-link') {
    if (!/^[a-f0-9]{64}$/.test(accountRef??'')) return reply(400);
    const device=lane(data);
    const existing=pending.find(r=>r.accountRef===accountRef);
    if (existing && lane(existing)!==device) return reply(409);
    if (!existing) {
      if (pending.length>=5) return reply(409);
      pending.push({accountRef,at:now,device});
    }
  }
  let result={queued:true};
  if (operation==='/unmatched') {
    result={requests:pending.map(row=>{
      if (!row.review) row.review=crypto.randomUUID();
      return {device:lane(row),at:row.at,review:row.review,stage:row.trial?.acceptedAt?'accepted':row.trial?'offered':'pending',
        acceptedAt:row.trial?.acceptedAt,openedAt:row.trial?.openedAt,seenAt:row.trial?.seenAt,
        requests:row.trial?.requests};
    })};
  }
  if (operation==='/offer-trial') {
    const matches=pending.filter(row=>lane(row)===lane(data));
    const [row]=matches;
    if (matches.length!==1 || row.at!==data.at || !row.review ||
        data.review!==row.review || row.trial) return reply(409);
    row.trial={id:'qa_trial_'+crypto.randomUUID(),openedAt:now,requests:0};
    result={offered:true};
  }
  if (operation==='/my-trial' || operation==='/accept-trial') {
    if (!/^[a-f0-9]{64}$/.test(accountRef??'')) return reply(403);
    const row=pending.find(r=>r.accountRef===accountRef);
    const iphone=data.device==='iphone';
    const trial=row && lane(row)===lane(data)?row.trial:null;
    if (!trial) return reply(404);
    const revision=iphone?'iphone-v1':'android-v1';
    if (operation==='/accept-trial') {
      if (data.id!==trial.id || data.revision!==revision) return reply(409);
      // Count matching submissions, including retries, separately from the single acceptance.
      if (trial.requests!==undefined) trial.requests++;
      if (!trial.acceptedAt) {
        trial.acceptedAt=now;
        trial.revision=data.revision;
      }
    }
    if (data.seen===trial.id && trial.acceptedAt && !trial.seenAt) trial.seenAt=now;
    result={id:trial.id,revision,accepted:!!trial.acceptedAt,openedAt:trial.openedAt};
  }
  await storage.put('unmatched',pending);
  if (pending.length && storage.setAlarm) await storage.setAlarm(pending[0].at+lifetime);
  return reply(200,result);
}

const consolePath='/sigil/model/console/fold/job';
export async function trialRoute(request,env,ctx,readSession,foldJobPage) {
  const url=new URL(request.url);
  const consoleView=url.pathname===consolePath && url.searchParams.get('session_id')?.startsWith('qa_trial_');
  if (!consoleView && url.pathname!=='/qa/model/trial') return null;
  if (!intakeEnabled(env) || url.origin!=='https://my-model-developing-console-qa.malemodel-bkk.workers.dev') return reply(404);
  const accept=request.method==='POST' && !consoleView;
  if (!accept && request.method!=='GET') return reply(405);
  if (accept && (request.headers.get('Origin')!==url.origin ||
      request.headers.get('Content-Type')?.split(';')[0]!=='application/json')) return reply(403);
  const session=await readSession(request,env);
  if (!/^[0-9a-f]{64}$/.test(session?.accountRef??'')) return reply(401);
  const accountRef=session.accountRef;
  const device=isPhone(request.headers.get('User-Agent'))?'iphone':'android';
  if (device==='iphone') {
    if (session.error || !session.modelId || phoneModel(env,accountRef)!==session.modelId) return reply(401);
  } else if (session.error!=='model_link_pending' || session.modelId) return reply(401);
  const input=accept?await request.json().catch(()=>null):null;
  const res=await requestStore(env,accept?'accept-trial':'my-trial',{accountRef,device,id:input?.id,revision:input?.revision});
  if (!consoleView || !res.ok) return res;
  const trial=await res.json();
  if (!trial.accepted || url.searchParams.getAll('session_id').length!==1 ||
      trial.id!==url.searchParams.get('session_id')) return reply(404);
  // Feed only a synthetic job to the existing R5 renderer. Never call a real job service.
  const job={session_id:trial.id,model_work_lane:'private_model',status:'confirmed',job_type:'QA · งานทดสอบเท่านั้น',
    location_name:'ห้องจำลอง · ไม่ต้องเดินทาง',client_name:'ผู้ทดสอบ',pay_model_thb:5000,allowed_actions:[]};
  const page=await foldJobPage(request,env,{fetch:async()=>reply(200,{ok:true,model:{jobs:[job]}})},ctx);
  if (page?.ok) await requestStore(env,'my-trial',{accountRef,device,seen:trial.id});
  return page??reply(404);
}
