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
export function withSpend(env = {}, overrides = {}) {
  const inner = env.LIFF_IDENTITY_KV;
  const cached = { available: true, clientId: "recSyntheticClient", projection: spendProjection(overrides) };
  env.AIRTABLE_API_KEY ||= "test-key";
  env.AIRTABLE_BASE_ID ||= "appTest";
  env.LIFF_IDENTITY_KV = new Proxy(inner || {}, {
    get(target, name) {
      if (name === "get") return async (key, ...rest) => String(key).startsWith("my-mmd-preload:")
        ? (String(key).endsWith(":invalidated") ? null : cached)
        : (target.get ? target.get(key, ...rest) : null);
      const value = target[name];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return env;
}
