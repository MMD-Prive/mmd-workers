// Private service endpoint. LINE recipients come from Models, never from a
// client, free-text LINE alias, or an ID forwarded by the calling service.
export const JOB_BOARD_MODEL_LINE_PATH = '/__internal/model/job-board/line';

const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
const text = value => typeof value === 'string' ? value.trim() : '';
const response = (status, code = 200) => Response.json({ok:status === 'sent', status}, {
  status:code, headers:{'cache-control':'no-store'},
});
const ref = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(value);
const exact = (body, fields) => Object.keys(body).length === fields.length && fields.every(key => typeof body[key] === 'string');
const common = ['kind','model_record_id','recipient_hash'];
const testMessage = 'MMD · ทดสอบช่องทาง LINE\nรบกวนตอบ «ได้รับ LINE» เพื่อยืนยันว่าเห็นข้อความนี้ครับ\nข้อความนี้เป็นการทดสอบเท่านั้น ไม่มีการเสนองานหรือเปลี่ยนคิวครับ';

async function template(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !/^rec[A-Za-z0-9]{14,24}$/.test(body.model_record_id) ||
      !/^[a-f0-9]{64}$/.test(body.recipient_hash)) return null;
  if (body.kind === 'invite_telegram') {
    if (!exact(body,[...common,'job_id','application_ref','operation_id']) || !/^JOB-[0-9]{8}-[A-F0-9]{12}$/.test(body.job_id) ||
        !ref(body.application_ref) || !/^[a-f0-9-]{36}$/.test(body.operation_id)) return null;
    const link = 'https://mmdbkk.com/j/' + body.job_id.slice(-12);
    return {key:'job-board-invite:'+body.job_id+':'+body.application_ref+':'+body.operation_id,
      message:'MMD · เชื่อม Telegram เพื่อรับผลคัดเลือกครับ\nเปิดลิงก์ในเบราว์เซอร์เดิมที่ส่งใบสมัคร กด “ยืนยัน Telegram” แล้วกด Start ในแชตบอตภายใน 15 นาที ไม่ต้องสมัครใหม่ครับ\n'+link};
  }
  if (body.kind === 'qa') {
    if (!exact(body, [...common, 'operation_id']) || !/^[A-Za-z0-9_-]{16,128}$/.test(body.operation_id)) return null;
    return {message:testMessage, key:'job-board-line-test:' + body.model_record_id + ':' + body.operation_id};
  }
  const {kind, event_id:event, transfer_id:transfer, job_id:job, application_ref:app, title, date, time, url} = body;
  const fields = [...common, 'event_id','transfer_id','job_id','application_ref','title','date','time'];
  if (!['selected','tbc','released'].includes(kind) || !exact(body, kind === 'selected' ? fields : [...fields, 'url']) ||
      !/^[a-f0-9]{32}$/.test(event) || !ref(job) || !ref(app) ||
      transfer !== 'jbc_' + (await digest(job + ':' + app)).slice(0,32)) return null;
  // The only link in a message is a first-party continuation for this exact transfer.
  if (title.length > 160 || date.length > 80 || time.length > 80 ||
      [title,date,time].some(s=>/[\u0000-\u001f\u007f]|:\/\/|www\.|(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/i.test(s))) return null;
  if (kind !== 'selected') {
    const prefix = 'https://sigil.mmdbkk.com/public/api/jobs/' +
      (kind === 'tbc' ? 'curated-queue/' + event + '/' : 'curated/') + transfer + '#t=';
    if (!url.startsWith(prefix) || !/^[A-Za-z0-9_-]{1,3500}\.[A-Za-z0-9_-]{43}$/.test(url.slice(prefix.length))) return null;
  }
  const schedule = [date,time].filter(Boolean).join(' ');
  const header = 'งาน «' + (title || job) + '»' + (schedule ? ' · ' + schedule : '');
  // Same event identity as the admin outbox, including retries across a release.
  const key = kind === 'released' ? 'job-board-curated-release:' + event + ':' + transfer
    : 'job-board-curated-status:' + event + ':' + transfer + ':notify_status';
  if (kind === 'selected') return {key, message:header +
    '\nลูกค้าเลือกโปรไฟล์ของคุณแล้วครับ MMD กำลังตรวจสอบรายละเอียดและคิว กรุณารอการยืนยันงานอีกครั้ง ยังไม่ถือว่าล็อกคิวหรือยืนยันรับงาน'};
  if (kind === 'tbc') return {key, message:header +
    '\nลูกค้าขอเช็กคิวของคุณครับ กรุณาแจ้งว่าสะดวกหรือไม่จากลิงก์นี้ ยังไม่ใช่การล็อกคิวหรือยืนยันงาน\n' + url};
  return {key, message:header + (title && !schedule ? '\nอ้างอิง ' + job : '') +
    '\nลูกค้าเลือกเรียบร้อยแล้ว รอบนี้ไม่ได้เลือกคุณครับ\nไม่ต้องกันคิวสำหรับงานนี้แล้ว ขอบคุณที่ส่งโปรไฟล์มาครับ\n\nหากอยากให้ MMD ช่วยดูงานอื่นต่อ เปิดลิงก์นี้เพื่อติ๊กความยินยอมและกดรับทราบได้ครับ รูปและข้อมูลเดิมอยู่ครบ ไม่ต้องส่งใหม่\n' + url};
}

export async function handleJobBoardModelLine(request, env, requireAdminServiceAuth) {
  if (request.url !== 'https://events-worker.internal' + JOB_BOARD_MODEL_LINE_PATH || request.method !== 'POST' ||
      request.headers.get('x-mmd-service-caller') !== 'admin-worker') return response('service_auth_required',403);
  const auth = requireAdminServiceAuth(request,env);
  if (!auth.ok) return response('service_auth_required',auth.status);
  const body = await request.json().catch(()=>null);
  if (body?.kind === 'application_invite') {
    // Private Admin transport only. Never accept a destination from the public form.
    if (!exact(body,['kind','job_id','application_ref','connect_url','verified_line']) ||
        !/^JOB-\d{8}-[A-F0-9]{12}$/.test(body.job_id) || !/^APP-\d{8}-[A-F0-9]{12}$/.test(body.application_ref) ||
        !/^U[0-9a-f]{32}$/i.test(body.verified_line) ||
        !/^https:\/\/t\.me\/[a-zA-Z0-9_]{5,64}\?start=jbt_[a-zA-Z0-9_-]{43}$/.test(body.connect_url)) return response('invalid_notice',400);
    const token = text(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN);
    if (!token) return response('line_runtime_unavailable',503);
    return pushJobLine(token,body.verified_line,{
      key:'job-application:'+body.job_id+':'+body.application_ref,
      message:'ได้รับใบสมัครแล้วครับ เปิด Telegram แล้วกด Start ภายใน 15 นาทีเพื่อรับผลคัดเลือก ลิงก์นี้สำหรับคุณเท่านั้น กรุณาอย่าส่งต่อครับ\n'+body.connect_url
    });
  }
  const notice = await template(body);
  if (!notice) return response('invalid_notice',400);
  const token = text(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN);
  const base = text(env.AIRTABLE_BASE_ID), table = text(env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS);
  const key = text(env.AIRTABLE_API_KEY);
  if (!token || !key || !base || !table) return response('line_runtime_unavailable',503);
  let model;
  try {
    const record = await fetch('https://api.airtable.com/v0/' + encodeURIComponent(base) + '/' + encodeURIComponent(table) + '/' + body.model_record_id, {
      headers:{authorization:'Bearer ' + key}, signal:AbortSignal.timeout(6000), redirect:'error',
    });
    if (!record.ok) return response(record.status === 404 ? 'contact_unverified' : 'model_lookup_failed',record.status === 404 ? 409 : 503);
    model = await record.json();
  } catch { return response('model_lookup_failed',503); }
  const to = text(model?.fields?.[text(env.AT_MODELS__LINE_USER_ID) || 'line_user_id']);
  if (model?.id !== body.model_record_id || !/^U[0-9a-f]{32}$/i.test(to) ||
      await digest(to) !== body.recipient_hash) return response('contact_unverified',409);
  return pushJobLine(token,to,notice);
}
async function pushJobLine(token,to,notice) {
  const hash = await digest(notice.key);
  const retryKey = hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
  try {
    const result = await fetch('https://api.line.me/v2/bot/message/push', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer ' + token,'content-type':'application/json','x-line-retry-key':retryKey},
      body:JSON.stringify({to, messages:[{type:'text', text:notice.message}]}),
    });
    if (result.ok || result.status === 409 && result.headers.has('x-line-accepted-request-id')) return response('sent');
    return response('line_http_' + result.status,502);
  } catch { return response('line_uncertain',503); }
}
