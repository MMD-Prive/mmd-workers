/* MMD Model Confirm Flow — website-only V3.
 * Replaces the existing Webflow MMDModelConfirmFlowV2 binding, never alongside it.
 * Keeps the V2 payout guard. Only navigation/re-entry and observer idempotence change.
 * Stay on the receipt until the model chooses My Console.
 * No API calls, tokens in storage, payment verification or session writes.
 */
(() => {
  'use strict';
  const PATH = '/sigil/confirm/job-model';
  if (location.pathname.replace(/\/+$/, '') !== PATH) return;
  const R = document.getElementById('mmd-model-confirm-v15');
  if (!R || window.__mmdModelConfirmFlowWebV3) return;
  window.__mmdModelConfirmFlowWebV3 = true;
  let busy = false, ready = false;

  function sync() {
    if (busy) return;
    busy = true;
    try {
      const lang = (document.documentElement.lang || 'th').toLowerCase();
      const card = R.querySelector('[data-m-payout-card]');
      const label = R.querySelector('.mm15__payout>span');
      const value = R.querySelector('[data-m-payout]');
      const check = R.querySelector('[data-m-check]');
      const confirm = R.querySelector('[data-m-confirm]');
      const title = lang.startsWith('zh') ? '到手报酬' : lang.startsWith('en') ? 'Rate to you' : 'เรทถึงตัว';
      if (label && label.textContent !== title) label.textContent = title;
      if (check && !check.disabled) ready = true;
      const amount = Number(String(value?.textContent || '').replace(/[^0-9.]/g, ''));
      if (card && card.hidden) card.hidden = false;
      if (value && !String(value.textContent || '').trim()) value.textContent = '—';
      let warning = R.querySelector('[data-m-payout-warning]');
      if (ready && !(amount > 0)) {
        if (check && !check.disabled) check.disabled = true;
        if (confirm && !confirm.disabled) confirm.disabled = true;
        if (!warning && card) {
          warning = document.createElement('p');
          warning.dataset.mPayoutWarning = '1';
          warning.setAttribute('data-m-payout-warning', '1');
          warning.style.cssText = 'margin:10px 0 0;color:#ffcf8a;font-size:12px;line-height:1.5';
          card.append(warning);
        }
        const message = lang.startsWith('zh')
          ? '尚未确认到手报酬，请向 MMD 索取更正后的链接。'
          : lang.startsWith('en')
            ? 'Your payout is missing. Please request a corrected link from MMD.'
            : 'ยังไม่มียอดเงินถึงตัว กรุณาขอลิงก์ที่แก้ไขแล้วจาก MMD';
        if (warning && warning.textContent !== message) warning.textContent = message;
      } else if (amount > 0 && warning) warning.remove();
    } finally { busy = false; }
  }

  const observer = new MutationObserver(sync);
  const observe = () => observer.observe(R, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['hidden', 'disabled']
  });
  sync();
  observe();
  window.addEventListener('pagehide', () => {
    observer.disconnect();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { sync(); observe(); }
  });
})();
