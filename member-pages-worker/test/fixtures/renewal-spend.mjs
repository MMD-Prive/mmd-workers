// Synthetic batch-preload projection for renewal spend tests. No real member data.
export function spendProjection(overrides = {}) {
  return {
    schema: "my_mmd_batch_preload_v1", client_id: "recSyntheticClient", member_id: "",
    identity: { state: "ready", member_linked: true, member_match_count: 1 },
    points_policy: { mode: "expiring_lots", expires: true },
    // Never stale for tests that pin their own clock.
    computed_at: "2100-01-01T00:00:00.000Z",
    history_backfill_status: "reconciled", completed_service_count: 3,
    unresolved_history_reviews: 0, unqueued_legacy_history_count: 0, private_history_candidate_count: 0,
    amount_anomaly_count: 0, missing_or_unverified_amount_count: 0,
    eligible_service_spend_365d_thb: 50000,
    ...overrides,
  };
}

// Serves the projection through the reader's own KV cache; other keys pass through.
// memberByLine maps a LINE user id to the member id its projection belongs to.
export function withSpend(env = {}, overrides = {}, memberByLine = {}) {
  const inner = env.LIFF_IDENTITY_KV;
  const cached = { available: true, clientId: "recSyntheticClient", projection: spendProjection(overrides) };
  const keyed = new Map();
  const ready = Promise.all(Object.entries(memberByLine).map(async ([line, memberId]) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(line));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
    keyed.set(`my-mmd-preload:v1:${hash}`, { ...cached, projection: spendProjection({ ...overrides, member_id: memberId }) });
  }));
  env.AIRTABLE_API_KEY ||= "test-key";
  env.AIRTABLE_BASE_ID ||= "appTest";
  env.LIFF_IDENTITY_KV = new Proxy(inner || {}, {
    get(target, name) {
      if (name === "get") return async (key, ...rest) => {
        await ready;
        return String(key).startsWith("my-mmd-preload:")
          ? (String(key).endsWith(":invalidated") ? null : keyed.get(String(key)) || cached)
          : (target.get ? target.get(key, ...rest) : null);
      };
      const value = target[name];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return env;
}
