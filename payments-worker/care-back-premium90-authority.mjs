// Internal authority core for an isolated SQLite boot/test. No HTTP handler,
// live binding, Airtable writer, or production activation is registered.
export const PREMIUM90_CAMPAIGN = "care_back_phase2_premium_90_2026";
const ADD_MS = 90 * 86_400_000;
const KEY = /^[A-Za-z0-9_-]{1,128}$/;
const validKey = value => typeof value === "string" && KEY.test(value);
const validHash = value => typeof value === "string" && HASH.test(value);
const HASH = /^[a-f0-9]{64}$/;
const REVIEW = reason => ({ status: "review", reason });
const iso = value => {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
};
const validRevision = n => Number.isSafeInteger(n) && n >= 1 && n < Number.MAX_SAFE_INTEGER;

export function createPremium90Authority(storage) {
  if (typeof storage?.transactionSync !== "function" || typeof storage?.sql?.exec !== "function") {
    throw new TypeError("SQLite transactional storage required");
  }
  const sql = (query, ...v) => storage.sql.exec(query, ...v).toArray();
  const one = (query, ...v) => sql(query, ...v)[0] ?? null;

  storage.transactionSync(() => {
    sql(`CREATE TABLE IF NOT EXISTS premium90_terms (
      member TEXT PRIMARY KEY, entitlement TEXT NOT NULL, source_fingerprint TEXT NOT NULL,
      expiry TEXT NOT NULL, revision INTEGER NOT NULL, eligibility TEXT NOT NULL,
      grant_history_complete INTEGER NOT NULL CHECK (grant_history_complete IN (0, 1))
    )`);
    sql(`CREATE TABLE IF NOT EXISTS premium90_grants (
      member TEXT NOT NULL, campaign TEXT NOT NULL, entitlement TEXT NOT NULL,
      before_expiry TEXT NOT NULL, after_expiry TEXT NOT NULL, term_revision INTEGER NOT NULL,
      PRIMARY KEY (member, campaign)
    )`);
  });

  const term = member => one("SELECT * FROM premium90_terms WHERE member = ?", member);
  const grant = member => one(
    "SELECT * FROM premium90_grants WHERE member = ? AND campaign = ?", member, PREMIUM90_CAMPAIGN);
  const result = (status, row, effective) => ({
    status, entitlementId: row.entitlement, before: row.before_expiry,
    after: row.after_expiry, bonusDays: 90, grantRevision: row.term_revision,
    effectiveEntitlementId: effective.entitlement, effectiveExpiry: effective.expiry,
    effectiveRevision: effective.revision,
  });

  // One-time import of an already reconciled baseline. It is not a discovery
  // API: a trusted operator must establish prior grant history outside this
  // store. Existing accounts are never reset by a retry or stale export.
  function initializeReconciledPremium({ member, entitlementId, sourceFingerprint, expiry, grantHistory } = {}) {
    const when = iso(expiry);
    if (!validKey(member) || !validKey(entitlementId) || !validHash(sourceFingerprint) || when === null ||
        !["absent", "applied"].includes(grantHistory?.state)) return REVIEW("reconciled_baseline_required");
    const prior = grantHistory.state === "applied" ? grantHistory : null;
    if (prior && (prior.grantKey !== PREMIUM90_CAMPAIGN + ":" + member || !validKey(prior.entitlementId) ||
        iso(prior.before) === null || iso(prior.after) === null || iso(prior.after) - iso(prior.before) !== ADD_MS ||
        when < iso(prior.after))) return REVIEW("prior_bonus_receipt_not_proven");
    return storage.transactionSync(() => {
      if (term(member) || grant(member)) return REVIEW("authority_already_initialized");
      sql(`INSERT INTO premium90_terms
        (member,entitlement,source_fingerprint,expiry,revision,eligibility,grant_history_complete)
        VALUES (?,?,?,?,1,'premium',1)`, member, entitlementId, sourceFingerprint, expiry);
      if (prior) sql(`INSERT INTO premium90_grants
        (member,campaign,entitlement,before_expiry,after_expiry,term_revision) VALUES (?,?,?,?,?,1)`,
        member, PREMIUM90_CAMPAIGN, prior.entitlementId, prior.before, prior.after);
      return { status: "initialized", effectiveRevision: 1 };
    });
  }

  // Inputs must come from the verified, server-owned evidence planner. The
  // durable revision below is a separate authority from its snapshot hash.
  function apply({ member, expectedRevision, plan } = {}) {
    if (!validKey(member) || !validRevision(expectedRevision) || plan?.status !== "preview" ||
        plan.action !== "renewal" || plan.tier !== "premium" ||
        plan.grantKey !== PREMIUM90_CAMPAIGN + ":" + member || plan.days !== 90 ||
        !validKey(plan.entitlementId) || !validHash(plan.expectedRevision)) {
      return REVIEW("verified_plan_required");
    }
    const before = iso(plan.before), after = iso(plan.after);
    if (before === null || after === null || after - before !== ADD_MS) return REVIEW("invalid_exact_expiry_delta");

    return storage.transactionSync(() => {
      const current = term(member);
      if (!current || current.eligibility !== "premium") return REVIEW("premium_term_not_adjustable");
      const existing = grant(member);
      if (existing) return result("already_applied", existing, current);
      if (current.grant_history_complete !== 1) return REVIEW("grant_history_not_reconciled");
      if (current.revision !== expectedRevision || current.entitlement !== plan.entitlementId ||
          current.source_fingerprint !== plan.expectedRevision || current.expiry !== plan.before) {
        return REVIEW("stale_premium_term");
      }
      const r = current.revision + 1;
      // Both changes roll back together if even the second mutation throws.
      sql(`INSERT INTO premium90_grants
        (member,campaign,entitlement,before_expiry,after_expiry,term_revision) VALUES (?,?,?,?,?,?)`,
        member, PREMIUM90_CAMPAIGN, current.entitlement, current.expiry, plan.after, r);
      const changed = sql(`UPDATE premium90_terms SET expiry=?, revision=?
        WHERE member=? AND revision=? AND entitlement=? RETURNING *`,
        plan.after, r, member, expectedRevision, current.entitlement);
      if (changed.length !== 1) throw new Error("premium90_term_update_lost");
      return result("applied", grant(member), changed[0]);
    });
  }

  // Internal contract for an ordinary, already-verified successor. Never uses
  // a quote from before the bonus or rewrites the immutable bonus receipt.
  function advancePaidTerm({ member, expectedRevision, entitlementId, sourceFingerprint, start, expiry } = {}) {
    if (!validKey(member) || !validRevision(expectedRevision) || !validKey(entitlementId) ||
        !validHash(sourceFingerprint) || iso(start) === null ||
        iso(expiry) === null || iso(expiry) <= iso(start)) return REVIEW("verified_successor_required");
    return storage.transactionSync(() => {
      const current = term(member);
      if (!current || current.eligibility !== "premium" || current.revision !== expectedRevision ||
          current.expiry !== start || current.entitlement === entitlementId) return REVIEW("stale_premium_term");
      const next = sql(`UPDATE premium90_terms SET entitlement=?, source_fingerprint=?, expiry=?, revision=?
        WHERE member=? AND revision=? RETURNING *`,
        entitlementId, sourceFingerprint, expiry, expectedRevision + 1, member, expectedRevision);
      if (next.length !== 1) throw new Error("premium90_successor_update_lost");
      return { status: "advanced", effectiveExpiry: next[0].expiry, effectiveRevision: next[0].revision };
    });
  }

  // Never create a baseline on read. Read the term and its receipt together
  // so no successor can be confused with the term that earned the bonus.
  function read(member) {
    if (!validKey(member)) return REVIEW("canonical_member_missing");
    return storage.transactionSync(() => {
      const current = term(member);
      if (!current || current.eligibility !== "premium" || current.grant_history_complete !== 1)
        return REVIEW("grant_history_not_reconciled");
      const prior = grant(member);
      return {
        status: prior ? "applied" : "absent",
        revision: current.revision, fingerprint: current.source_fingerprint,
        entitlementId: current.entitlement, expiry: current.expiry,
        receipt: prior ? result("applied", prior, current) : null,
      };
    });
  }

  return Object.freeze({ initializeReconciledPremium, apply, advancePaidTerm, read });
}
