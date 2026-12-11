import { WorkerEntrypoint } from "cloudflare:workers";
import { lookupApprovedQaMember } from "./index.js";
import { currentPrivateAccess } from "../../sigil-booking-worker/src/current-private-access.js";
export { default } from "./qa-real-member-reader.mjs";

// Only exposed through the named staging binding. No IDs or entitlement rows leave the Reader.
export class ApprovedQaProfile extends WorkerEntrypoint {
  async readPremiumGrace(subject) {
    if (typeof subject !== "string" || !/^U[0-9a-f]{32}$/i.test(subject)) return null;
    const request = new Request("https://auth.internal/");
    const match = await lookupApprovedQaMember(request, this.env, subject);
    if (match.outsideApprovedLink) return "outside-approved-link";
    if (match.status !== 200) return null;

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mmd-discovery-member-v1:" + match.memberId));
    const viewerRef = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const { snapshot, viewerRef: verifiedRef } = await currentPrivateAccess(request, this.env, match.member.id, viewerRef);
    if (verifiedRef !== viewerRef || snapshot.member_blocked !== false || snapshot.fail_closed !== true ||
        snapshot.schema_version !== "my_mmd_entitlement_resolver_v1" || snapshot.capability_state.active.length ||
        !snapshot.capability_state.grace.includes("private_premium")) return null;
    return "premium-grace";
  }
}
