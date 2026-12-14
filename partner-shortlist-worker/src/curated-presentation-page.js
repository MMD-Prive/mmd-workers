// Standalone participant-scoped presentation on the existing selection route.
// No member session, account selector or third-party script is loaded here.
export function curatedPresentationPage(nonce, logo) {
  const attribute = value => String(value).replace(/[&"<>]/g, c => ({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
  const scriptLogo = JSON.stringify(String(logo)).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="th" data-mmd-presentation="standalone">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#30251f">
<title>Curated Selection · MMD Privé</title>
<style nonce="${attribute(nonce)}">
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af83c714e7ca09d4d5f_Anuphan-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:Anuphan;src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6ab03af8bae381fe8af7b3fd_Anuphan-SemiBold.ttf") format("truetype");font-weight:600;font-style:normal;font-display:swap}
:root{color-scheme:light;--ink:#382a21;--muted:#746459;--paper:#f4efe6;--card:#fffdf8;--line:#d7ccbd;--gold:#f5e2b5;--brown:#704b30;--soft:#ece3d5;--green:#365c46;font-family:Anuphan,Tahoma,"Noto Sans Thai",sans-serif;font-synthesis:none}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-size:16px;line-height:1.65}button,input,textarea{font:inherit}button,a,input,textarea,summary{-webkit-tap-highlight-color:transparent}button{min-height:46px;cursor:pointer;border:1px solid var(--line);border-radius:10px;padding:10px 14px;background:var(--card);color:var(--ink)}button:disabled{cursor:default;opacity:.55}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid #9a6f28;outline-offset:3px}[hidden]{display:none!important}p{margin:8px 0}h1,h2,h3{line-height:1.4;font-weight:600;overflow-wrap:anywhere}h1{font-size:clamp(26px,5vw,38px);margin:6px 0 10px}h2{font-size:21px;margin:0}h3{font-size:19px;margin:0}a{color:var(--brown)}.wrap{width:min(100% - 32px,960px);margin:auto}.top{background:#30251f;padding-top:env(safe-area-inset-top);color:var(--gold)}.top-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:68px}.top img{width:118px;height:44px;object-fit:contain}.top span{font-size:10px;letter-spacing:.13em;max-width:100px;text-align:right;line-height:1.5}main{padding:22px 0 calc(120px + env(safe-area-inset-bottom))}.kicker{font-size:11px;letter-spacing:.12em;color:var(--brown);font-weight:600}.muted{color:var(--muted);font-size:14px}.person{display:inline-block;padding:5px 11px;border-radius:8px;background:var(--soft);font-size:15px;overflow-wrap:anywhere;max-width:100%}.brief{margin:18px 0 22px;border:1px solid var(--line);border-radius:14px;background:var(--card);padding:2px 16px 12px}.brief summary{min-height:48px;cursor:pointer;font-size:16px;font-weight:600;padding:10px 0}.brief-copy{white-space:pre-wrap;overflow-wrap:anywhere;font-size:16px}.personal{border-top:1px solid var(--line);margin-top:14px;padding-top:12px}.personal strong{font-size:14px}.personal p{margin:4px 0 0}.section-heading{display:flex;gap:14px;justify-content:space-between;align-items:center;margin:20px 0 12px}.section-heading .muted{margin:0;flex-shrink:0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{min-width:0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--card)}.card.selected{border-color:var(--brown);box-shadow:0 0 0 1px var(--brown)}.photo-open{display:block;position:relative;width:100%;padding:0;border:0;border-radius:0;aspect-ratio:3/4;overflow:hidden;background:#e4d9ca}.photo-open:focus-visible{outline-offset:-4px}.photo-open img,.gallery img{display:block;width:100%;height:100%;object-fit:contain}.photo-placeholder{position:absolute;inset:0;display:grid;place-content:center;padding:12px;text-align:center;color:#614a34;font-size:13px}.photo-count{position:absolute;bottom:9px;right:9px;padding:2px 7px;font-size:11px;background:var(--card);border-radius:5px;pointer-events:none}.card-body{padding:12px}.metrics{min-height:22px;font-size:13px;line-height:1.6;color:var(--muted);margin:5px 0 10px}.choose{width:100%;font-size:14px;font-weight:600;padding:8px 7px;background:var(--soft);border-color:transparent}.card.selected .choose,.primary{background:var(--ink);color:var(--gold);border-color:var(--ink)}.primary{font-weight:600}.section-note{font-size:13px;color:var(--muted);margin:12px 0 0}.answers{margin-top:26px;padding-top:23px;border-top:1px solid var(--line);scroll-margin-top:16px}.answer-title{display:flex;align-items:center;justify-content:space-between;gap:12px}.answer-title button{padding:7px 12px;font-size:14px}.ranked{list-style:none;margin:12px 0;padding:0}.ranked li{display:grid;grid-template-columns:26px minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)}.rank{font-size:17px;font-weight:600;color:var(--brown)}.rank-name{overflow-wrap:anywhere;font-weight:600}.rank-actions{display:flex;gap:2px}.rank-actions button{width:44px;min-width:44px;min-height:44px;padding:6px;font-size:20px;background:transparent;border-color:transparent}.empty-choice{font-size:15px;color:var(--muted);padding:10px 0}.no-match{display:flex;gap:11px;align-items:flex-start;padding:13px 0;font-size:16px;cursor:pointer}.no-match input{width:21px;height:21px;flex-shrink:0;margin:3px 0 0;accent-color:var(--brown)}.field-label{display:block;font-size:15px;font-weight:600;margin:11px 0 6px}textarea{display:block;width:100%;min-height:108px;resize:vertical;border:1px solid #cbbdad;border-radius:11px;padding:12px;background:var(--card);color:var(--ink);font-size:16px;line-height:1.6}textarea:disabled{opacity:1;color:var(--ink)}.form-actions{display:flex;gap:10px;margin-top:14px}.form-actions button{flex:1;font-size:15px}.status{margin:13px 0 0;padding:11px 13px;border-radius:10px;background:var(--soft);color:#614a34;font-size:14px;overflow-wrap:anywhere}.status[data-kind=success]{background:#e8eee8;color:#2c5038}.status[data-kind=error]{background:#f4e5dd;color:#822f22}.status:empty{display:none}.conflict{margin:14px 0;padding:15px;border:1px solid #cbbdad;border-radius:12px;background:var(--card)}.conflict h3{font-size:17px}.conflict p{font-size:14px}.conflict pre{font:14px/1.7 Anuphan,Tahoma,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0;padding:12px;background:var(--soft);border-radius:9px}.conflict-actions{display:flex;flex-wrap:wrap;gap:8px}.conflict-actions button{font-size:14px}.sticky{position:fixed;inset:auto 0 0;z-index:5;border-top:1px solid var(--line);background:var(--card);padding:11px 0 calc(11px + env(safe-area-inset-bottom))}.sticky-inner{display:flex;align-items:center;gap:16px;max-width:700px}.sticky-meta{min-width:0;flex:1}.sticky-meta strong{display:block;font-size:15px}.sticky-meta small{display:block;color:var(--muted);font-size:12px}.sticky button{font-size:14px;flex-shrink:0}.gate{max-width:520px;margin:25px auto;padding:24px 20px;border:1px solid var(--line);border-radius:16px;background:var(--card)}.gate h1{font-size:25px}.gate p{font-size:15px}.gate button{margin-top:12px}.footer{border-top:1px solid var(--line);margin-top:24px;padding-top:14px;font-size:13px;color:var(--muted)}dialog{border:0;border-radius:18px;padding:0;background:var(--card);color:var(--ink);width:calc(100% - 28px);max-width:640px;max-height:90dvh}dialog::backdrop{background:#231a15b8}.dialog-head{display:flex;align-items:center;justify-content:space-between;gap:14px;position:sticky;top:0;z-index:1;padding:12px 16px;background:var(--card);border-bottom:1px solid var(--line)}.dialog-head h2{font-size:20px}.dialog-head button{width:44px;padding:4px;font-size:23px;border-color:transparent}.gallery{display:grid;gap:12px;padding:14px}.gallery-photo{position:relative;aspect-ratio:3/4;background:#e4d9ca;border-radius:9px;overflow:hidden}.gallery-caption{margin:0;padding:0 16px 16px;font-size:13px;color:var(--muted)}
@media(min-width:700px){.wrap{width:min(100% - 48px,960px)}.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.card-body{padding:16px}.card h3{font-size:21px}.answers{max-width:700px;margin-left:auto;margin-right:auto}.brief{padding-left:20px;padding-right:20px}.metrics{font-size:14px}}
@media(max-width:350px){.grid{gap:9px}.card-body{padding:10px}.card h3{font-size:17px}.choose{font-size:13px}.top span{font-size:9px}.form-actions{gap:8px}.form-actions button{padding:10px}.ranked li{gap:5px}.rank-actions{gap:0}}
.payment-panel{max-width:700px;margin:24px auto 0;padding:20px;border:1px solid var(--line);border-radius:15px;background:var(--card)}.payment-panel h2{margin:2px 0 10px}.payment-panel .payment-copy{font-size:15px;color:var(--muted)}.payment-values{margin:15px 0;border-top:1px solid var(--line)}.payment-values>div{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid var(--line)}.payment-values dt{font-size:14px;color:var(--muted)}.payment-values dd{margin:0;font-size:17px;font-weight:600;text-align:right;overflow-wrap:anywhere}.payment-values .payment-total dd{font-size:24px}.payment-values .payment-current dd{color:var(--brown)}.payment-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:15px}.payment-actions button{flex:1;font-size:14px}.payment-recovery{display:inline-flex;align-items:center;min-height:44px;margin-top:10px;text-underline-offset:4px;font-size:15px}.selection-locked{margin:14px 0;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--card)}.selection-locked p{font-size:14px}.selection-locked button{font-size:14px;margin-top:8px}.selection-locked a{display:inline-flex;align-items:center;min-height:44px;font-size:14px}.payment-panel [data-kind=error]{color:#822f22}@media(max-width:350px){.payment-panel{padding:16px}.payment-values>div{gap:12px}.payment-values dd{font-size:16px}.payment-actions{flex-direction:column}}
.final-actions{margin-top:16px;padding-top:15px;border-top:1px solid var(--line)}.final-actions>button{width:100%;font-size:15px}.final-actions p{font-size:14px}.final-confirm-body{padding:16px}.final-confirm-body p{font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere}.final-confirm-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.final-confirm-actions button{flex:1;min-width:140px;font-size:14px}
@media(prefers-reduced-motion:no-preference){button{transition:background-color .16s ease,border-color .16s ease}.card{transition:border-color .16s ease,box-shadow .16s ease}}
</style>
</head>
<body>
<header class="top"><div class="wrap top-row"><img id="brand-logo" width="118" height="44" alt="MMD Privé"><span>CURATED<br>SELECTION</span></div></header>
<main class="wrap">
  <section id="gate" class="gate"><p class="kicker">CURATED SELECTION</p><h1 id="gate-title">กำลังเปิด Presentation</h1><p id="gate-copy" role="status" aria-live="polite">กำลังตรวจลิงก์สำหรับคุณ…</p><button id="retry" type="button" hidden>ลองเปิดอีกครั้ง</button><noscript><p>เปิด JavaScript เพื่อดูโปรไฟล์และส่งคำตอบ</p></noscript></section>
  <div id="workspace" hidden>
    <p class="kicker">SELECTED FOR YOUR REQUEST</p><h1 id="heading"></h1>
    <p class="person" id="participant-label"></p><p class="muted" id="expires"></p>
    <details class="brief" open><summary>โจทย์สำหรับการเลือกครั้งนี้</summary><p id="brief-copy" class="brief-copy"></p><div id="personal-brief" class="personal" hidden><strong>สิ่งที่อยากได้สำหรับคุณ</strong><p id="personal-copy" class="brief-copy"></p></div></details>
    <div class="section-heading"><h2>ตัวเลือกสำหรับคุณ</h2><p id="model-count" class="muted"></p></div>
    <p id="instructions" class="muted"></p><div id="models" class="grid"></div>
    <p class="section-note">แตะรูปเพื่อเปิดดูทั้งหมด · โปรไฟล์ผ่านการคัดเบื้องต้น ความพร้อมและรายละเอียดงานต้องยืนยันอีกครั้ง</p>
    <section id="answers" class="answers" aria-labelledby="answers-heading">
      <div class="answer-title"><h2 id="answers-heading">คำตอบของคุณ</h2><button id="edit" type="button" hidden>แก้ไขคำตอบ</button></div>
      <p id="answer-state" class="muted"></p><ol id="ranked" class="ranked" aria-label="อันดับที่สนใจ"></ol>
      <p id="empty-choice" class="empty-choice">ยังไม่ได้เลือกคนที่สนใจ</p>
      <label class="no-match"><input id="no-match" type="checkbox"><span>ยังไม่มีคนที่ตรงโจทย์</span></label>
      <label id="note-label" class="field-label" for="note">สิ่งที่อยากให้เราเช็กเพิ่มเติม (ถ้ามี)</label><textarea id="note" maxlength="1000" aria-describedby="note-help"></textarea><p id="note-help" class="muted">แจ้งความชอบหรือเงื่อนไขเพิ่มเติมได้ไม่เกิน 1,000 ตัวอักษร</p>
      <div id="conflict" class="conflict" hidden><h3>มีคำตอบใหม่จากลิงก์นี้</h3><p>ตัวเลือกที่คุณกำลังแก้ไขยังอยู่ ตรวจคำตอบล่าสุดก่อนส่งอีกครั้ง</p><button id="compare" type="button">เปรียบเทียบคำตอบล่าสุด</button><div id="comparison" hidden><pre id="latest-answer"></pre><div class="conflict-actions"><button id="use-latest" type="button">ใช้คำตอบล่าสุด</button><button id="keep-local" type="button">ใช้ที่เลือกในหน้านี้</button></div></div></div>
      <div id="selection-locked" class="selection-locked" hidden><p>งานนี้มีรายการชำระเงินหรือรับหลักฐานแล้ว ตัวเลือกที่แก้ไขยังไม่ได้บันทึก หากต้องการเปลี่ยนตัวเลือก ให้แจ้งผ่านหน้าติดตามงาน</p><a id="locked-recovery" rel="noreferrer" hidden>ติดตามงาน / แจ้งปัญหา</a><div><button id="locked-payment-retry" type="button">ตรวจลิงก์ติดตามงาน</button><button id="reload-locked-answer" type="button">ดูคำตอบที่ยืนยันไว้</button></div></div>
      <div id="save-actions" class="form-actions"><button id="draft" type="button">บันทึกร่าง</button><button id="submit" type="button" class="primary">ส่งคำตอบของฉัน</button></div>
      <p id="draft-note" class="muted" hidden>หากบันทึกเป็นร่าง คำตอบเดิมจะพักไว้จนกว่าคุณจะส่งคำตอบอีกครั้ง</p>
      <div id="final-actions" class="final-actions" hidden><p id="final-state" role="status"></p><button id="finalize-open" type="button" class="primary">ยืนยันตัวเลือกสุดท้าย</button><p id="final-help" class="muted">ยืนยันแล้วแก้ไขไม่ได้ และจะปล่อยคิวคนที่ไม่ได้เลือก</p></div>
      <p id="status" class="status" role="status" aria-live="polite"></p>
    </section>
    <section id="payment-next-step" class="payment-panel" data-curated-payment aria-labelledby="payment-heading" hidden>
      <p class="kicker">YOUR BOOKING</p><h2 id="payment-heading">ขั้นต่อไปของงานคุณ</h2><p id="payment-summary" class="payment-copy" role="status" aria-live="polite"></p>
      <dl id="payment-amounts" class="payment-values" hidden><div class="payment-total"><dt>ยอดงานที่ยืนยัน</dt><dd id="payment-total"></dd></div><div><dt>มัดจำ 20%</dt><dd id="payment-deposit"></dd></div><div><dt>ส่วนที่เหลือ 80%</dt><dd id="payment-balance"></dd></div><div><dt>ยอดชำระที่ตรวจยืนยันแล้ว</dt><dd id="payment-paid"></dd></div><div class="payment-current"><dt>ยอดคงเหลือปัจจุบัน</dt><dd id="payment-remaining"></dd></div></dl>
      <p id="payment-due" class="muted" hidden></p><p id="payment-current-note" class="muted" hidden>ยอดคงเหลือปัจจุบันคิดจากยอดที่ตรวจยืนยันและเครดิตที่ใช้แล้ว ไม่รวมหลักฐานที่รอตรวจ</p><p id="payment-lock-note" class="muted" hidden>หากต้องการเปลี่ยนตัวเลือกหลังมีรายการชำระเงินหรือส่งหลักฐาน ให้แจ้งผ่านหน้าติดตามงาน</p>
      <div class="payment-actions"><button id="payment-continue" class="primary" type="button" hidden>ไปชำระเงิน</button><button id="payment-refresh" type="button">ตรวจสถานะอีกครั้ง</button></div><a id="payment-recovery" class="payment-recovery" rel="noreferrer" hidden>ติดตามงาน / แจ้งปัญหา</a>
    </section>
    <p id="selection-footer" class="footer">คำตอบนี้เป็นของคุณคนเดียว แก้ไขได้จนกว่าลิงก์จะหมดอายุ การเลือกยังไม่ใช่การยืนยันงาน ราคา หรือการชำระเงิน โปรดเก็บลิงก์ รูป และข้อมูลไว้เพื่อการพิจารณางานนี้</p>
  </div>
</main>
<aside id="sticky" class="sticky" hidden><div class="wrap sticky-inner"><div class="sticky-meta"><strong id="selection-count"></strong><small id="selection-hint"></small></div><button id="review" class="primary" type="button">ตรวจคำตอบ</button></div></aside>
<dialog id="photos" aria-labelledby="photos-heading"><div class="dialog-head"><h2 id="photos-heading"></h2><button id="close-photos" type="button" aria-label="ปิดรูปทั้งหมด">×</button></div><div id="gallery" class="gallery"></div><p class="gallery-caption">รูปสำหรับพิจารณางานนี้เท่านั้น</p></dialog>
<dialog id="final-confirm" aria-labelledby="final-confirm-heading" aria-describedby="final-confirm-copy"><div class="final-confirm-body"><h2 id="final-confirm-heading">ยืนยันตัวเลือกสุดท้าย</h2><p id="final-confirm-choices"></p><p id="final-confirm-copy">เมื่อยืนยันแล้วจะแก้ไขไม่ได้ และคนที่ไม่ได้เลือกจะได้รับแจ้งปล่อยคิว</p><div class="final-confirm-actions"><button id="final-cancel" type="button">กลับไปตรวจ</button><button id="final-confirm-submit" type="button" class="primary">ยืนยันตัวเลือกสุดท้าย</button></div></div></dialog>
<script nonce="${attribute(nonce)}">(${mount.toString()})(${scriptLogo});</script>
</body></html>`;
}

function mount(logo) {
  'use strict';
  const q = id => document.getElementById(id);
  const node = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
  const idPattern = /^[a-f0-9]{32}$/, tokenPattern = /^[A-Za-z0-9_-]{43}$/;
  const address = new URL(location.href), fragment = new URLSearchParams(address.hash.slice(1));
  const presentationId = fragment.get('p') || address.searchParams.get('p') || '';
  const participantId = fragment.get('u') || address.searchParams.get('u') || '';
  const validIds = idPattern.test(presentationId) && idPattern.test(participantId);
  const storageKey = 'mmd-curated-selection:' + presentationId + ':' + participantId;
  let token = '', accessValid = false;
  // Consume the fragment before assigning any external asset URL. Invalid
  // incoming tokens never fall back to another token saved in the same tab.
  try {
    if (fragment.has('t')) {
      token = fragment.get('t') || '';
      try { if (validIds && tokenPattern.test(token)) sessionStorage.setItem(storageKey, token); else sessionStorage.removeItem(storageKey); } catch {}
    } else { try { token = sessionStorage.getItem(storageKey) || ''; } catch {} }
    accessValid = address.searchParams.get('curated') === 'selection' && validIds && tokenPattern.test(token);
  } finally {
    address.hash = '';
    for (const key of ['t', 'g', 'token']) address.searchParams.delete(key);
    if (validIds) { address.searchParams.set('p', presentationId); address.searchParams.set('u', participantId); }
    else { address.searchParams.delete('p'); address.searchParams.delete('u'); }
    try { history.replaceState(null, '', address.pathname + address.search); } catch { accessValid = false; }
    q('brand-logo').src = logo;
  }
  const endpoint = '/v1/partner/model-selections/curated/' + presentationId + '/';
  let view = null, selected = [], dirty = false, editing = true, busy = false, loading = false, ended = false;
  let pendingOperation = null, comparison = null, conflicted = false, generation = 0, expiryTimer = null, suspended = false;
  let pendingFinalOperation = null;
  let payment = null, paymentBusy = false, paymentError = '', paymentVersion = 0, paymentLockReported = false;
  const objects = new Map(), imageRequests = new Map(), controllers = new Set();
  const observedImages = new Map();
  const imageObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      const load = observedImages.get(entry.target); observedImages.delete(entry.target); imageObserver.unobserve(entry.target);
      if (load) load();
    }
  }, { rootMargin: '200px 0px' }) : null;
  let imageQueue = [], activeImages = 0;
  const status = (text, kind = '') => { q('status').textContent = text; q('status').dataset.kind = kind; };
  const dateLabel = value => new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });

  function gate(title, copy, retry) {
    q('gate-title').textContent = title; q('gate-copy').textContent = copy; q('retry').hidden = !retry;
    q('gate').hidden = false; q('workspace').hidden = true; q('sticky').hidden = true;
    if (q('photos').open) q('photos').close();
    if (q('final-confirm').open) q('final-confirm').close();
  }
  function releaseImages() {
    generation++;
    if (imageObserver) imageObserver.disconnect(); observedImages.clear();
    for (const controller of controllers) controller.abort();
    for (const object of objects.values()) URL.revokeObjectURL(object);
    for (const job of imageQueue) job.reject(Object.assign(Error('aborted'), { name: 'AbortError' }));
    objects.clear(); imageRequests.clear(); imageQueue = [];
    q('models').replaceChildren(); q('gallery').replaceChildren();
  }
  function closeLink(message, terminal = true) {
    if (terminal) { ended = true; try { sessionStorage.removeItem(storageKey); } catch {} }
    clearTimeout(expiryTimer); releaseImages();
    gate('ยังเปิด Presentation นี้ไม่ได้', message, !terminal);
  }
  function handleAccessError(error) {
    if (error.status === 401 || error.status === 410 || error.status === 404) {
      closeLink('ลิงก์นี้หมดอายุ ถูกปิด หรือเปลี่ยนแล้ว กรุณาขอลิงก์ใหม่สำหรับคุณ'); return true;
    }
    if (error.message === 'source_review_required') {
      closeLink('โปรไฟล์ชุดนี้อยู่ระหว่างตรวจสอบข้อมูล กรุณาลองเปิดใหม่ภายหลัง', false); return true;
    }
    return false;
  }
  function current() {
    if (ended || !view || suspended) return false;
    if (Date.parse(view.expiresAt) <= Date.now()) { closeLink('ลิงก์นี้หมดอายุแล้ว กรุณาขอลิงก์ใหม่สำหรับคุณ'); return false; }
    return true;
  }
  async function api(action, payload, photoId) {
    const epoch = generation, controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), action === 'finalize' ? 45000 : action === 'payment' ? 30000 : 20000);
    try {
      const response = await fetch(endpoint + action + (photoId ? '/' + encodeURIComponent(photoId) : ''), {
        method: payload ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { authorization: 'Bearer ' + token, ...(payload ? { 'content-type': 'application/json' } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {})
      });
      if (epoch !== generation) throw Object.assign(Error('aborted'), { name: 'AbortError' });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw Object.assign(Error(typeof body?.error === 'string' ? body.error : 'request_failed'), { status: response.status });
      }
      if (photoId) {
        if ((response.headers.get('content-type') || '').split(';')[0] !== 'image/webp') throw Error('invalid_media');
        return await response.blob();
      }
      const body = await response.json(); if (body?.ok !== true) throw Error('request_failed'); return body;
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  function validateView(data) {
    if (data?.id !== presentationId || data.participant?.id !== participantId ||
        !Number.isInteger(data.participant.revision) || data.participant.revision < 0 ||
        !['pending', 'draft', 'submitted'].includes(data.participant.status) ||
        typeof data.participant.label !== 'string' || typeof data.brief?.title !== 'string' ||
        typeof data.brief.details !== 'string' || !Number.isInteger(data.brief.selection_limit) ||
        data.brief.selection_limit < 1 || data.brief.selection_limit > 5 || !Number.isFinite(Date.parse(data.expiresAt)) ||
        !Array.isArray(data.models) || !data.models.length || data.models.length > 12 ||
        data.models.some(m => !idPattern.test(m.id) || typeof m.name !== 'string' || !Array.isArray(m.photos) || !m.photos.length || m.photos.some(p => !idPattern.test(p.id))) ||
        new Set(data.models.map(m => m.id)).size !== data.models.length) throw Error('invalid_presentation');
    if (data.finalization != null && (!idPattern.test(data.finalization.id) || !Number.isFinite(Date.parse(data.finalization.finalizedAt)) ||
        !['pending', 'delivering', 'delivered', 'error'].includes(data.finalization.deliveryStatus))) throw Error('invalid_presentation');
    return data;
  }
  function canReadPayment() {
    return !ended && !suspended && view?.participant.role === 'primary' && view.participant.status === 'submitted' &&
      view.participant.response?.noMatch !== true && view.participant.response?.modelIds?.length > 0;
  }
  function canPresentPayment() { return canReadPayment() && !editing && !dirty && !conflicted; }
  function paymentLocks(value) {
    return value?.proof_received === true || value?.verified_paid_thb > 0 || value?.status === 'paid' ||
      (Number.isFinite(value?.remaining_thb) && Number.isFinite(value?.total_thb) && value.remaining_thb < value.total_thb);
  }
  function safePaymentUrl(raw, path) {
    if (typeof raw !== 'string') throw Error('invalid_payment_link');
    const link = new URL(raw), keys = [...link.searchParams.keys()], t = link.searchParams.get('t');
    if (link.origin !== 'https://mmdbkk.com' || link.pathname !== path || link.hash || link.username || link.password ||
        keys.length !== 1 || keys[0] !== 't' || !t || t.length > 8192 || /[\u0000-\u0020]/.test(t)) throw Error('invalid_payment_link');
    return link.href;
  }
  function validatePayment(value) {
    const preliminary = ['awaiting_quote', 'awaiting_selection', 'selection_review_required'];
    if (preliminary.includes(value?.status)) return { status: value.status, can_pay: false };
    if (!value || value.currency !== 'THB' || typeof value.session_id !== 'string' || !value.session_id ||
        !['awaiting_deposit', 'awaiting_balance', 'pending_review', 'balance_pending', 'paid', 'review_required'].includes(value.status) ||
        !['deposit', 'balance', 'paid', 'review'].includes(value.stage) ||
        !['total_thb', 'deposit_thb', 'balance_thb', 'remaining_thb', 'verified_paid_thb'].every(key => Number.isFinite(value[key]) && value[key] >= 0) ||
        value.total_thb <= 0 || ![null, 'before_start', 'after_work'].includes(value.balance_due_when)) throw Error('invalid_payment');
    const recovery = safePaymentUrl(value.recovery_url, '/sigil/recovery');
    const checkout = value.checkout_url == null ? null : safePaymentUrl(value.checkout_url, '/sigil/pay');
    const ready = value.can_pay === true && checkout &&
      ((value.stage === 'deposit' && value.status === 'awaiting_deposit') || (value.stage === 'balance' && value.status === 'awaiting_balance'));
    return { ...value, recovery_url: recovery, checkout_url: checkout, can_pay: Boolean(ready) };
  }
  function invalidatePayment() {
    paymentVersion++; payment = null; paymentBusy = false; paymentError = '';
  }
  function money(value) {
    return value.toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }) + ' บาท';
  }
  function renderPayment() {
    const show = canPresentPayment(), section = q('payment-next-step');
    section.hidden = !show;
    for (const id of ['payment-recovery', 'locked-recovery']) { q(id).hidden = true; q(id).removeAttribute('href'); }
    q('payment-continue').hidden = true; q('payment-amounts').hidden = true;
    q('payment-due').hidden = true; q('payment-current-note').hidden = true; q('payment-lock-note').hidden = true;
    q('payment-refresh').disabled = busy || paymentBusy; q('locked-payment-retry').disabled = busy || paymentBusy;
    q('reload-locked-answer').disabled = busy || loading;
    if (canReadPayment() && payment?.recovery_url && !q('selection-locked').hidden) {
      q('locked-recovery').href = payment.recovery_url; q('locked-recovery').hidden = false;
    }
    if (!show) return;
    const summary = q('payment-summary'); summary.dataset.kind = paymentError ? 'error' : '';
    if (paymentBusy) { summary.textContent = 'กำลังตรวจยอดและสถานะล่าสุด…'; return; }
    if (paymentError) { summary.textContent = paymentError; return; }
    if (!payment) { summary.textContent = 'รับคำตอบแล้ว กดตรวจสถานะเพื่อดูขั้นต่อไป'; return; }
    const messages = {
      awaiting_quote: 'รับตัวเลือกแล้ว รอยืนยันรายละเอียดและยอดงานก่อนชำระ',
      awaiting_selection: 'รอคำตอบที่ส่งแล้วก่อนตรวจยอดงาน',
      selection_review_required: 'ตัวเลือกเปลี่ยนจากยอดเดิม รอตรวจยอดให้ตรงกับคนที่เลือก',
      awaiting_deposit: 'ยอดมัดจำ 20% พร้อมชำระ ตรวจรายละเอียดก่อนดำเนินการต่อ',
      awaiting_balance: 'มัดจำผ่านการตรวจแล้ว ยอดคงเหลือพร้อมชำระ',
      pending_review: 'รับหลักฐานแล้ว อยู่ระหว่างตรวจสอบยอด กรุณารอผลก่อนชำระซ้ำ',
      balance_pending: payment.balance_due_when === 'after_work' ? 'ส่วนที่เหลือชำระหลังจบงาน รอเปิดยอดตามเงื่อนไขงาน' : 'รอเปิดยอดคงเหลือตามเงื่อนไขงาน',
      paid: 'ยอดงานครบแล้ว ติดตามงานหรือแจ้งปัญหาได้จากลิงก์ด้านล่าง',
      review_required: 'ยอดงานต้องตรวจสอบเพิ่มเติม ติดตามสถานะหรือแจ้งปัญหาได้จากลิงก์ด้านล่าง'
    };
    summary.textContent = messages[payment.status];
    if (!payment.session_id) return;
    q('payment-amounts').hidden = false;
    for (const [id, field] of [['payment-total', 'total_thb'], ['payment-deposit', 'deposit_thb'], ['payment-balance', 'balance_thb'], ['payment-paid', 'verified_paid_thb'], ['payment-remaining', 'remaining_thb']]) q(id).textContent = money(payment[field]);
    q('payment-due').textContent = payment.balance_due_when === 'before_start' ? 'ส่วนที่เหลือชำระก่อนเริ่มงาน' : payment.balance_due_when === 'after_work' ? 'ส่วนที่เหลือชำระหลังจบงาน' : 'กำหนดชำระส่วนที่เหลือรอยืนยันตามรายละเอียดงาน';
    q('payment-due').hidden = false; q('payment-current-note').hidden = false;
    q('payment-lock-note').hidden = !(paymentLockReported || paymentLocks(payment));
    q('payment-recovery').href = payment.recovery_url; q('payment-recovery').hidden = false;
    if (payment.can_pay) {
      q('payment-continue').hidden = false; q('payment-continue').disabled = busy || paymentBusy;
      q('payment-continue').textContent = payment.stage === 'deposit' ? 'ชำระมัดจำ 20% · ' + money(payment.deposit_thb) : 'ชำระยอดคงเหลือ · ' + money(payment.remaining_thb);
    }
  }
  async function loadPayment(forLockedRecovery = false) {
    if (paymentBusy || !canReadPayment() || (!forLockedRecovery && !canPresentPayment()) || !current()) return null;
    const version = ++paymentVersion, revision = view.participant.revision;
    paymentBusy = true; payment = null; paymentError = ''; renderAnswer();
    try {
      const result = await api('payment');
      if (version !== paymentVersion || revision !== view.participant.revision || !canReadPayment() ||
          (!forLockedRecovery && !canPresentPayment())) return null;
      payment = validatePayment(result.payment);
      if (payment.session_id) paymentLockReported = paymentLocks(payment);
      return payment;
    } catch (error) {
      if (version !== paymentVersion || suspended || ended) return null;
      if (handleAccessError(error)) return null;
      paymentError = 'ยังตรวจข้อมูลการชำระเงินไม่ได้ คำตอบของคุณบันทึกแล้ว กดตรวจสถานะอีกครั้งได้';
      return null;
    } finally {
      if (version === paymentVersion) { paymentBusy = false; renderAnswer(); }
    }
  }
  async function openPayment(kind, forLockedRecovery = false) {
    if (paymentBusy || busy || !canReadPayment() || (!forLockedRecovery && !canPresentPayment())) return;
    // Re-read authority immediately before navigation; a slip may have arrived
    // after the card was displayed. Historical proof locks editing, while the
    // server's can_pay flag still permits a separately verified balance stage.
    const latest = await loadPayment(forLockedRecovery);
    if (!latest || !current() || (!forLockedRecovery && !canPresentPayment())) return;
    if (kind === 'checkout' && !latest.can_pay) return;
    const link = kind === 'checkout' ? latest.checkout_url : latest.recovery_url;
    if (!link) return;
    try { location.assign(safePaymentUrl(link, kind === 'checkout' ? '/sigil/pay' : '/sigil/recovery')); }
    catch { paymentError = 'ยังเปิดหน้าที่ต้องการไม่ได้ กรุณาลองอีกครั้ง'; renderPayment(); }
  }
  function drainImages() {
    // Every image read rechecks the live source and request. Keep one in flight
    // per participant instead of bursting those checks for an entire gallery.
    while (activeImages < 1 && imageQueue.length) {
      const job = imageQueue.shift(); activeImages++;
      Promise.resolve().then(job.work).then(job.resolve, job.reject).finally(() => { activeImages--; drainImages(); });
    }
  }
  function imageUrl(id) {
    if (objects.has(id)) return Promise.resolve(objects.get(id));
    if (imageRequests.has(id)) return imageRequests.get(id);
    const epoch = generation;
    const promise = new Promise((resolve, reject) => {
      imageQueue.push({ resolve, reject, work: async () => {
        if (epoch !== generation || !current()) throw Object.assign(Error('aborted'), { name: 'AbortError' });
        const blob = await api('media', null, id);
        if (epoch !== generation || !current()) throw Object.assign(Error('aborted'), { name: 'AbortError' });
        const object = URL.createObjectURL(blob); objects.set(id, object); return object;
      } });
      drainImages();
    });
    imageRequests.set(id, promise);
    promise.catch(() => { if (imageRequests.get(id) === promise) imageRequests.delete(id); });
    return promise;
  }
  function paintImage(holder, photo, name, lazy = false) {
    const epoch = generation, placeholder = node('span', 'กำลังเปิดรูป…'); placeholder.className = 'photo-placeholder'; holder.append(placeholder);
    const load = () => {
      if (epoch !== generation || !holder.isConnected) return;
      imageUrl(photo.id).then(src => {
        if (epoch !== generation || !holder.isConnected || !current()) return;
        const img = node('img'); img.alt = name; img.draggable = false; img.decoding = 'async';
        img.onload = () => placeholder.remove();
        img.onerror = () => { img.remove(); placeholder.textContent = 'รูปนี้เปิดไม่ได้ ลองเปิดอีกครั้ง'; };
        img.src = src; holder.prepend(img);
      }).catch(error => {
        if (epoch !== generation || !holder.isConnected || suspended || ended) return;
        if (handleAccessError(error)) return;
        placeholder.textContent = 'รูปนี้ยังเปิดไม่ได้ แตะเพื่อเปิดอีกครั้ง';
      });
    };
    if (lazy && imageObserver) { observedImages.set(holder, load); imageObserver.observe(holder); }
    else load();
  }
  function openPhotos(model) {
    if (!current()) return;
    q('photos-heading').textContent = model.name; q('gallery').replaceChildren();
    for (const [index, photo] of model.photos.entries()) {
      const holder = node('div'); holder.className = 'gallery-photo'; q('gallery').append(holder); paintImage(holder, photo, model.name + ' · รูป ' + (index + 1));
    }
    q('photos').showModal();
  }
  function renderModels() {
    if (imageObserver) imageObserver.disconnect(); observedImages.clear();
    q('models').replaceChildren();
    for (const model of view.models) {
      const card = node('article'); card.className = 'card'; card.dataset.model = model.id;
      const photo = node('button'); photo.type = 'button'; photo.className = 'photo-open'; photo.setAttribute('aria-label', 'ดูรูปทั้งหมดของ ' + model.name);
      photo.addEventListener('click', () => openPhotos(model));
      const count = node('span', model.photos.length + ' รูป'); count.className = 'photo-count'; photo.append(count);
      const body = node('div'); body.className = 'card-body'; body.append(node('h3', model.name));
      const metrics = node('p', [model.age ? model.age + ' ปี' : '', model.height ? model.height + ' ซม.' : '', model.weight ? model.weight + ' กก.' : ''].filter(Boolean).join(' · ')); metrics.className = 'metrics'; body.append(metrics);
      const choose = node('button', 'เลือกคนนี้'); choose.type = 'button'; choose.className = 'choose'; choose.dataset.choose = model.id;
      choose.addEventListener('click', () => toggle(model.id)); body.append(choose); card.append(photo, body); q('models').append(card); paintImage(photo, model.photos[0], model.name, true);
    }
    renderAnswer();
  }
  function changed() { dirty = true; pendingOperation = null; status('มีการแก้ไขที่ยังไม่ได้บันทึก'); renderAnswer(); }
  function toggle(id) {
    if (busy || loading || !editing || !current()) return;
    if (selected.includes(id)) selected = selected.filter(value => value !== id);
    else {
      if (selected.length >= view.brief.selection_limit) { status('เลือกได้ไม่เกิน ' + view.brief.selection_limit + ' คนตามโจทย์นี้ ลบตัวเลือกก่อนเพิ่มคนใหม่', 'error'); return; }
      selected.push(id); q('no-match').checked = false;
    }
    changed();
  }
  function answerSummary(participant, models = view.models) {
    const response = participant.response, state = { pending: 'ยังไม่ได้ตอบ', draft: 'บันทึกเป็นร่าง', submitted: 'ส่งคำตอบแล้ว' }[participant.status];
    if (!response) return state;
    const choices = response.noMatch ? 'ยังไม่มีคนที่ตรงโจทย์' : (response.modelIds || []).map((id, i) => (i + 1) + '. ' + (models.find(m => m.id === id)?.name || 'โปรไฟล์ที่เคยเลือก')).join('\n');
    return [state, choices, response.note].filter(Boolean).join('\n');
  }
  function renderAnswer() {
    if (!view) return;
    const finalized = !!view.finalization;
    const locked = finalized || busy || loading || !editing || ended || suspended || paymentLockReported || paymentLocks(payment);
    for (const card of q('models').querySelectorAll('[data-model]')) {
      const rank = selected.indexOf(card.dataset.model), button = card.querySelector('[data-choose]');
      card.classList.toggle('selected', rank >= 0); button.setAttribute('aria-pressed', String(rank >= 0));
      button.textContent = rank >= 0 ? 'เลือกแล้ว · อันดับ ' + (rank + 1) : 'เลือกคนนี้'; button.disabled = locked;
    }
    q('ranked').replaceChildren();
    for (const [index, id] of selected.entries()) {
      const model = view.models.find(m => m.id === id); if (!model) continue;
      const row = node('li'), rank = node('span', String(index + 1)), label = node('span', model.name), actions = node('div');
      rank.className = 'rank'; label.className = 'rank-name'; actions.className = 'rank-actions';
      for (const [text, title, move] of [['↑', 'เลื่อน ' + model.name + ' ขึ้น', -1], ['↓', 'เลื่อน ' + model.name + ' ลง', 1], ['×', 'นำ ' + model.name + ' ออกจากตัวเลือก', 0]]) {
        const button = node('button', text); button.type = 'button'; button.setAttribute('aria-label', title);
        button.disabled = locked || (move === -1 && index === 0) || (move === 1 && index === selected.length - 1);
        button.onclick = () => { if (busy || !editing || !current()) return; if (!move) selected.splice(index, 1); else [selected[index], selected[index + move]] = [selected[index + move], selected[index]]; changed(); };
        actions.append(button);
      }
      row.append(rank, label, actions); q('ranked').append(row);
    }
    const noMatch = q('no-match').checked;
    q('empty-choice').hidden = selected.length > 0; q('empty-choice').textContent = noMatch ? 'ส่งเหตุผลเพิ่มเติมได้ เพื่อให้เราปรับตัวเลือกให้ตรงโจทย์' : 'ยังไม่ได้เลือกคนที่สนใจ';
    q('no-match').disabled = locked; q('note').disabled = locked;
    q('note-label').textContent = noMatch ? 'อะไรที่ยังไม่ตรงโจทย์' : 'สิ่งที่อยากให้เราเช็กเพิ่มเติม (ถ้ามี)';
    q('note-help').textContent = noMatch ? 'กรอกเหตุผลสั้น ๆ ก่อนส่ง เพื่อให้เราปรับตัวเลือกได้ตรงขึ้น' : 'แจ้งความชอบหรือเงื่อนไขเพิ่มเติมได้ไม่เกิน 1,000 ตัวอักษร';
    q('edit').hidden = finalized || editing || view.participant.status !== 'submitted'; q('edit').disabled = busy || loading || ended || paymentBusy || paymentLockReported || paymentLocks(payment);
    q('save-actions').hidden = finalized;
    q('draft').disabled = locked || conflicted; q('submit').disabled = locked || conflicted;
    q('submit').textContent = busy ? 'กำลังบันทึก…' : !editing && view.participant.status === 'submitted' ? 'ส่งคำตอบแล้ว' : view.participant.status === 'submitted' ? 'ส่งคำตอบใหม่' : 'ส่งคำตอบของฉัน';
    q('draft').textContent = view.participant.status === 'submitted' ? 'บันทึกเป็นร่าง' : 'บันทึกร่าง'; q('draft-note').hidden = finalized || !(editing && view.participant.status === 'submitted');
    const finalReady = view.participant.role === 'primary' && view.participant.status === 'submitted' && !editing && !dirty && !conflicted;
    q('final-actions').hidden = !finalized && !finalReady;
    q('finalize-open').hidden = finalized; q('final-help').hidden = finalized;
    q('finalize-open').disabled = !finalReady || busy || loading || ended || suspended;
    q('final-state').textContent = finalized ? (view.participant.role === 'primary' ? 'ยืนยันตัวเลือกสุดท้ายแล้ว' : 'ผู้เลือกหลักยืนยันตัวเลือกสุดท้ายแล้ว') + ' · ' + dateLabel(view.finalization.finalizedAt) : '';
    q('final-confirm-submit').disabled = busy || loading; q('final-cancel').disabled = busy;
    q('selection-count').textContent = noMatch ? 'ยังไม่มีคนที่ตรงโจทย์' : 'เลือกแล้ว ' + selected.length + ' / ' + view.brief.selection_limit + ' คน';
    q('selection-hint').textContent = dirty ? 'มีการแก้ไขที่ยังไม่ได้บันทึก' : view.participant.status === 'submitted' ? 'ส่งคำตอบแล้ว · แก้ไขได้' : view.participant.status === 'draft' ? 'บันทึกร่างแล้ว · ยังไม่ส่ง' : 'เรียงอันดับตามที่สนใจ';
    q('answer-state').textContent = view.participant.status === 'submitted' && !dirty ? 'ส่งคำตอบแล้ว' + (view.participant.response?.submittedAt ? ' · ' + dateLabel(view.participant.response.submittedAt) : '') : view.participant.status === 'draft' && !dirty ? 'บันทึกร่างแล้ว ยังไม่ได้ส่งคำตอบ' : 'เรียงลำดับคนที่สนใจ อันดับ 1 คือคนที่อยากเลือกมากที่สุด';
    if (finalized) { q('selection-hint').textContent = 'ยืนยันตัวเลือกสุดท้ายแล้ว'; q('answer-state').textContent = 'ปิดการแก้ไขหลังยืนยันตัวเลือกสุดท้าย'; }
    if (paymentLockReported && dirty) q('answer-state').textContent = 'ตัวเลือกที่แก้ไขยังไม่ได้บันทึก';
    renderPayment();
  }
  function applyView(data, preserveEdits) {
    const oldRevision = view?.participant.revision; view = validateView(data);
    if (!current()) return;
    if (view.finalization) {
      preserveEdits = false; conflicted = false; comparison = null; pendingFinalOperation = null;
      q('conflict').hidden = true; if (q('final-confirm').open) q('final-confirm').close();
    }
    if (!(preserveEdits && dirty)) {
      selected = [...(view.participant.response?.modelIds || [])]; q('note').value = view.participant.response?.note || ''; q('no-match').checked = view.participant.response?.noMatch === true;
      dirty = false; editing = !view.finalization && view.participant.status !== 'submitted'; pendingOperation = null;
      q('selection-locked').hidden = true;
    } else if (oldRevision !== undefined && oldRevision !== view.participant.revision) {
      // The user's inputs survive a refresh. Replacing a newer response needs
      // an explicit choice from the comparison panel before another save.
      conflicted = true; comparison = view; showComparison();
    }
    q('heading').textContent = view.brief.title; q('participant-label').textContent = 'คำตอบของ ' + view.participant.label;
    q('expires').textContent = (view.finalization ? 'เปิดดูได้ถึง ' : 'เลือกและแก้ไขได้ถึง ') + dateLabel(view.expiresAt) + ' น. (เวลาไทย)';
    q('brief-copy').textContent = view.brief.details; q('personal-copy').textContent = view.participant.brief || ''; q('personal-brief').hidden = !view.participant.brief;
    q('model-count').textContent = view.models.length + ' คน'; q('instructions').textContent = 'เลือกได้ไม่เกิน ' + view.brief.selection_limit + ' คน แล้วเรียงอันดับที่สนใจ';
    q('selection-footer').textContent = view.participant.role === 'primary'
      ? 'ส่งคำตอบแล้วตรวจอีกครั้งก่อนยืนยันตัวเลือกสุดท้าย เพื่อปล่อยคิวคนที่ไม่ได้เลือก รายละเอียดงานและการชำระเงินดูได้ในขั้นต่อไป โปรดเก็บลิงก์ รูป และข้อมูลไว้สำหรับงานนี้'
      : 'คำตอบนี้เป็นของคุณคนเดียว แก้ไขได้ก่อนผู้เลือกหลักยืนยันตัวเลือกสุดท้ายและก่อนลิงก์หมดอายุ โปรดเก็บลิงก์ รูป และข้อมูลไว้เพื่อการพิจารณางานนี้';
    q('gate').hidden = true; q('workspace').hidden = false; q('sticky').hidden = false;
    invalidatePayment();
    clearTimeout(expiryTimer); expiryTimer = setTimeout(() => { current(); }, Math.max(1, Date.parse(view.expiresAt) - Date.now() + 20)); renderModels();
    if (canPresentPayment()) loadPayment();
  }
  async function refresh(preserveEdits = true) {
    if (loading || busy || ended || !accessValid || suspended) return;
    loading = true; q('retry').disabled = true; renderAnswer();
    try { const data = await api('view'); if (!suspended && !ended) applyView(data, preserveEdits); }
    catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (view && !q('workspace').hidden) status('ยังตรวจข้อมูลล่าสุดไม่ได้ ตัวเลือกที่กำลังแก้ไขยังอยู่ กรุณาลองอีกครั้ง', 'error');
      else gate('ยังเปิดข้อมูลไม่ได้', 'การเชื่อมต่อขัดข้อง กรุณาลองเปิดอีกครั้ง', true);
    } finally { loading = false; q('retry').disabled = false; renderAnswer(); }
  }
  function showComparison() {
    q('conflict').hidden = false; q('comparison').hidden = !comparison; q('compare').hidden = !!comparison;
    if (comparison) q('latest-answer').textContent = answerSummary(comparison.participant, comparison.models);
  }
  async function save(targetStatus) {
    if (busy || loading || !editing || conflicted || view?.finalization || !current()) return;
    const note = q('note').value.trim(), noMatch = q('no-match').checked;
    if (targetStatus === 'submitted' && ((!noMatch && !selected.length) || (noMatch && !note))) {
      status(noMatch ? 'บอกเหตุผลที่ยังไม่ตรงโจทย์ก่อนส่ง' : 'เลือกคนที่สนใจ หรือเลือก “ยังไม่มีคนที่ตรงโจทย์”', 'error'); if (noMatch) q('note').focus(); return;
    }
    const fields = { revision: view.participant.revision, model_ids: [...selected], note, no_match: noMatch, status: targetStatus }, signature = JSON.stringify(fields);
    if (!pendingOperation || pendingOperation.signature !== signature) pendingOperation = { signature, payload: { ...fields, operation_id: crypto.randomUUID() } };
    busy = true; renderAnswer(); status(targetStatus === 'submitted' ? 'กำลังส่งคำตอบ…' : 'กำลังบันทึกร่าง…');
    try {
      const result = await api('save', pendingOperation.payload); if (suspended || ended) return;
      if (result.participant?.id !== participantId || !Number.isInteger(result.participant.revision) || !result.receipt_id) throw Error('unconfirmed_save');
      view = { ...view, participant: result.participant, finalization: result.finalization || view.finalization }; selected = [...(result.participant.response?.modelIds || [])]; q('note').value = result.participant.response?.note || '';
      q('no-match').checked = result.participant.response?.noMatch === true; dirty = false; pendingOperation = null; editing = !view.finalization && result.participant.status !== 'submitted';
      status(result.participant.status === 'submitted' ? 'รับคำตอบของ ' + view.participant.label + ' แล้ว' : 'บันทึกร่างแล้ว กลับมาเลือกต่อได้จากลิงก์เดิม', 'success');
      invalidatePayment();
      if (canPresentPayment()) loadPayment();
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.message === 'selection_finalized') {
        conflicted = true; comparison = null; showComparison();
        try { applyView(await api('view'), false); }
        catch (refreshError) { if (handleAccessError(refreshError)) return; }
        status('ตัวเลือกสุดท้ายได้รับการยืนยันแล้ว การแก้ไขนี้ยังไม่ได้บันทึก', 'error');
      } else if (error.message === 'selection_payment_locked') {
        paymentLockReported = true; editing = false; conflicted = false; comparison = null;
        q('conflict').hidden = true; q('selection-locked').hidden = false;
        status('งานนี้มีรายการชำระเงินหรือรับหลักฐานแล้ว ตัวเลือกที่แก้ไขยังไม่ได้บันทึก แจ้งการเปลี่ยนแปลงผ่านหน้าติดตามงานได้', 'error');
        await loadPayment(true);
      } else if (error.status === 409) { conflicted = true; comparison = null; showComparison(); status('ยังไม่ได้ทับคำตอบล่าสุด กรุณาเปรียบเทียบก่อนส่งอีกครั้ง', 'error'); }
      else status('ยังยืนยันการบันทึกไม่ได้ ตัวเลือกของคุณยังอยู่ กดอีกครั้งเพื่อลองใหม่', 'error');
    } finally { busy = false; renderAnswer(); }
  }
  function openFinalConfirmation() {
    if (busy || loading || editing || dirty || conflicted || view?.finalization || !current() ||
        view.participant.role !== 'primary' || view.participant.status !== 'submitted') return;
    if (!pendingFinalOperation || pendingFinalOperation.revision !== view.participant.revision) {
      pendingFinalOperation = {revision: view.participant.revision, operation_id: crypto.randomUUID(), confirmed: true};
    }
    q('final-confirm-choices').textContent = view.participant.response.noMatch ? 'ยังไม่มีคนที่ตรงโจทย์ · ปล่อยคิวทุกคนในชุดนี้' :
      view.participant.response.modelIds.map((id, index) => (index + 1) + '. ' + view.models.find(model => model.id === id).name).join('\n');
    q('final-confirm').showModal();
  }
  async function confirmFinalization() {
    if (!q('final-confirm').open || busy || loading || !current() || view.finalization || !pendingFinalOperation) return;
    if (editing || dirty || conflicted || pendingFinalOperation.revision !== view.participant.revision) {
      q('final-confirm').close(); status('คำตอบเปลี่ยนแล้ว กรุณาตรวจตัวเลือกอีกครั้งก่อนยืนยัน', 'error'); return;
    }
    busy = true; renderAnswer(); status('กำลังยืนยันตัวเลือกสุดท้าย…');
    try {
      const result = await api('finalize', pendingFinalOperation); if (suspended || ended) return;
      if (result.participant?.id !== participantId || !result.finalization) throw Error('unconfirmed_finalization');
      applyView({...view, participant: result.participant, finalization: result.finalization}, false);
      status('ยืนยันตัวเลือกสุดท้ายแล้ว', 'success');
    } catch (error) {
      if (suspended || ended || handleAccessError(error)) return;
      if (error.status === 409) {
        try { applyView(await api('view'), false); } catch (refreshError) { if (handleAccessError(refreshError)) return; }
        status(view?.finalization ? 'ตัวเลือกสุดท้ายได้รับการยืนยันแล้ว' : 'คำตอบเปลี่ยนแล้ว กรุณาตรวจตัวเลือกก่อนยืนยันอีกครั้ง', view?.finalization ? 'success' : 'error');
      } else status('ยังยืนยันผลไม่ได้ กดยืนยันอีกครั้งเพื่อตรวจผลเดิม', 'error');
    } finally {
      busy = false; if (q('final-confirm').open) q('final-confirm').close(); renderAnswer();
    }
  }
  q('draft').onclick = () => save('draft'); q('submit').onclick = () => save('submitted');
  q('edit').onclick = () => { if (!view?.finalization && !busy && !paymentBusy && !paymentLockReported && !paymentLocks(payment) && current()) { editing = true; status('แก้ไขแล้วส่งคำตอบใหม่ได้ ก่อนลิงก์หมดอายุ'); renderAnswer(); } };
  q('finalize-open').onclick = openFinalConfirmation; q('final-confirm-submit').onclick = confirmFinalization;
  q('final-cancel').onclick = () => { if (!busy) q('final-confirm').close(); };
  q('final-confirm').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  q('note').addEventListener('input', () => { if (!busy && editing) changed(); });
  q('no-match').addEventListener('change', () => { if (!busy && editing) { if (q('no-match').checked) selected = []; changed(); } });
  q('review').onclick = () => q('answers').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  q('close-photos').onclick = () => q('photos').close(); q('retry').onclick = () => refresh(true);
  q('payment-refresh').onclick = () => loadPayment();
  q('payment-continue').onclick = () => openPayment('checkout');
  q('payment-recovery').onclick = event => { event.preventDefault(); openPayment('recovery'); };
  q('locked-recovery').onclick = event => { event.preventDefault(); openPayment('recovery', true); };
  q('locked-payment-retry').onclick = () => loadPayment(true);
  q('reload-locked-answer').onclick = () => refresh(false);
  q('compare').onclick = async () => {
    if (busy || loading || !current()) return;
    q('compare').disabled = true;
    try { comparison = validateView(await api('view')); if (!suspended && !ended) showComparison(); }
    catch (error) { if (!suspended && !ended && !handleAccessError(error)) status('ยังอ่านคำตอบล่าสุดไม่ได้ กรุณาลองอีกครั้ง', 'error'); }
    finally { q('compare').disabled = false; }
  };
  q('use-latest').onclick = () => {
    if (!comparison || busy || !current()) return;
    const latest = comparison; conflicted = false; comparison = null; q('conflict').hidden = true; applyView(latest, false); status('เปิดคำตอบล่าสุดแล้ว');
  };
  q('keep-local').onclick = () => {
    if (!comparison || busy || !current()) return;
    if (comparison.finalization) { const latest = comparison; applyView(latest, false); return; }
    view = comparison; comparison = null; conflicted = false; pendingOperation = null; editing = true; dirty = true; q('conflict').hidden = true;
    renderAnswer(); status('เก็บตัวเลือกในหน้านี้ไว้แล้ว ตรวจแล้วกดส่งคำตอบอีกครั้ง');
  };
  addEventListener('pagehide', () => {
    suspended = true; clearTimeout(expiryTimer); releaseImages(); q('workspace').hidden = true; q('sticky').hidden = true; if (q('photos').open) q('photos').close(); if (q('final-confirm').open) q('final-confirm').close();
  });
  addEventListener('pageshow', event => {
    if (event.persisted && accessValid && !ended) { suspended = false; busy = false; loading = false; gate('กำลังเปิด Presentation', 'กำลังตรวจข้อมูลล่าสุด…', false); refresh(true); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && view && !suspended && !busy && !loading && current()) refresh(true); });
  if (!accessValid) { gate('กรุณาเปิดลิงก์สำหรับคุณ', 'เปิดลิงก์ฉบับเต็มที่ได้รับ เพื่อดูโปรไฟล์และส่งคำตอบของคุณ', false); return; }
  refresh(false);
}
