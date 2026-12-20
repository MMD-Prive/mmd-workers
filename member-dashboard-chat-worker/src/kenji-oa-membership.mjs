// Booking inquiries only request details. Never estimate a price or confirm payment here.
// Customer LINE chat only. All links are fixed LIFF entry points, never checkouts.
// Prices, package eligibility and payment creation stay inside the authenticated app.
const app = 'https://miniapp.line.me/2010862595-yT4DCEMc/';
const signup = [ 'สมัครสมาชิก', 'https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22' ];
const plans = [ 'เลือกแพ็กเกจสมาชิก', 'https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22' ];
const renew = [ 'ต่ออายุสมาชิก', 'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22' ];

const payment = ['ตรวจรายการเดิม', app + '?intent=continue_payment'];
const paymentChoices = new Map([
  ['payment', 'payments'], ['paymentcenter', 'payments'], ['ศูนย์ชำระเงิน', 'payments'],
  ['ชำระเงิน', 'payments'], ['ดูรายการชำระเงิน', 'payments'],
  ['มัดจำ','deposit'], ['จ่ายมัดจำ','deposit'], ['ชำระมัดจำ','deposit'],
  ['ชำระแบบไหน','method'],
  ['มัดจำงาน', 'deposit'], ['ชำระมัดจำงาน', 'deposit'], ['จ่ายมัดจำงาน', 'deposit'],
  ['ชำระส่วนที่เหลือ', 'balance'], ['จ่ายส่วนที่เหลือ', 'balance'], ['ชำระยอดคงเหลือ', 'balance'],
]);
// Only explicit, completed actions. A report pauses prompts; it never verifies funds.
const paymentReport = /^(?:ผม|ฉัน|ดิฉัน)?(?:(?:โอน|ชำระ|จ่าย)(?:เงิน)?|(?:ส่ง|แนบ)สลิป|ส่งหลักฐานการโอน)(?:ให้)?(?:แล้ว|เรียบร้อย(?:แล้ว)?)(?:นะ|จ้า|จ้ะ|ครับผม)?$/u;
const cardWindow = 30 * 60 * 1000;
const normalize = value => value.normalize('NFKC').replace(/\u0e4d\u0e32/g,'ำ').trim().toLowerCase()
  .replace(/\s+/g, '').replace(/[.!?]+$/, '').replace(/(?:นะครับ|นะคะ|ครับ|คับ|ค่ะ|คะ)$/, '');
const serviceNotice = 'แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ';
const options = 'Public มี Member, Elite และ Red Card ครับ ส่วน Private มี Standard และ Premium เลือกฝั่งได้ใน LINE หากเคยเป็นสมาชิก ให้ต่ออายุด้วยบัญชีเดิมครับ';
const cards = new Map([
  ['job_price',['สอบถามราคา','ขอทราบวันและรายละเอียดงานที่สนใจ เพื่อให้ผมเช็กราคาให้ได้ไหมครับ',[]]],
  ['job_history',['ยอดงานจอง','เลือกงานที่ต้องการตรวจยอดในรายการของคุณได้ที่นี่ครับ หากโอนแล้วไม่ต้องโอนซ้ำครับ',
    [['ดูยอดงานจอง', app + '?intent=continue_payment&view=job_history']]]],
  ['method', ['สอบถามการชำระเงิน', 'หมายถึงค่าสมาชิกหรือค่าจองงานครับ', []]],
  ['reported', ['แจ้งการชำระเงิน', 'ถ้าโอนแล้วไม่ต้องโอนซ้ำนะครับ รอผลตรวจยอดของรายการเดิมได้เลยครับ', []]],
  ['which_job', ['สอบถามงาน', 'หมายถึงงานวันไหนครับ', []]],
  ['wait_job', ['ตรวจงานจอง', 'ขอผมเช็กรายละเอียดงานกับยอดให้ก่อนนะครับ ยังไม่ต้องโอนครับ', []]],
  ['payments', ['รายการชำระเงิน', 'เปิดรายการเดิมด้วย LINE บัญชีนี้ได้เลยครับ ถ้าโอนแล้วไม่ต้องโอนซ้ำครับ', [payment]]],
  ['deposit', ['มัดจำงาน', 'เช็กเลขงานและยอดมัดจำในรายการเดิมก่อนนะครับ ถ้าไม่พบงานหรือยอดไม่ตรง พิมพ์ “คุยกับเปอร์” ได้เลยครับ ยังไม่ต้องโอนครับ', [payment]]],
  ['balance', ['ยอดคงเหลือ', 'เปิดรายการเดิมแล้วตรวจยอดที่หักมัดจำแล้วก่อนนะครับ ถ้ายอดไม่ตรงหรือโอนแล้ว ไม่ต้องโอนซ้ำครับ', [payment]]],
  ['buy', ['ซื้อแพ็กเกจ', options + '\n\n' + serviceNotice, [plans, renew]]],
  ['plans', ['แพ็กเกจสมาชิก', options, [plans, renew]]],
  ['signup', ['สมัครสมาชิก', 'ยืนยันตัวตนด้วย LINE แล้วเลือกแพ็กเกจได้เลยครับ หากเคยเป็นสมาชิกแล้ว ให้ใช้บัญชีเดิมต่ออายุครับ', [signup, renew]]],
  ['renew', ['ต่ออายุสมาชิก', 'เปิดใน LINE บัญชีเดิมเพื่อตรวจแพ็กเกจและยอดต่ออายุครับ ถ้าข้อมูลไม่ครบหรือยอดไม่ตรง รอผมตรวจสอบก่อนนะครับ เมื่อยืนยันยอดแล้วจึงโอนเงินตามที่ระบบแสดงได้ครับ หากโอนแล้วไม่ต้องโอนซ้ำ สิทธิ์จะมีผลหลังตรวจยอดครับ', [renew]]],
  ['service', ['แพ็กเกจบริการ', serviceNotice, []]],
]);
const enabled = env => env?.KENJI_LINE_REPLY_CATEGORY_MODE === 'approved_qa_promo' &&
  env.KENJI_LINE_LIFF_MEMBERSHIP_ENABLED === 'true';

export function oaMembershipChoice(event, env) {
  if (!enabled(env) || event?.type !== 'message' || event.source?.type !== 'user' ||
      event.message?.type !== 'text' || typeof event.message.text !== 'string') return '';
  const raw = event.message.text.normalize('NFKC').trim().toLowerCase();
  if (raw.length > 80) return '';
  const text = normalize(raw);
  // normalize strips trailing punctuation, so check the question mark first.
  if (!raw.includes('?') && paymentReport.test(text)) return 'reported';
  if (text === 'ราคาเท่าไหร่' && env.MEMBER_PAGES_WORKER?.fetch) return 'job_price';
  if (paymentChoices.has(text)) return paymentChoices.get(text);
  if (/^(?:ขอ|ต้องการ|อยาก)?สมัครสมาชิก$/.test(text) || text === 'regis') return 'signup';
  if (/^(?:ขอ|ต้องการ|อยาก)?ต่ออายุ(?:สมาชิก)?$/.test(text) || text === 'renew') return 'renew';
  if (/^(?:ต่ออายุ(?:สมาชิก)?หน่อย|ต่อสมาชิก)$/.test(text)) return 'renew';
  if (/^(?:ต่ออายุ(?:สมาชิก)?(?:public|member|mmdmember|elite|redcard)|(?:public|member|mmdmember|elite|redcard)ต่ออายุ)$/.test(text)) return 'renew';
  if (text === 'package') return 'buy';
  const match = /^(?:ขอ|ต้องการ|อยาก)?(?:ซื้อ|ดู)?(?:แพ็กเกจ|แพคเกจ|แพ็คเกจ|แพกเกจ)(สมาชิก|บริการ)?$/.exec(text);
  return !match ? '' : match[1] === 'สมาชิก' ? 'plans' : match[1] === 'บริการ' ? 'service' : 'buy';
}

// Only the account-scoped matrix of a delivered prompt may interpret short answers.
export function oaFollowup(event, env, continuity, now) {
  const state = continuity?.matrix?.payload_json?.rich_menu_v1;
  if (!enabled(env) || event?.type !== 'message' || event.source?.type !== 'user' ||
      event.message?.type !== 'text' || typeof event.message.text !== 'string' ||
      event.message.text.length > 80 || !state || state.closed || continuity.available !== true ||
      continuity.decision === 'stale_refresh' || continuity.matrix.handoff_required) return '';
  const end = Date.parse(state.expires_at);
  if (!Number.isFinite(end) || !(now < end && end <= now + cardWindow)) return '';
  const value = normalize(event.message.text);
  const card = state.entry === 'oa_membership_card_v1' && ['buy','plans','signup'].includes(state.topic);
  const intake = state.entry === 'line_intake_command_v1' && (state.topic === 'package' ||
    (state.topic === 'regis' && state.awaiting_nickname === false && state.renewal_request !== true));
  if (state.entry === 'oa_membership_card_v1' && state.topic === 'method') {
    if (['ค่าสมาชิก','สมาชิก'].includes(value)) return 'payments';
    if (['งาน','ค่าจองงาน','จองงาน'].includes(value)) return 'which_job';
  }
  if (!card && !intake) return '';
  if (/^(?:เคย|เคยเป็นสมาชิก|สมาชิกเดิม)$/.test(value)) return 'renew';
  if (/^(?:ไม่เคย|ยังไม่เคย|สมาชิกใหม่)$/.test(value)) return 'signup';
  if (/^(?:standard|premium|สแตนดาร์ด|พรีเมียม)$/.test(value)) return 'plans';
  return '';
}

// The caller supplies an account-scoped, server-only read. No job ID or price comes from the event text.
export function hasPaymentReport(continuity, now) {
  const m = continuity?.matrix;
  const state = m?.payload_json?.rich_menu_v1;
  const expiry = Date.parse(state?.expires_at);
  return m?.conversation_stage === 'awaiting_payment_verification' ||
    (Array.isArray(m?.do_not_ask_again) && m.do_not_ask_again.includes('payment_proof')) ||
    (state?.entry === 'oa_membership_card_v1' && ['reported','job_history_after_report'].includes(state.topic) && expiry > now && expiry <= now + cardWindow);
}
export async function resolveJobChoice(choice, subject, readJob) {
  if (typeof readJob !== 'function') return 'wait_job';
  const kind = choice === 'deposit' ? 'job_deposit' : 'job_final';
  let result;
  try { result = await readJob(subject, kind); } catch { return 'wait_job'; }
  if (result?.ownerVerified !== true || result.subject !== subject || !Array.isArray(result.jobs)) return 'wait_job';
  if (result.jobs.length > 1) return 'which_job';
  const job = result.jobs[0];
  const bill = job?.payment;
  if (job?.source !== 'create_job' || typeof job.id !== 'string' || !job.id.trim() || job.active !== true ||
      bill?.jobId !== job.id || bill.kind !== kind || bill.ownerVerified !== true) return 'wait_job';
  if (['review','paid'].includes(bill.status)) return 'reported';
  if (bill.status !== 'due' || !Number.isSafeInteger(bill.dueSatang) || bill.dueSatang <= 0 ||
      (kind === 'job_final' && job.depositVerified !== true)) return 'wait_job';
  return choice;
}

export function oaMembershipDecision(choice, now = Date.now()) {
  const card = cards.get(choice);
  if (!card) return null;
  return {intent:'approved_command', reply_source:'category_oa_membership',
    rich_menu_state:{entry:'oa_membership_card_v1',topic:choice,expires_at:new Date(now + cardWindow).toISOString(),
      closed:!['buy','plans','signup','method'].includes(choice)},
    membership_choice:choice, text:card[1], handoff_required:false, model_attempted:false};
}

// The grant references only a server-owned card. No URL, price or identity is accepted from chat.
export function oaMembershipGrant(env, decision) {
  if (!enabled(env) || decision?.intent !== 'approved_command' ||
      decision.reply_source !== 'category_oa_membership') return '';
  const card = cards.get(decision.membership_choice);
  return card && decision.text === card[1] ? decision.membership_choice : '';
}

export function oaMembershipMessage(env, grant, answer) {
  if (!enabled(env) || grant?.button || grant?.text !== answer) return null;
  const card = cards.get(grant?.membershipChoice);
  if (!card || answer !== card[1]) return null;
  const [title, text, links] = card;
  if (!links.length) return {type:'text', text};
  return {
    type:'flex', altText:title + ' · ' + text,
    contents:{
      type:'bubble',
      body:{type:'box',layout:'vertical',spacing:'md',contents:[
        {type:'text',text:title,weight:'bold',size:'xl',color:'#621D33',wrap:true},
        {type:'text',text,wrap:true,size:'md',color:'#30252A'},
      ]},
      footer:{type:'box',layout:'vertical',spacing:'sm',contents:links.map(([label,uri],i)=>({
        type:'button',style:i ? 'secondary' : 'primary',...(!i ? {color:'#6B1C2B'} : {}),
        action:{type:'uri',label,uri},
      }))},
    },
  };
}
