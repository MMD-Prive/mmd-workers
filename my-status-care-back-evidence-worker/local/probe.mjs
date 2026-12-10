import { readCareBackRenewalStatus } from "../../member-pages-worker/src/care-back-renewal-status.js";

const session = {
  memberId: "fixture-member",
  paymentSnapshot: { paymentRef: "fixture-payment", paymentStage: "renewal", packageCode: "premium" },
};

export default {
  async fetch(request, env) {
    if (request.method !== "GET") return new Response(null, { status: 405 });
    if (new URL(request.url).pathname !== "/v1/member/payments/care-back-renewal") {
      return new Response(null, { status: 404 });
    }
    const status = await readCareBackRenewalStatus(env.MY_STATUS_CARE_BACK_EVIDENCE, session);
    return Response.json({ ok: true, ...status }, { headers: { "Cache-Control": "no-store" } });
  },
};
