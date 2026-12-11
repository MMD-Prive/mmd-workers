export default {
  fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const memberId = url.searchParams.get("memberId");
    if (memberId !== "fixture-member") return new Response(null, { status: 404 });

    switch (url.pathname) {
      case "/v1/member/history":
        return Response.json({ memberId, complete: true, memberState: "premium" });
      case "/v1/member/care-back-grants":
        return Response.json({ memberId, premium90: { complete: false } });
      case "/v1/member/verified-premium":
        return Response.json({ memberId, complete: true, evidence: [{
          memberId, paymentRef: "fixture-payment", action: "renewal", tier: "premium",
          authoritative: true, disposition: "confirmed",
          provenPaidLowerBoundAt: "2026-12-02T12:00:00+07:00",
          earliestProvenConfirmedAt: "2026-12-02T13:00:00+07:00",
        }] });
      default:
        return new Response(null, { status: 404 });
    }
  },
};
