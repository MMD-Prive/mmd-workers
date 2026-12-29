// The existing V Final menu keeps its payment entry and goes to the canonical center.
export function linkVFinalPaymentCenter() {
  document.addEventListener('click', event=>{
    const target=event.target;
    if(!target || typeof target.closest!=='function')return;
    const link=target.closest('a[href="/member/payments"]');
    if(!link || !link.closest('[data-fold="work"]'))return;
    event.preventDefault();location.assign('/my-mmd/payments');
  },true);
}
export const ownedJobLinkScript = `(${linkVFinalPaymentCenter.toString()})();`;
