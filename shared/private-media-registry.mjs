export function mediaError(code, status = 409) { return Object.assign(new Error(code), { code, status }); }

export async function mediaRequest(env, table, suffix = "", init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw mediaError("media_registry_unavailable", 503);
  const response = await (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(new Request(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}${suffix}`, {
    ...init, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" },
  }));
  if (!response.ok) throw mediaError("media_registry_unavailable", 503);
  return response.json();
}
