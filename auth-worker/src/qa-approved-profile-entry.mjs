import { WorkerEntrypoint } from "cloudflare:workers";
import { lookupApprovedQaMember } from "./index.js";
import { currentPrivateAccess } from "../../sigil-booking-worker/src/current-private-access.js";
export { default } from "./qa-real-member-reader.mjs";

const privateCapabilities = new Set(["private_standard", "private_premium", "vip", "svip", "black_card"]);

// Only exposed through the named staging binding. No IDs or entitlement rows leave the Reader.
export class ApprovedQaProfile extends WorkerEntrypoint {
  // Keep the deployed RPC name. This projects the QA Home state only.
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
        snapshot.schema_version !== "my_mmd_entitlement_resolver_v1") return null;
    const { active, grace } = snapshot.capability_state;
    if (!active.length) return grace.includes("private_premium") ? "premium-grace" : null;
    if (!active.includes("private_premium")) return null;

    const fields = match.member.fields;
    const lineField = (this.env.AIRTABLE_MEMBERS_LINE_USER_ID_FIELD || "line_user_id").trim();
    if (fields[lineField] !== JSON.parse(this.env.QA_REAL_MEMBER_LINK).recordSubject ||
        String(fields["Verification Status"]).trim().toLowerCase() !== "verified") return null;

    // Capability lists are deduplicated. Require one current Private term, as in readQaStatus.
    const current = snapshot.entitlements.filter(term => privateCapabilities.has(term.capability) &&
      (term.lifecycle === "active" || term.lifecycle === "expiring_soon"));
    const [term] = current;
    if (current.length !== 1 || term.capability !== "private_premium" || !term.expire_at ||
        (term.grace_until && term.grace_until < term.expire_at)) return null;
    return "premium-active";
  }
}
