import { premium90Window, previewPremium90 } from "../../scripts/care-back-phase2-premium-preview.mjs";

const unavailable = { paymentStatus: "unavailable", premium90: "review" };

export async function readCareBackRenewalStatus(service, session) {
  const payment = session.paymentSnapshot;
  if (!payment?.paymentRef || payment.paymentStage !== "renewal" || payment.packageCode !== "premium") {
    return { ...unavailable, paymentStatus: "no_session_renewal" };
  }
  if (!service) return unavailable;

  let snapshot;
  try {
    const url = new URL("https://care-back-evidence.internal/v1/member/evidence");
    url.searchParams.set("memberId", session.memberId);
    const response = await service.fetch(new Request(url, { method: "GET", redirect: "manual", cache: "no-store" }));
    if (!response.ok) return unavailable;
    const evidence = await response.json();
    if (evidence.memberId !== session.memberId) return unavailable;
    snapshot = evidence.premium90;
  } catch {
    return unavailable;
  }

  if (snapshot?.memberId !== session.memberId || snapshot.historyComplete !== true || !Array.isArray(snapshot.evidence)) {
    return unavailable;
  }
  const matches = snapshot.evidence.filter(item => item?.paymentRef === payment.paymentRef);
  if (matches.length !== 1) return unavailable;
  const [item] = matches;
  if (item.memberId !== session.memberId || item.action !== "renewal" || item.tier !== "premium" ||
      item.authoritative !== true || item.disposition !== "confirmed") return unavailable;

  const window = premium90Window({
    action: item.action,
    paidLowerBoundMs: Date.parse(item.provenPaidLowerBoundAt),
    confirmedUpperBoundMs: Date.parse(item.earliestProvenConfirmedAt),
  });
  const result = previewPremium90({ ...snapshot, evidence: [item] });
  return {
    paymentStatus: "confirmed",
    premium90: window === "qualified" && result.status === "preview" ? "eligible" : "review",
  };
}
