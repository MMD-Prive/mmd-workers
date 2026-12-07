import { handleQaMemberMatch } from "./index.js";

export default {
  async fetch(request, env) {
    if (!["https://auth.internal/__internal/qa-member-match", "https://auth.internal/__internal/qa-sigil-profile"].includes(request.url) || request.method !== "POST") {
      return new Response(null, { status: 404 });
    }
    return handleQaMemberMatch(request, env);
  },
};
