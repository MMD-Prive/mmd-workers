// The renewal quote shows Premium 1+1 only to members who may still have it, by the same rule
// payments-worker applies at approval. Read only. If the records cannot be read, no bonus is
// shown; approval checks again.
import { isBuiltInOnePlusOne, onePlusOneBlock } from "../../shared/care-back-one-plus-one.mjs";

const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi";

export async function offeredPromotion(env, session, promotion, now = new Date()) {
  if (!isBuiltInOnePlusOne(promotion, now.toISOString())) return promotion;
  try {
    const { rows, date_joined } = await memberRecords(env, session);
    return onePlusOneBlock(rows, date_joined) ? null : promotion;
  } catch { return null; }
}

async function memberRecords(env, session) {
  const lineUserId = String(session?.line_user_id || "").trim(), memberId = String(session?.member_id || "").trim();
  if (!/^U[0-9a-f]{32}$/i.test(lineUserId) || memberId && !/^[A-Za-z0-9_-]{1,128}$/.test(memberId)) throw new Error("member_identity_required");
  const members = await read(env, env.AIRTABLE_TABLE_MEMBERS_ID || MEMBERS, `{line_id}="${lineUserId}"`);
  const member = members.find(row => !memberId || row.fields?.member_id === memberId);
  const id = memberId || String(member?.fields?.member_id || "").trim();
  const byMember = /^[A-Za-z0-9_-]{1,128}$/.test(id) ? `{member_id}="${id}"` : "";
  const rows = await read(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENTS,
    byMember ? `OR(${byMember},{line_user_id}="${lineUserId}")` : `{line_user_id}="${lineUserId}"`);
  return { rows, date_joined: member?.fields?.["Date Joined"] };
}

async function read(env, table, formula) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("airtable_unavailable");
  const params = new URLSearchParams({ filterByFormula: formula, pageSize: "100" });
  const response = await (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(new Request(
    `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}?${params}`,
    { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` }, signal: AbortSignal.timeout(5000) }));
  if (!response.ok) throw new Error("airtable_unavailable");
  const body = await response.json();
  if (!Array.isArray(body?.records) || body.offset) throw new Error("airtable_unavailable");
  return body.records;
}
