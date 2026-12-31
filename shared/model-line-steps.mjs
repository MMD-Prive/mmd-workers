// Every job button, one at a time, for the page behind the LINE card. Presentation only:
// the canonical action endpoint still decides, so payment and deposit checks cannot be skipped here.
export const stepsOn = env => String(env.MODEL_LINE_STEPS_ENABLED || '').toLowerCase() === 'true';
const text = value => typeof value === 'string' ? value.trim() : '';
// The brief and meeting point the owner writes when creating the job (the same text the confirmation page shows).
export function jobBrief(fields = {}) {
  for (const note of [fields.note, fields.notes]) {
    const found = /\[MMD Model Remark v1\]\s*(\{.*\})/.exec(text(note));
    if (found) try { const brief = JSON.parse(found[1]); return { scope: text(brief.text).slice(0, 400), meeting: text(brief.meeting_point).slice(0, 120) }; } catch { /* Unreadable counts as missing. */ }
  }
  return { scope: '', meeting: '' };
}
const BUTTONS = { accept_job: 'รับงาน', decline_job: 'ไม่รับ', acknowledge_reconfirm: 'รับทราบ', start_travel: 'ออกเดินทางแล้ว', mark_nearby: 'ใกล้ถึงแล้ว', mark_arrived: 'ถึงแล้ว',
  mark_met_customer: 'เจอลูกค้าแล้ว', start_work: 'เริ่มงาน', mark_work_finished: 'จบงานแล้ว', confirm_separated: 'กลับแล้ว' };
export const ETA_CHOICES = [15, 30, 60];
// Where the job is on the line at the middle of the page.
export const STOPS = ['รับงาน', 'เดินทาง', 'ถึง', 'ทำงาน', 'กลับ'];
const STOP = { offered: 0, confirmed: 0, en_route: 1, nearby: 1, arrived: 2, met_customer: 2, final_payment_pending: 2, final_payment_confirmed: 2, work_started: 3, work_finished: 3, separated: 4, under_review: 4, payout_pending: 4, closed: 4 };
const TITLES = { en_route: 'เดินทางดีๆ ครับ', nearby: 'อีกนิดเดียวครับ', arrived: 'เจอลูกค้าหรือยังครับ', final_payment_confirmed: 'พร้อมแล้ว เริ่มได้เลยครับ', work_started: 'ขอให้เป็นงานที่ดีครับ', work_finished: 'กลับดีๆ นะครับ' };
const HOME = { title: 'ขอบคุณครับ', big: 'พักผ่อนนะ' };
const ENDED = { offer_declined: { title: 'ไม่เป็นไรครับ', big: 'ไม่รับงานนี้' }, offer_expired: { title: 'ไว้งานหน้านะครับ', big: 'ปิดรับแล้ว' }, separated: HOME, under_review: HOME, payout_pending: HOME, closed: HOME };

// `session` is the canonical projection; `times` is ready-made text: { day, start, end }.
export function jobView(session, { times = null, scope = '', meeting = '' } = {}) {
  const state = session.normalized_state, allowed = session.allowed_actions || [], place = [text(session.location_name), text(meeting)].filter(Boolean).join('\nจุดนัด '), pay = session.pay_model_thb;
  const button = action => ({ action, label: BUTTONS[action] }), can = (...actions) => actions.filter(action => allowed.includes(action)).map(button);
  if (ENDED[state]) return { ...ENDED[state], stop: STOP[state], buttons: [], help: false };
  const late = ['work_started', 'work_finished'].includes(state) && times?.end;
  const base = { stop: STOP[state] ?? 0, help: true, place, ...(times ? { time: late ? times.end : times.start, sub: late ? 'เวลาจบงาน' : `${times.day}${times.end ? ` ถึง ${times.end} น.` : ''}` } : {}) };
  if (state === 'offered') {
    const missing = [[times, 'เวลา'], [place, 'สถานที่'], [text(scope), 'งานนี้ทำอะไรบ้าง'], [pay > 0, 'ค่าตัว']].filter(([value]) => !value).map(([, name]) => name);
    const offer = { ...base, help: false, ask: true, title: 'งานนี้สนใจไหมครับ', scope: text(scope), pay: pay > 0 ? `${pay.toLocaleString('en-US')} บาท` : '' };
    // Nobody is asked to accept a job without knowing what it is.
    return missing.length ? { ...offer, title: 'ถามเปอร์ก่อนได้เลยครับ', note: `ยังไม่ได้ใส่ ${missing.join(', ')}`, buttons: can('decline_job') } : { ...offer, buttons: can('accept_job', 'decline_job') };
  }
  if (state === 'confirmed') {
    const waiting = allowed.includes('acknowledge_reconfirm'), buttons = waiting ? can('acknowledge_reconfirm') : can('start_travel');
    return { ...base, title: waiting ? 'อย่าลืมงานนี้นะครับ' : buttons.length ? 'พร้อมออกหรือยังครับ' : 'รับงานเรียบร้อยครับ', note: session.pending_confirmation ? 'รอยืนยันนัดก่อน' : buttons.length ? '' : 'ถึงวันงานจะทักไปอีกที', buttons };
  }
  if (state === 'met_customer' && !allowed.includes('start_work') || state === 'final_payment_pending')
    return { ...base, title: 'รอแป๊บนะครับ', note: `เปอร์กำลังเช็กยอด ยังไม่ต้องเริ่มงาน`, buttons: [{ action: 'refresh', label: 'เช็กอีกครั้ง' }] };
  const buttons = state === 'en_route' ? can('mark_arrived', 'mark_nearby') : can('start_work', 'mark_met_customer', 'mark_arrived', 'mark_work_finished', 'confirm_separated');
  return { ...base, title: TITLES[state] || 'งานของคุณ', buttons, ...(allowed.includes('send_eta') ? { eta: ETA_CHOICES } : {}) };
}
