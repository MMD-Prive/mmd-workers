// Values stay in the delivered conversation and original signed inbox evidence.
// They are self-reported profile details, never payment or membership truth.
export const nicknameQuestion = 'ผมรบกวนขอทราบชื่อเล่น หรือชื่อที่อยากให้เรียกได้ไหมคร้าบ';
export const thaiSpellingQuestion = 'ผมขอชื่อที่อยากให้เรียกเป็นภาษาไทยได้ไหมครับ ถ้าไม่สะดวกพิมพ์ “ข้าม” ได้ครับ';
// A candidate for the operator to check against the original answer, never identity proof.
export function nicknameAnswer(text) {
  const input = String(text || '').normalize('NFC').trim();
  if (skip.test(input)) return '';
  if (/^(?:ครับ|ค่ะ|คะ|ได้ครับ|ไม่เคย|เคย|สมาชิกเดิม|ต่ออายุ|สมัคร|สนใจ|สวัสดี|ราคา|ขอบคุณ|ไม่ใช่|ใช่|ใช่ครับ|ยังไม่เคย|โปร|จอง)(?:ครับ|ค่ะ|คะ)?$|สมัครสมาชิก|โอน|สลิป|ชำระ|ติดต่อ|จ่าย|เท่าไหร่|เช็กสิทธิ์|ขอราคา|(?:ได้|มี|หรือ|ยัง)ไหม|อยากทราบ/i.test(input)) return null;
  const value = input.replace(/^(?:ชื่อเล่น(?:ผม)?(?:คือ)?|ผมชื่อ|ชื่อ|เรียกผมว่า|เรียกผม|เรียกว่า)\s*/u,'')
    .replace(/(?:ได้เลย)?(?:ครับ|ค่ะ|คร้าบ)$/u,'').trim();
  return /^[ก-ฮเ-ไ][ก-ฮะ-ฺเ-์]{0,19}$/u.test(value) && /[ก-ฮ]/u.test(value) ? value : null;
}
const fields = [
  ['nickname', nicknameQuestion, 'What nickname or name would you like me to use?'],
  ['gender', 'สะดวกบอกเพศของคุณไหมครับ ข้ามได้ครับ', 'Your gender? You can skip this.'],
  ['phone', 'ขอเบอร์ที่สะดวกติดต่อครับ', 'What phone number can we contact you on?'],
  ['email', 'ขออีเมลที่สะดวกติดต่อครับ', 'What email address can we contact you on?'],
  ['model_preference', 'ชอบหนุ่มสไตล์ไหนครับ บอกคร่าว ๆ ได้เลย', 'What model style do you have in mind?'],
  ['service_brief', 'อยากให้เราช่วยดูแลงานรูปแบบไหนครับ', 'What type of service are you looking for?'],
  ['discovery_source', 'รู้จัก MMD จากช่องทางไหนครับ', 'How did you hear about MMD?'],
  ['country', 'มาจากประเทศไหนครับ ถ้าเป็นลูกค้าไทยตอบว่าไทยได้เลยครับ', 'Which country are you from?'],
  ['residence', 'มาไทยชั่วคราวหรือพักอาศัยอยู่ในไทยครับ', 'Are you visiting Thailand or living here?'],
];
const packageNames = [['premium', /premium|พรีเมียม/i], ['standard', /standard|สแตนดาร์ด/i], ['elite', /elite|อีลีท/i], ['red_card', /red\s*card|redcard/i], ['mmd_member', /mmd\s*member/i], ['tmib', /tmib/i]];
const skip = /^(?:ข้าม|ไม่สะดวก|skip|prefer not to say)$/i;

export function interestCommand(raw) {
  const value = String(raw || '').trim();
  if (value.length > 160 || /(?:ไม่สนใจ|not interested|no thanks)/i.test(value) || /สลิป|ชำระ|โอน|จ่าย|refund|paid|payment|ร้องเรียน|สมัครงาน/i.test(value)) return '';
  if (/สนใจ|\binterested\b/i.test(value)) return 'interest';
  return value.includes('🔑') ? 'private_info' : '';
}

export function resolveInterestIntake(event, prior, command, now) {
  const raw = String(event.message?.text || '').trim();
  const continuing = Number.isFinite(Date.parse(prior.expires_at)) && Date.parse(prior.expires_at) > now && prior.closed !== true && prior.entry === 'line_intake_command_v1' && ['interest','private_info'].includes(prior.topic);
  const english = continuing ? prior.language === 'en' : /[a-z]/i.test(raw) && !/[ก-๙]/.test(raw);
  const lane = raw.includes('🔑') || continuing && prior.membership_lane === 'private' ? 'private' : 'curated';
  const selected = command ? packageNames.find(([,pattern]) => pattern.test(raw))?.[0] || (continuing ? prior.selected_package || '' : '') : prior.selected_package || '';
  const state = { ...(continuing ? prior : {}), entry:'line_intake_command_v1', topic:command || prior.topic,
    language:english ? 'en' : 'th', membership_lane:lane, selected_package:selected,
    expires_at: continuing ? prior.expires_at : new Date(now + 30*60000).toISOString() };
  let answer, handoff = false;
  if (command === 'private_info') {
    answer = english ? 'SĪGIL Private has Standard and Premium membership. Are you joining for the first time or renewing? Type Interested when you would like to share a short brief.'
      : 'SĪGIL Private มี Standard และ Premium ครับ กำลังสมัครใหม่หรือต่ออายุสมาชิกเดิมครับ? ผมจะตรวจราคา ระยะเวลาและโปรที่ตรงกับบัญชีก่อนชำระ ถ้าสนใจพิมพ์ “สนใจ” ได้เลยครับ';
  } else if (command === 'interest') {
    state.topic = 'interest';
    state.answers = continuing ? { ...prior.answers } : {};
    state.field_index = continuing && Number.isInteger(prior.field_index) ? prior.field_index : 0;
    answer = (lane === 'private' ? 'SĪGIL Private' : 'Curated') + '\n' + (english
      ? 'I will ask a few short questions here. You can skip any question or confirm details already shared.\n'
      : 'ขอข้อมูลสั้น ๆ ในแชทนี้ทีละข้อนะครับ ข้อไหนยังไม่สะดวก พิมพ์ “ข้าม” ได้ครับ\n') + fields[state.field_index][english ? 2 : 1];
  } else if (prior.topic === 'private_info') {
    answer = english ? 'We will check the package and current offer before payment. Type Interested to start the short form.'
      : 'ผมจะเช็กแพ็กเกจกับโปรปัจจุบันให้ก่อนชำระครับ ถ้าพร้อมให้ช่วยดูต่อ พิมพ์ “สนใจ” ได้เลยครับ';
  } else {
    const index = Number(prior.field_index);
    if (!Number.isInteger(index) || index < 0 || index >= fields.length) return null;
    const nickname = index === 0 ? nicknameAnswer(raw) : undefined;
    if (nickname === null) {
      answer = english ? 'How would you spell that name in Thai? You can type Skip to continue.' : thaiSpellingQuestion;
    } else if (!skip.test(raw) && ((index === 3 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) ||
        (index === 2 && !/^\+?[\d ()-]{6,25}$/.test(raw)))) {
      answer = english ? 'Please check the format, or type Skip to continue.' : 'ขอตรวจรูปแบบข้อมูลอีกครั้งครับ หรือพิมพ์ “ข้าม” เพื่อไปข้อต่อไปได้ครับ';
    } else {
      state.answers = { ...prior.answers, [fields[index][0]]: nickname ?? (skip.test(raw) ? '' : raw.slice(0,600)) };
      state.field_index = index === 7 && /^(?:ไทย|ประเทศไทย|thai|thailand)$/i.test(raw) ? fields.length : index + 1;
      if (state.field_index < fields.length) answer = fields[state.field_index][english ? 2 : 1];
      else {
        handoff = true;
        answer = english ? 'Thank you. I will review your details, package and current offer before sending a payment link.' : 'ได้รับข้อมูลแล้วครับ ผมจะตรวจชื่อ แพ็กเกจและโปรให้ก่อนส่งลิงก์ชำระ ไม่ต้องโอนซ้ำหากส่งสลิปแล้วนะครับ';
      }
    }
  }
  return { text:answer, intent:'membership_signup', inferred_intent:'membership_signup', reply_source:'line_intake_command_v1',
    handoff_required:handoff, handoff_reason:handoff ? 'interest_form:profile_package_review' : '',
    rich_menu_state:{...state,closed:handoff}, cta_appended:false };
}
