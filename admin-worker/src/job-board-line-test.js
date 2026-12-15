// Owner action only. Events verifies the same binding independently and owns
// the fixed no-job message. Neither a LINE destination nor text is accepted.
export async function sendJobBoardLineTest(env, input) {
  const unavailable = {ok:false,status:'line_runtime_unavailable'};
  const unverified = {ok:false,status:'contact_unverified'};
  const model = input?.model_record_id, operation = input?.operation_id;
  if (typeof model !== 'string' || !/^rec[A-Za-z0-9]{14,24}$/.test(model) ||
      typeof operation !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(operation) ||
      Object.keys(input).length !== 2) return unverified;
  const auth = String(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY || '').trim();
  if (!env.EVENTS_WORKER?.fetch || !auth || !env.AIRTABLE_API_KEY) return unavailable;
  const base = env.AIRTABLE_BASE_ID || 'appsV1ILPRfIjkaYg';
  const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || 'Models';
  let row;
  try {
    const res = await (env.AIRTABLE_FETCH || fetch)('https://api.airtable.com/v0/' + encodeURIComponent(base) +
      '/' + encodeURIComponent(table) + '/' + model, {
      headers:{authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'error', signal:AbortSignal.timeout(6000),
    });
    if (!res.ok) return res.status === 404 ? unverified : unavailable;
    row = await res.json();
  } catch { return unavailable; }
  const to = row?.fields?.[env.AT_MODELS__LINE_USER_ID || 'line_user_id'];
  if (row?.id !== model || typeof to !== 'string' || !/^U[0-9a-f]{32}$/i.test(to.trim())) return unverified;
  const recipient = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(to.trim()))),
    byte => byte.toString(16).padStart(2,'0')).join('');
  try {
    const res = await env.EVENTS_WORKER.fetch(new Request('https://events-worker.internal/__internal/model/job-board/line', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(16000),
      headers:{'content-type':'application/json','x-mmd-service-caller':'admin-worker','x-internal-token':auth},
      body:JSON.stringify({kind:'qa',model_record_id:model,operation_id:operation,recipient_hash:recipient}),
    }));
    const data = await res.json().catch(()=>null);
    if (res.ok && data?.ok === true && data.status === 'sent') return {ok:true,status:'sent'};
    if (data?.ok === false && /^(contact_unverified|line_runtime_unavailable|line_http_[45][0-9]{2})$/.test(data.status)) {
      return {ok:false,status:data.status};
    }
    if ([401,403,404].includes(res.status)) return unavailable;
  } catch { /* Transport may have completed. Reuse the operation ID on retry. */ }
  return {ok:false,status:'line_uncertain'};
}
