function mountSigilAftercare({ readUrl, writeUrl }) {
  const byId = id => document.getElementById(id);
  const status = byId('status');
  const approval = byId('approval');
  const review = byId('review');
  const complaint = byId('complaint');
  const forms = [approval, review, complaint];
  const errorCopy = {
    aftercare_not_available: 'เปิดรีวิวและ Aftercare ได้เมื่อแยกย้ายเรียบร้อยแล้ว',
    session_refresh_required: 'กรุณาเข้าสู่ระบบผ่าน LINE อีกครั้ง',
    customer_completion_required: 'กรุณายืนยันจบงานก่อนส่งรีวิว',
    session_not_found: 'เปิดงานนี้ไม่ได้ กรุณากลับไปเลือกงานของคุณ',
    message_or_rating_required: 'กรุณาให้ดาวหรือเขียนข้อความก่อนส่ง',
    completion_evidence_review_required: 'ข้อมูลจบงานยังต้องตรวจสอบ คุณส่งเรื่องผ่าน Aftercare ได้',
    origin_not_allowed: 'กรุณาเปิดหน้านี้จากงานของคุณอีกครั้ง',
  };

  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true) {
      throw new Error(errorCopy[data?.error] || 'ยังตรวจสอบผลไม่ได้ กรุณาลองใหม่');
    }
    return data;
  }

  async function load() {
    const data = await request(readUrl);
    approval.hidden = !data.canApprove;
    review.hidden = !data.canReview;
    complaint.hidden = !data.canComplain;
    byId('completion').textContent = data.role === 'customer' ? {
      awaiting_customer: 'รอคุณยืนยันจบงาน',
      confirmed: 'ยืนยันจบงานแล้ว',
      checking: 'กำลังตรวจสอบสถานะจบงาน',
    }[data.completion.status] || '' : '';
    byId('review-result').textContent = data.reviewed ? 'ส่งรีวิวถึง SĪGIL แล้ว' : '';
    byId('complaint-result').textContent = data.complaint
      ? (data.complaint.status === 'resolved' ? 'ตรวจสอบเรื่องแล้ว' : 'SĪGIL ได้รับเรื่องแล้ว') + ' · ' + data.complaint.reference
      : '';
  }

  let sending = false;
  async function submit(event, action) {
    event.preventDefault();
    if (sending) return;
    sending = true;
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = { action };
    if (action === 'approve_completion') body.confirm_completed = values.has('confirmed');
    else body.message = String(values.get('message') || '');
    if (action === 'submit_review' && values.has('rating')) body.rating = Number(values.get('rating'));
    forms.forEach(item => item.querySelector('button').disabled = true);
    status.textContent = 'กำลังบันทึก';
    try {
      await request(writeUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      form.reset();
      status.textContent = 'บันทึกแล้ว';
    } catch (error) { status.textContent = error.message; }
    finally {
      try { await load(); } catch { status.textContent += ' กรุณาเปิดงานอีกครั้งเพื่อเช็กสถานะ'; }
      forms.forEach(item => item.querySelector('button').disabled = false);
      sending = false;
    }
  }

  approval.addEventListener('submit', event => submit(event, 'approve_completion'));
  review.addEventListener('submit', event => submit(event, 'submit_review'));
  complaint.addEventListener('submit', event => submit(event, 'submit_complaint'));
  load().catch(error => { status.textContent = error.message; });
}

export function sigilAftercarePage(role, sessionId) {
  const parameters = 'view=sigil-aftercare&session_id=' + encodeURIComponent(sessionId);
  const customer = role === 'customer';
  const current = customer ? '/api/member/app/session/current' : '/v1/model/session/current';
  const write = customer ? current : '/v1/model/session/action';
  const returnUrl = (customer ? '/my-mmd/' : '/sigil/model/console') + '?session_id=' + encodeURIComponent(sessionId);
  const config = { readUrl: current + '?' + parameters + '&format=json', writeUrl: write + '?' + parameters };
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const stars = [1, 2, 3, 4, 5].map(value =>
    `<label><input type="radio" name="rating" value="${value}">${value} <span aria-hidden="true">★</span></label>`).join('');
  return new Response(`<!doctype html><html lang="th"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>SĪGIL · Aftercare</title>
<style nonce="${nonce}">
*{box-sizing:border-box}[hidden]{display:none!important}html{color-scheme:dark}body{margin:0;background:#111214;color:#f3eee8;font:16px/1.65 system-ui,sans-serif}main{max-width:640px;margin:auto;padding:28px 18px 52px}a{color:#edd3a3;display:inline-block;padding:8px 0}h1{margin:18px 0 2px;font-size:30px}h2{margin:0 0 8px;font-size:20px}p{margin:0 0 14px;color:#d6cec4}form{margin:18px 0;padding:20px;background:#1b1c20;border:1px solid #494138;border-radius:12px}button{display:block;min-height:46px;padding:9px 16px;margin-top:14px;color:#171410;background:#e8cca0;border:1px solid #e8cca0;border-radius:7px;font:inherit;font-weight:650;cursor:pointer}button:disabled{opacity:.55}textarea{display:block;width:100%;min-height:100px;margin-top:8px;padding:10px;background:#121317;border:1px solid #77716b;border-radius:6px;color:inherit;font:inherit}fieldset{display:flex;flex-wrap:wrap;gap:8px;border:0;margin:0 0 16px;padding:0}legend{margin-bottom:6px}fieldset label{display:inline-flex;align-items:center;min-height:44px;padding:4px 8px;gap:4px;border:1px solid #635648;border-radius:6px}fieldset label:has(:checked){border-color:#edd3a3;background:#3a3127}:focus-visible{outline:3px solid #f3dcab;outline-offset:3px}#status{min-height:1.6em;color:#edd3a3}#complaint button{background:transparent;color:#edd3a3}
</style></head><body><main>
<a href="${returnUrl}">กลับไปที่งานของคุณ</a>
<h1>SĪGIL · Aftercare</h1>
<p>คะแนน ข้อความ และเรื่องร้องเรียนเป็นข้อมูลส่วนตัวสำหรับผู้ดูแล SĪGIL</p>
<p id="completion"></p><p id="status" role="status"></p>
<form id="approval" hidden><h2>ยืนยันจบงาน</h2><label><input type="checkbox" name="confirmed" required> ยืนยันว่าบริการสิ้นสุดและแยกย้ายเรียบร้อยแล้ว</label><button>ยืนยันจบงาน</button></form>
<form id="review" hidden><h2>รีวิวงาน</h2><fieldset><legend>ให้คะแนนจาก 5 ดาว</legend>${stars}</fieldset>
<label>ข้อความส่วนตัวถึง SĪGIL<textarea name="message" maxlength="2000"></textarea></label><button>ส่งรีวิว</button></form>
<p id="review-result"></p>
<form id="complaint" hidden><h2>แจ้งเรื่องให้ Aftercare ตรวจสอบ</h2>
<p>หากรู้สึกว่าไม่ได้รับความเป็นธรรม เล่าเหตุการณ์และสิ่งที่อยากให้ตรวจสอบได้ค่ะ</p>
<label>รายละเอียดเรื่องร้องเรียน<textarea name="message" maxlength="2000" required></textarea></label><button>ส่งเรื่องร้องเรียน</button></form>
<p id="complaint-result"></p>
</main><script nonce="${nonce}">(${mountSigilAftercare.toString()})(${JSON.stringify(config)});</script></body></html>`, {
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    },
  });
}
