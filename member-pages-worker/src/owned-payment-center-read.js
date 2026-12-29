import { readMemberAppSession } from './member-app-api-runtime.js';
import { serializeCustomer360Profile } from './customer-360-serializer.js';
import { MEMBER_PAYMENTS_BFF_INTERNALS as payments } from './member-payments-bff.js';

// Read the already authenticated session snapshot without rotating the cookie.
// Keep the existing BFF's presentation and payment rules; never create or update an entitlement.
export async function readOwnedPaymentCenter(request, env, expectedOwner, readSession=readMemberAppSession) {
  const session=await readSession(request,env);
  if(!session || session.readGraceOnly || session.memberExists!==true ||
     session.memberId!==expectedOwner?.memberId || session.lineUserId!==expectedOwner?.lineUserId)
    return Response.json({ok:false},{status:401,headers:{'cache-control':'private, no-store'}});
  const raw=session.memberProfile;
  if(!raw || typeof raw!=='object' || Array.isArray(raw) ||
     !(raw.membership_worlds || raw.customer_360?.membership_worlds))
    return Response.json({ok:false},{status:503,headers:{'cache-control':'private, no-store'}});
  const profile=serializeCustomer360Profile(raw);
  const history=Array.isArray(profile.payment_history)?profile.payment_history.map(payments.historicalRecord).filter(Boolean):[];
  const current=payments.currentRecord(session.paymentSnapshot,profile.payment_status);
  return Response.json({ok:true,schema:'mmd_member_payments_v1',authority:'member-pages-worker',
    money_authority:'payments-worker',surface_role:'status_history_navigation',
    member:payments.safeMember(profile,session.memberProfile),records:current?[current,...history]:history,
    official_verification_required:true,proof_is_evidence_only:true},
    {headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}
