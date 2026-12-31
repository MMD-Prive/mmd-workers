// Every job button, one at a time, for the page behind the LINE card. Presentation only:
// the canonical action endpoint still decides, so payment and deposit checks cannot be skipped here.
export const stepsOn = env => String(env.MODEL_LINE_STEPS_ENABLED || '').toLowerCase() === 'true';
export const scopeField = env => env.AT_SESSIONS__MODEL_JOB_SCOPE || 'model_job_scope';
const text = value => typeof value === 'string' ? value.trim() : '';
const BUTTONS = { accept_job: 'รับงาน', decline_job: 'ไม่รับ', acknowledge_reconfirm: 'รับทราบ', start_travel: 'ออกเดินทางแล้ว', mark_nearby: 'ใกล้ถึงแล้ว', mark_arrived: 'ถึงแล้ว',
  mark_met_customer: 'เจอลูกค้าแล้ว', start_work: 'เริ่มงาน', mark_work_finished: 'จบงานแล้ว', confirm_separated: 'กลับแล้ว' };
export const ETA_CHOICES = [15, 30, 60];
const TITLES = { en_route: 'เดินทางดีๆ ครับ', nearby: 'ใกล้ถึงแล้ว', arrived: 'ถึงแล้ว', final_payment_confirmed: 'เริ่มได้เลยครับ', work_started: 'กำลังทำงาน', work_finished: 'จบงานแล้ว' };
const ENDED = { offer_declined: 'ไม่รับงานนี้แล้ว', offer_expired: 'งานนี้ปิดรับแล้ว', separated: 'เรียบร้อย พักผ่อนนะครับ', under_review: 'เรียบร้อย พักผ่อนนะครับ', payout_pending: 'เรียบร้อย พักผ่อนนะครับ', closed: 'งานนี้ปิดแล้ว' };

// `session` is the canonical projection; `when` is ready-made text for date and time.
export function jobView(session, { when = '', scope = '' } = {}) {
  const state = session.normalized_state, allowed = session.allowed_actions || [], place = text(session.location_name), pay = session.pay_model_thb;
  const button = action => ({ action, label: BUTTONS[action] }), can = (...actions) => actions.filter(action => allowed.includes(action)).map(button);
  const facts = [when, place].filter(Boolean);
  if (ENDED[state]) return { title: ENDED[state], facts: [], buttons: [], help: false };
  if (state === 'offered') {
    const missing = [[when, 'เวลา'], [place, 'สถานที่'], [text(scope), 'งานนี้ทำอะไรบ้าง'], [pay > 0, 'ค่าตัว']].filter(([value]) => !value).map(([, name]) => name);
    const offer = [...facts, ...(text(scope) ? [text(scope)] : []), ...(pay > 0 ? [`ได้ ${pay.toLocaleString('en-US')} บาท`] : [])];
    // Nobody is asked to accept a job without knowing what it is.
    return missing.length ? { title: 'มีงานใหม่', facts: offer, note: `ยังไม่ได้บอก: ${missing.join(', ')} ทักถามเปอร์ก่อนรับ`, buttons: can('decline_job'), help: false }
      : { title: 'มีงานใหม่', facts: offer, buttons: can('accept_job', 'decline_job'), help: false };
  }
  if (state === 'confirmed') {
    const buttons = can('acknowledge_reconfirm').concat(allowed.includes('acknowledge_reconfirm') ? [] : can('start_travel'));
    const note = session.pending_confirmation ? 'รอยืนยันนัดก่อน' : buttons.length ? '' : 'ถึงวันงานจะมีปุ่มมาให้';
    return { title: 'งานของคุณ', facts, note, buttons, help: true };
  }
  if (state === 'met_customer' && !allowed.includes('start_work') || state === 'final_payment_pending')
    return { title: 'รอแป๊บนะครับ', facts: [], note: 'เปอร์กำลังเช็กยอด ยังไม่ต้องเริ่มงาน', buttons: [{ action: 'refresh', label: 'เช็กอีกครั้ง' }], help: true };
  const buttons = state === 'en_route' ? can('mark_arrived', 'mark_nearby') : can('start_work', 'mark_met_customer', 'mark_arrived', 'mark_work_finished', 'confirm_separated');
  return { title: TITLES[state] || 'งานของคุณ', facts: ['en_route', 'nearby'].includes(state) ? facts : [], buttons, help: true,
    ...(allowed.includes('send_eta') ? { eta: ETA_CHOICES } : {}) };
}
