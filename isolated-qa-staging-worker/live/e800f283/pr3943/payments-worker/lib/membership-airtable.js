// Airtable access shared by the two ways a membership approval may find or create a member.
import { httpError } from "./payment-primitives.js";

const AIRTABLE_API = "https://api.airtable.com/v0";

export function tables(env) {
  const pick = (name, fallback) => clean(env[`AIRTABLE_TABLE_${name}_ID`] || env[`AIRTABLE_TABLE_${name}`] || fallback);
  return {
    members: pick("MEMBERS", "tblgWc5VRon5o8Mhk"),
    clients: pick("CLIENTS", "tblVv58TCbwh5j1fS"),
    entitlements: pick("MEMBER_ENTITLEMENTS", "tblNImdF9PKAxhXGi"),
    sessions: pick("LIFF_RENEWAL_SESSIONS", "tblXjQFwo0A2cHseh"),
    payments: pick("PAYMENTS", "tblWGGJJOx5eBvBZJ"),
    renames: pick("PRIVATE_CUSTOMERS_STAGING", "tblOs8yyLK09SKrCt"),
    contacts: pick("LINE_OFC_IMPORT", "tbl1u0foFBvgFpT9G"),
    evidence: clean(env.AIRTABLE_MEMBERSHIP_EVIDENCE_REVIEW_TABLE) || "tblWoodj1nWEzazCi",
  };
}

export async function airtableRows(env, table, formula) {
  const data = await airtableRequest(env, table, { formula });
  if (!Array.isArray(data.records)) throw httpError(502, "airtable_malformed");
  return data.records;
}

export async function airtableRequest(env, table, { method = "GET", record = "", formula = "", body } = {}) {
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) throw httpError(503, "airtable_not_ready");
  const url = new URL([AIRTABLE_API, clean(env.AIRTABLE_BASE_ID), table, record].filter(Boolean).map((p, i) => i ? encodeURIComponent(p) : p).join("/"));
  if (formula) { url.searchParams.set("filterByFormula", formula); url.searchParams.set("maxRecords", "3"); }
  const req = new Request(url, {
    method,
    headers: { Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw httpError(response.status >= 400 ? response.status : 502, `airtable_${response.status}`);
  return data;
}

export const clean = value => String(value ?? "").trim();
export const code = value => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
export const ids = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => clean(v?.id || v)).filter(Boolean);

// Upsert on one key, so a retry or a double click lands on the same row.
export async function airtableUpsert(env, table, key, fields) {
  const data = await airtableRequest(env, table, { method: "PATCH", body: { performUpsert: { fieldsToMergeOn: [key] }, typecast: false, records: [{ fields }] } });
  if (data.records?.length !== 1) throw httpError(502, "airtable_malformed");
  return data.records[0];
}
