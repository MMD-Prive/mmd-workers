// Keep the existing menu entry, and open the session-checked V Final center.
export function linkVFinalPaymentCenter() {
  document.addEventListener('click', event=>{
    const target=event.target;
    if(!target || typeof target.closest!=='function')return;
    const link=target.closest('a[href="/member/payments"],a[href$="/qa/kenji-cta/resume/member/payments"], [data-go="qa-payments"]');
    if(!link || (current!=='menu'&&!link.closest('[data-fold="work"]')))return;
    if(typeof RT==='undefined'||RT.rt.session!=='ok'||!RT.PAGES['owned-job-receipts']||typeof go!=='function')return;
    event.preventDefault();event.stopImmediatePropagation();go('owned-job-receipts',world);
  },true);
}
export const ownedJobLinkScript = `(${linkVFinalPaymentCenter.toString()})();`;
