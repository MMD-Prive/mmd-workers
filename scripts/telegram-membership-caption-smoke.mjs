import assert from 'node:assert/strict';
import { verifiedMembershipTelegramEdit } from '../payments-worker/reviewed-proof.js';

const token = process.env.PAYMENTS_TELEGRAM_TOKEN?.trim();
assert.ok(token, 'Missing Telegram worker service credential');
const endpoint = 'https://telegram-worker.malemodel-bkk.workers.dev/telegram/internal/payments/proof-document';
const chat = '-1003546439681';
const topic = 20;
const label = '🧪 ทดสอบระบบ · ข้อมูลจำลอง';
async function invoke(method, body, headers = {}) {
  const res = await fetch(endpoint, { method, body, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + token, ...headers } });
  const data = await res.json().catch(() => ({}));
  assert.ok(res.ok && data.ok === true, method + ' failed (HTTP ' + res.status + ')');
  return data;
}
const form = new FormData();
form.set('chat_id', chat);
form.set('message_thread_id', String(topic));
form.set('caption', label + '\nได้รับสลิปแล้ว · รอเช็กยอด');
form.set('disable_notification', 'true');
form.set('document', new Blob(['Synthetic membership caption test. No transaction.'], {type:'text/plain'}), 'membership-test.txt');
const sent = await invoke('POST', form);
assert.equal(sent.message_thread_id, topic);
assert.ok(Number.isSafeInteger(sent.message_id) && sent.message_id > 0);
const link = 'https://t.me/c/3546439681/20/' + sent.message_id;
console.log('Synthetic post created: ' + link);
const details = encodeURIComponent(JSON.stringify({ line_display_name: 'บัญชีทดสอบ' }));
const edit = verifiedMembershipTelegramEdit({
  channel: 'web_pay', status: 'verified', amount_thb: 1199,
  note: 'telegram_delivered=true; telegram_chat_id=' + chat + '; telegram_thread_id=20; telegram_message_id=' + sent.message_id + '; payment_product_details=' + details,
}, { proof_verification: {verified:true}, membership_write_through: {
  status:'materialized', package_code:'standard', membership_term:'2_years', action:'signup', promotion:{code:'care_back_test'}
} });
assert.equal(edit?.message_id, sent.message_id);
const payload = {...edit, caption: label + '\n' + edit.caption};
await invoke('PATCH', JSON.stringify(payload), {'content-type':'application/json'});
console.log('Synthetic caption edited: ' + link);
