// Isolated QA gateway only. Both authentication checks run again on every read.
import {ownerQaPanel, PANEL} from "./owner-qa-3532.mjs";
import {reviewPerQa} from "./qa-reader-3532.mjs";
import {authorizeEnrollmentOwner} from "./enrollment-access.mjs";
import {verifiedHomeAccount} from "./kenji-cta-qa.mjs";
import {subjectDigest} from "./private-handoff/customer-identity.mjs";

const origin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const review = "/v1/admin/kenji/control/messages/membership/review";
const fixture = "qa-private-line-second-fixture";
const deny = () => Response.json({error:"qa_unavailable",lock:"SEND_LOCKED",send_enabled:false},
  {status:403,headers:{"cache-control":"private, no-store"}});
const off = v => v === undefined || v === "false";

export async function handleOwnerEvidence(request, env) {
  const u = new URL(request.url);
  if (u.origin !== origin || u.search || env.QA_ENABLED !== "true" || env.PRIVATE_HANDOFF_QA !== "true" ||
      !off(env.LINE_KENJI_MODEL_ENABLED) || !off(env.KENJI_QA_LINE_ENABLED) ||
      !env.QA_STORAGE?.get || env.LINE_SLIP_EVIDENCE || env.MEMBERSHIP_OA_EVIDENCE ||
      (u.pathname === PANEL ? request.method !== "GET" :
        u.pathname !== review || request.method !== "POST" || request.headers.get("origin") !== origin)) return deny();
  try {
    const assertion = request.headers.get("cf-access-jwt-assertion");
    if (!assertion || assertion.length > 16384 || !await authorizeEnrollmentOwner(request,env)) return deny();
    const map = env.PRIVATE_QA_CLIENT_BY_SUBJECT;
    if (!map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length !== 1) return deny();
    const [[uid, client]] = Object.entries(map);
    if (!/^U[a-f0-9]{32}$/.test(uid) || client !== fixture || uid === env.QA_LINE_SUBJECT) return deny();
    const cookies=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("__Host-mmd-qa="));
    if (cookies.length !== 1 || !/^__Host-mmd-qa=[a-f0-9-]{36}$/.test(cookies[0])) return deny();
    const account = await verifiedHomeAccount(request,env);
    if (account?.fixtureId !== fixture || account.subject !== uid ||
        account.accountKey !== await subjectDigest("kenji-cta/checkout/v2:"+await subjectDigest(uid))) return deny();

    // Give the reader one object, never the bucket or a browser-specified identity.
    const prefix = "qa/membership-oa-review/v1/"+account.accountKey+"/";
    const inspectQa = query => reviewPerQa({
      QA_ENABLED:"true",PRIVATE_HANDOFF_QA:"true",LINE_KENJI_MODEL_ENABLED:"false",
      PRIVATE_QA_CLIENT_BY_SUBJECT:{[uid]:fixture},
      QA_STORAGE:{get:key=>key===prefix+query.payment_ref+".json" ? env.QA_STORAGE.get(key) : null},
      QA_MEMBERSHIP_OA_EVIDENCE:env.QA_MEMBERSHIP_OA_EVIDENCE,
    },query);
    // Per is the sole configured Access principal. This role is local to this
    // request and cannot be passed to the Admin Worker or used to deliver.
    return await ownerQaPanel(request,{
      QA_ENABLED:"true",LINE_KENJI_MODEL_ENABLED:"false",KENJI_QA_LINE_ENABLED:"false",
      QA_OWNER_SESSION:{authenticate:async r=>r===request ?
        {id:"qa-access-owner",role:"owner",authenticated:true} : null},
      QA_MEMBERSHIP_REVIEW:{inspectQa},
    });
  } catch { return deny(); }
}
