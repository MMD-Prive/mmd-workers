import {ownedJobReceipts} from './my-mmd-owned-job-receipts.mjs';

const path = '/api/member/app/owned-job-receipts';
const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';

// Returns null for every unrelated route so existing payment, CARE BACK and
// authentication dispatch are untouched. The caller supplies its existing
// production V Final gate; the receipt reader still verifies the owner.
export function dispatchOwnedJobReceipts(request, env, vfinalEnabled) {
  if (![path,'/api/member/app/receipt-owner','/api/member/app/payment-center-read'].includes(new URL(request.url).pathname)) return null;
  if (vfinalEnabled !== true || env.MY_MMD_VFINAL_PREVIEW_RELEASE !== release) {
    return new Response(null, {status:404,headers:{'cache-control':'private, no-store'}});
  }
  return ownedJobReceipts(request, env);
}
