// Help button for a working model. Self-contained: it must work even when the job itself fails to load.
// Copy is shared by both worlds, so it names no brand and no person.
export function mountModelConsoleHelp(win = window) {
  const doc = win.document;
  if (!doc?.body || doc.getElementById('mch-open')) return false;
  const copy = {
    th: ['ขอความช่วยเหลือ', 'ต้องการความช่วยเหลือ', 'ถ้าอันตราย โทร 191 ก่อนได้เลย ไม่ต้องรอใครตอบ', 'แจ้งผู้ดูแลงานตอนนี้', 'โทร 191 · ตำรวจ', 'โทร 1669 · เจ็บป่วยฉุกเฉิน',
      'ถ้าไม่ปลอดภัย ออกมาได้ทันที ไม่มีค่ายกเลิก', 'ปิด', 'กำลังส่ง…', 'ส่งถึงแล้ว {t} · ยังไม่ยืนยันว่ามีคนอ่าน ถ้ายังไม่ปลอดภัย โทร 191 ได้เลย',
      'ยังยืนยันไม่ได้ว่าส่งถึง โทร 191 หรือคนที่คุณไว้ใจตอนนี้', 'ส่งอีกครั้ง'],
    en: ['Get help', 'Do you need help?', 'In danger? Call 191 first. You do not have to wait for a reply.', 'Alert your job coordinator now', 'Call 191 · Police', 'Call 1669 · Medical emergency',
      'If it is not safe, leave right away. There is no cancellation fee.', 'Close', 'Sending…', 'Delivered {t} · Not confirmed as read. If you are still not safe, call 191.',
      'Delivery is not confirmed. Call 191 or someone you trust now.', 'Send again'],
    zh: ['寻求帮助', '需要帮助吗？', '如有危险，请先拨打 191，无需等待回复。', '立即通知工作负责人', '拨打 191 · 警察', '拨打 1669 · 医疗急救',
      '如不安全，请立即离开，不收取消费用。', '关闭', '发送中…', '已送达 {t} · 尚未确认已读。如仍不安全，请拨打 191。',
      '无法确认是否送达。请立即拨打 191 或联系您信任的人。', '再次发送'],
  };
  const words = () => {
    let lang = '';
    try { lang = new URL(win.location.href).searchParams.get('lang') || win.localStorage.getItem('mmd_sigil_lang') || ''; } catch { /* Thai */ }
    return copy[String(lang).toLowerCase().slice(0, 2)] || copy.th;
  };
  const make = (tag, props, ...children) => { const node = Object.assign(doc.createElement(tag), props); node.append(...children); return node; };
  doc.head.append(make('style', { textContent: '#mch-open,#mch,#mch *{box-sizing:border-box;font-family:"LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}'
    + '#mch-open{position:fixed;z-index:2147483000;left:16px;right:16px;bottom:calc(12px + env(safe-area-inset-bottom));min-height:52px;max-width:480px;margin:auto;border:2px solid #fff;border-radius:14px;background:#a32031;color:#fff;font-size:18px;font-weight:700;box-shadow:0 6px 24px #0008}'
    // The older urgent link only copied text and opened Telegram; one button now does the whole job.
    + '#sigil-model-console-v3#sigil-model-console-v3#sigil-model-console-v3#sigil-model-console-v3 [data-support="urgent"]{display:none!important}body{padding-bottom:calc(88px + env(safe-area-inset-bottom))!important}'
    + '#mch{width:min(480px,100%);max-width:none;max-height:100dvh;overflow:auto;margin:auto auto 0;padding:24px 20px calc(20px + env(safe-area-inset-bottom));border:0;border-radius:22px 22px 0 0;background:#fff;color:#18171b;font-size:17px;line-height:1.6}'
    + '#mch::backdrop{background:#000b}#mch h2{margin:0;font-size:24px;line-height:1.35;color:#18171b}#mch p{margin:8px 0 0;color:#3b383e}'
    + '#mch button,#mch a{display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;margin-top:12px;padding:10px 16px;border-radius:14px;font-size:18px;font-weight:700;text-decoration:none;text-align:center}'
    + '#mch-send{border:0;background:#a32031;color:#fff}#mch-send:disabled{opacity:.65}#mch a{border:2px solid #18171b;color:#18171b;background:#fff}#mch-close{border:0;background:transparent;color:#3b383e}'
    + '#mch-state:not(:empty){margin-top:14px;padding:12px 14px;border-radius:12px;background:#efebe6;color:#18171b;font-weight:600}#mch-state[data-failed]{background:#f8dfe3;color:#68111c}'
    + '#mch :focus-visible,#mch-open:focus-visible{outline:3px solid #18171b;outline-offset:3px;box-shadow:0 0 0 3px #fff}' }));
  const open = make('button', { id: 'mch-open', type: 'button', textContent: words()[0] });
  open.setAttribute('aria-haspopup', 'dialog');
  const title = make('h2', { id: 'mch-title' }), lead = make('p', {}), leave = make('p', {});
  const send = make('button', { id: 'mch-send', type: 'button' }), state = make('p', { id: 'mch-state' });
  const police = make('a', { href: 'tel:191' }), medic = make('a', { href: 'tel:1669' }), close = make('button', { id: 'mch-close', type: 'button' });
  state.setAttribute('role', 'status');
  const sheet = make('dialog', { id: 'mch' }, title, lead, state, send, police, medic, leave, close);
  sheet.setAttribute('aria-labelledby', 'mch-title');
  const label = () => {
    const t = words();
    open.textContent = t[0]; title.textContent = t[1]; lead.textContent = t[2]; police.textContent = t[4]; medic.textContent = t[5]; leave.textContent = t[6]; close.textContent = t[7];
    if (!send.disabled) send.textContent = state.textContent ? t[11] : t[3];
  };
  open.onclick = () => { label(); if (!sheet.open) sheet.showModal(); };
  doc.addEventListener('click', event => {
    if (!event.target.closest?.('[data-support="urgent"]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); open.click();
  }, true);
  close.onclick = () => sheet.close();
  send.onclick = async () => {
    if (send.disabled) return;
    const t = words(), shown = doc.querySelector('#sigil-model-console-v3 [data-session-id]')?.textContent.trim() || '';
    // The link still identifies the job when the page could not load it.
    const sessionId = /^[A-Za-z0-9]/.test(shown) ? shown : new URL(win.location.href).searchParams.get('session_id') || '';
    send.disabled = true; delete state.dataset.failed; state.textContent = t[8];
    let sentAt = null;
    try {
      const response = await win.fetch('/v1/model/session/help', { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000),
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: sessionId }) });
      const data = await response.json();
      if (response.ok && data?.ok === true && data.delivered === true) sentAt = new Date();
    } catch { /* Shown as not confirmed. */ }
    if (sentAt) state.textContent = t[9].replace('{t}', sentAt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }));
    else { state.dataset.failed = ''; state.textContent = t[10]; }
    send.disabled = false; send.textContent = t[11];
  };
  doc.body.append(open, sheet);
  return true;
}
