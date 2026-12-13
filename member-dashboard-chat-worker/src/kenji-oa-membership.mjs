// Customer LINE chat only. All links are fixed LIFF entry points, never checkouts.
// Prices, package eligibility and payment creation stay inside the authenticated app.
const app = 'https://miniapp.line.me/2010862595-yT4DCEMc/';
const signup = [ 'สมัครสมาชิก', app + '?intent=signup&view=signup' ];
const plans = [ 'เลือกแพ็กเกจสมาชิก', app + '?intent=signup&view=signup&world=private' ];
const renew = [ 'ต่ออายุสมาชิก', app + '?intent=renew&view=package' ];
const serviceNotice = 'แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ';
const options = 'สมาชิกใหม่เลือก Standard หรือ Premium ได้เลยครับ ถ้าเคยเป็นสมาชิก ให้ต่ออายุด้วย LINE บัญชีเดิม';
const cards = new Map([
  ['buy', ['ซื้อแพ็กเกจ', options + '\n\n' + serviceNotice, [plans, renew]]],
  ['plans', ['แพ็กเกจสมาชิก', options, [plans, renew]]],
  ['signup', ['สมัครสมาชิก', 'ยืนยันตัวตนด้วย LINE แล้วเลือกแพ็กเกจได้เลยครับ หากเคยเป็นสมาชิกแล้ว ให้ใช้บัญชีเดิมต่ออายุครับ', [signup, renew]]],
  ['renew', ['ต่ออายุสมาชิก', 'ใช้ LINE บัญชีเดิมเพื่อตรวจแพ็กเกจ ยอดชำระ และวันหมดอายุก่อนตัดสินใจครับ', [renew]]],
  ['service', ['แพ็กเกจบริการ', serviceNotice, []]],
]);
const enabled = env => env?.KENJI_LINE_REPLY_CATEGORY_MODE === 'approved_qa_promo' &&
  env.KENJI_LINE_LIFF_MEMBERSHIP_ENABLED === 'true';

export function oaMembershipChoice(event, env) {
  if (!enabled(env) || event?.type !== 'message' || event.source?.type !== 'user' ||
      event.message?.type !== 'text' || typeof event.message.text !== 'string') return '';
  const raw = event.message.text.normalize('NFKC').trim().toLowerCase();
  if (raw.length > 80) return '';
  const text = raw.replace(/\s+/g, '').replace(/[.!?]+$/, '').replace(/(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ)$/, '');
  if (/^(?:ขอ|ต้องการ|อยาก)?สมัครสมาชิก$/.test(text) || text === 'regis') return 'signup';
  if (/^(?:ขอ|ต้องการ|อยาก)?ต่ออายุ(?:สมาชิก)?$/.test(text) || text === 'renew') return 'renew';
  if (text === 'package') return 'buy';
  const match = /^(?:ขอ|ต้องการ|อยาก)?(?:ซื้อ|ดู)?(?:แพ็กเกจ|แพคเกจ|แพ็คเกจ|แพกเกจ)(สมาชิก|บริการ)?$/.exec(text);
  return !match ? '' : match[1] === 'สมาชิก' ? 'plans' : match[1] === 'บริการ' ? 'service' : 'buy';
}

export function oaMembershipDecision(choice) {
  const card = cards.get(choice);
  if (!card) return null;
  return {intent:'approved_command', reply_source:'category_oa_membership',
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
