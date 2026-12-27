import { handleQaMemberMatch } from "./index.js";

export default {
  async fetch(request, env) {
    if (!["https://auth.internal/__internal/qa-member-match", "https://auth.internal/__internal/qa-sigil-profile"].includes(request.url) || request.method !== "POST") {
      return new Response(null, { status: 404 });
    }
    const response = await handleQaMemberMatch(request, env);
    const expiresAt = env.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON;
    if (!response.ok || new URL(request.url).pathname !== "/__internal/qa-sigil-profile" ||
        typeof expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) return response;
    const timestamp = Date.parse(expiresAt + "T00:00:00Z");
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== expiresAt ||
        timestamp <= Date.now() || timestamp - Date.now() > 30 * 86_400_000) return response;

    // Only the uniquely linked QA account can reach a successful profile read.
    // Keep genuine packages authoritative and leave Airtable read-only.
    const profile = await response.clone().json();
    if (profile.world?.state !== "none") return response;
    return Response.json({ ...profile, world: { state: "active", tier: "Premium", expiresAt }, simulated: true }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  },
};
