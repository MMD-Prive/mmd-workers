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
export async function requestLink(env, verifiedName, accountRef) {
  if (!intakeEnabled(env) || typeof verifiedName !== 'string' ||
      verifiedName.trim().toLowerCase() !== env.VERIFY_FOLD_REQUEST_LABEL.toLowerCase() ||
      !/^[0-9a-f]{64}$/.test(accountRef) || env.QA_MODEL_BY_REF?.[accountRef.slice(0,32)]) return null;
  const res=await requestStore(env,'request-link',{accountRef});
  if (!res.ok) throw Error('request_unavailable');
  return 'awaiting_match';
}

export async function requestStatus(env) {
  const r=await requestStore(env,'unmatched',{});
  if (!r.ok) return reply(503);
  const {times}=await r.json();
  return reply(200,{items:[],next:null,unmatched:times.map(at=>({label:env.VERIFY_FOLD_REQUEST_LABEL,at}))});
}

export async function intakeStorage(storage,operation,accountRef) {
  if (operation !== '/request-link' && operation !== '/unmatched') return null;
  const now=Date.now();
  const pending=(await storage.get('unmatched')??[]).filter(row=>row.at+lifetime>now);
  if (operation==='/request-link') {
    if (!/^[a-f0-9]{64}$/.test(accountRef??'')) return reply(400);
    if (!pending.some(r=>r.accountRef===accountRef)) {
      if (pending.length>=5) return reply(409);
      pending.push({accountRef,at:now});
    }
  }
  await storage.put('unmatched',pending);
  if (pending.length && storage.setAlarm) await storage.setAlarm(pending[0].at+lifetime);
  return reply(200,operation==='/unmatched'?{times:pending.map(row=>row.at)}:{queued:true});
}
