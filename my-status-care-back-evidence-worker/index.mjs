// Internal service binding only. Sources return account-scoped, normalized evidence.
function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function readSource(source, path, memberId) {
  try {
    const url = new URL(path, "https://member-evidence.internal");
    url.searchParams.set("memberId", memberId);
    const response = await source.fetch(new Request(url, { method: "GET", redirect: "manual", cache: "no-store" }));
    if (!response.ok) return null;
    const result = await response.json();
    return result?.memberId === memberId ? result : null;
  } catch {
    return null;
  }
}

function grantState(record) {
  if (record?.complete !== true) return "unknown";
  return ["applied", "absent"].includes(record.state) ? record.state : "unknown";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/v1/member/evidence") return json({}, 404);
    if (request.method !== "GET") return json({}, 405);
    const ids = url.searchParams.getAll("memberId");
    const [memberId] = ids;
    if (ids.length !== 1 || !/^[A-Za-z0-9_-]{1,128}$/.test(memberId)) return json({}, 400);

    const [history, grants, settlement] = await Promise.all([
      readSource(env.MEMBER_HISTORY, "/v1/member/history", memberId),
      readSource(env.CAMPAIGN_GRANTS, "/v1/member/care-back-grants", memberId),
      readSource(env.VERIFIED_PREMIUM_EVIDENCE, "/v1/member/verified-premium", memberId),
    ]);

    const premiumGrant = grantState(grants?.premium90);
    return json({
      memberId,
      onePlusOne: {
        signupDate: history?.complete === true ? history.signupDate : null,
        grantState: grantState(grants?.onePlusOne),
      },
      premium90: {
        memberId,
        memberState: history?.complete === true ? history.memberState : null,
        grantState: premiumGrant,
        ...(premiumGrant === "applied" && grants.premium90.receipt
          ? { receipt: grants.premium90.receipt } : {}),
        canonicalState: premiumGrant === "absent" ? settlement?.canonicalState : null,
        historyComplete: settlement?.complete === true,
        evidence: settlement?.complete === true ? settlement.evidence : null,
        entitlement: settlement?.complete === true ? settlement.entitlement : null,
      },
    });
  },
};
