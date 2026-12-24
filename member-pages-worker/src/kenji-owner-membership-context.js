// Read-only owner evidence. Never creates identity, entitlement, payment or points.
export const OWNER_MEMBERSHIP_AUTHORITY = "owner_per_rename_membership_context_v1";
// Specific owner-confirmed display facts; no universal x2/tier-duration inference.
const ACCOUNT_FACTS = Object.freeze({
  // OA conversation identifiers are not verified webhook subject identities.
  // The erroneous account-specific history/offer mapping is intentionally removed.
  U96f8216d8644acc6a7ae566cd5609842: { start_date: "2025-08-25", years: 1, source: "owner_confirmed_20261004_090613" },
  Ua379e5257fed424d57ecde5add22c0fb: { expiry_date: "2028-10-03", source: "owner_confirmed_eak94_expiry" },
});
export function membershipExpiryFromStart(startDate, years) {
  if (![1,2,3].includes(years) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return null;
  const date = new Date(`${startDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== startDate) return null;
  const targetYear = date.getUTCFullYear() + years;
  const month = date.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
  // Calendar anniversary, clamped for Feb 29; entitlement ends the prior day.
  const anniversary = Date.UTC(targetYear, month, Math.min(date.getUTCDate(), lastDay));
  return new Date(anniversary - 86400000).toISOString().slice(0,10);
}
export function projectOwnerMembershipContext({ lineUserId, clients = [], staging = [], now = Date.now() } = {}) {
  const matches = clients.filter(row => row.fields?.line_user_id === lineUserId);
  if (matches.length !== 1 || !/^U[a-f0-9]{32}$/i.test(lineUserId || "")) return null;
  const rows = staging.filter(row => {
    const f = row.fields || {};
    return f["LINE User ID"] === lineUserId && f["Import ID"] === `line_ofc_per_rename_v1_${lineUserId.toLowerCase()}`
      && /^[a-f0-9]{64}$/i.test(f["Source Hash"] || "")
      && Array.isArray(f["Canonical Client"]) && f["Canonical Client"].length === 1 && f["Canonical Client"][0] === matches[0].id
      && Number.isFinite(Date.parse(f["Imported At"])) && Date.parse(f["Imported At"]) <= now;
  });
  // Import timestamps are import freshness, not proof of the latest evidence.
  // Multiple evidence rows fail closed rather than selecting a later import.
  if (rows.length !== 1) return null;
  // Known customer, not a level: what the owner writes in the LINE name is never read here. Levels and
  // dates come from the member's own rights row, which answers before this context is asked for.
  const f = rows[0].fields, fact = ACCOUNT_FACTS[lineUserId], start = fact?.start_date || null;
  const expiry = fact?.expiry_date || (fact?.years ? membershipExpiryFromStart(start, fact.years) : "");
  const expireAt = expiry ? `${expiry}T16:59:59.999Z` : "";
  return { authority: OWNER_MEMBERSHIP_AUTHORITY, membership_known: true, canonical_sync: "pending",
    status: expireAt ? "owner_confirmed_expiry" : "known_member_pending_sync",
    non_expiring: false,
    start_date: start, expire_at: expireAt, level: "unknown", lifecycle: expireAt ? (Date.parse(expireAt) < now ? "expired" : "active") : "unknown",
    source_record_id: rows[0].id, source_imported_at: f["Imported At"], expiry_source: expiry ? fact.source : "",
    source_freshness: "import_timestamp_only", conflict: "", access_verified: false };
}
export async function readKenjiOwnerMembershipContext(env, lineUserId) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID || !/^U[a-f0-9]{32}$/i.test(lineUserId || "")) return null;
  const read = async (table, field, fields) => {
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    url.searchParams.set("filterByFormula", `{${field}}="${lineUserId}"`);
    url.searchParams.set("maxRecords", "4");
    for (const name of fields) url.searchParams.append("fields[]", name);
    const request = new Request(url, { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(900) });
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
    if (!response.ok) throw new Error("owner_context_unavailable");
    const body = await response.json();
    if (!Array.isArray(body.records) || body.offset || body.records.length >= 4) throw new Error("owner_context_ambiguous");
    return body.records;
  };
  try {
    const [clients, staging] = await Promise.all([
      read("tblVv58TCbwh5j1fS", "line_user_id", ["line_user_id"]),
      read("tblOs8yyLK09SKrCt", "LINE User ID", ["Import ID", "LINE User ID", "Source Hash", "Imported At", "Canonical Client"]),
    ]);
    return projectOwnerMembershipContext({ lineUserId, clients, staging });
  } catch { return null; }
}
