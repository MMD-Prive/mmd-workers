const SESSION_TTL_SECONDS = 86_400;
const SESSION_ID = /^[A-Za-z0-9_-]{16,160}$/;
const PREFIX = 'vfinal:gateway-session:';

// Supply this store through LIFF_GATEWAY_STORE for the staging-only LINE QA entry.
export function createQaSessionStore(namespace) {
  if (typeof namespace?.get !== 'function' || typeof namespace?.put !== 'function') {
    throw new Error('VFINAL_QA_SESSION_STORAGE_REQUIRED');
  }

  return {
    async upsertSession(session, existingRecordId = '') {
      const recordId = String(session?.session_id || '');
      if (!SESSION_ID.test(recordId) || (existingRecordId && existingRecordId !== recordId)) {
        throw new Error('VFINAL_QA_SESSION_ID_INVALID');
      }
      const key = PREFIX + recordId;
      const existing = existingRecordId ? await namespace.get(key, 'json') : null;
      if (existingRecordId && !existing) throw new Error('VFINAL_QA_SESSION_NOT_FOUND');
      await namespace.put(key, JSON.stringify({
        ...existing,
        session_id: recordId,
        renewal_flow_status: session.renewal_flow_status,
        liff_intent: session.liff_intent,
      }), { expirationTtl: SESSION_TTL_SECONDS });
      return { record_id: recordId };
    },
    async recordDecision() { throw new Error('VFINAL_QA_READ_ONLY'); },
    async loadScreen() { return null; },
    async resolvePackage() { throw new Error('VFINAL_QA_READ_ONLY'); },
    async hasHallAudienceInventory() { return false; },
  };
}

// Apply only inside the staging QA entry point, after verifying the caller.
export function isolateQaMemberEnvironment(env) {
  const namespace = env?.VFINAL_QA_SESSIONS;
  const gatewayStore = createQaSessionStore(namespace);
  // Both the native LIFF cookie and its gateway records use QA storage.
  // Removing the credentials also makes Airtable fallbacks fail closed.
  const {
    AIRTABLE_API_KEY,
    AIRTABLE_BASE_ID,
    AIRTABLE_HTTP,
    ...staging
  } = env;
  return { ...staging, LIFF_IDENTITY_KV: namespace, LIFF_GATEWAY_STORE: gatewayStore };
}
