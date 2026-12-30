// In-memory Airtable, KV, R2 and Telegram for the web membership flow. No network.
export function fixture({ prices = [] } = {}) {
  const tables = new Map(), sent = [], kv = new Map(), r2 = new Map();
  const ids = { fldOO6SY49iDw8VBZ: "Payment Reference", fldvCSwrUW8OMAooS: "Amount", fldEJ1hmm7KwWuI6q: "Payment Status", fld04fr3bRJTohO6y: "Payment Intent Status",
    fldJ7a0Ube9F0bmRy: "Verification Status", fld2wdhBvc8xrV6y5: "session_id", fldrr9g8ZZjqAbdKQ: "payment_stage", fldfyHYVrzbGPvMJR: "Package Code", fldjsZIKoJPawlb2u: "Notes" };
  const table = name => { if (!tables.has(name)) tables.set(name, []); return tables.get(name); };
  table("instructions").push({ id: "recBank", fields: { Status: "active", "Instruction ID": "mmd_membership_v1", Methods: ["promptpay", "bank_transfer", "paypal_card"],
    "PromptPay Ref": "0000000000", "QR Strategy": "dynamic_amount", "Bank Name TH": "ธนาคารทดสอบ", "Bank Name EN": "Test Bank", "Account Name TH": "บัญชีทดสอบ", "Account Name EN": "Test Account",
    "Account Number": "000-0-00000-0", "PayPal URL": "https://paypal.example/test" } });
  if (prices.length) r2.set("prices", prices);
  let n = 0;
  const env = {
    AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture", AIRTABLE_TABLE_PAYMENTS: "payments", AIRTABLE_TABLE_PAYMENTS_ID: "payments",
    AIRTABLE_TABLE_PAYMENT_PROOFS: "proofs", AIRTABLE_TABLE_SESSIONS: "sessions", AIRTABLE_TABLE_SESSIONS_ID: "sessions", AIRTABLE_TABLE_PAYMENT_INSTRUCTIONS: "instructions",
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "fixture-secret-fixture-secret-0000", AUTH_SERVICE_PAYMENTS_TO_TELEGRAM: "fixture",
    ALLOWED_ORIGINS: "https://mmdbkk.com,https://www.mmdbkk.com", INTERNAL_TOKEN: "fixture",
    PAY_SESSIONS_KV: { put: async (k, v) => void kv.set(k, v), get: async k => kv.get(k) ?? null },
    TELEGRAM_WORKER: { fetch: async request => { const type = request.headers.get("content-type") || "";
      const body = type.includes("json") ? await request.json() : Object.fromEntries(await request.formData());
      sent.push(body.caption || body.text || ""); return Response.json({ ok: true, result: { message_id: sent.length } }); } },
    PAYMENT_SLIP_EVIDENCE: bucket(r2, prices),
    AIRTABLE_HTTP: { fetch: async (input, init) => airtable(input instanceof Request ? input : new Request(input, init)) },
  };
  async function airtable(request) {
    const url = new URL(request.url), [name, recordId] = url.pathname.split("/").slice(3).map(decodeURIComponent);
    const key = name === "tblWGGJJOx5eBvBZJ" ? "payments" : name, rows = table(key);
    const byId = url.searchParams.get("returnFieldsByFieldId") === "true";
    const view = row => ({ id: row.id, fields: { ...(byId ? {} : row.fields), ...(byId && key === "payments" ? Object.fromEntries(Object.entries(ids).filter(([, f]) => f in row.fields).map(([id, f]) => [id, row.fields[f]])) : byId ? row.fields : {}) } });
    if (request.method === "GET") {
      if (recordId) { const row = rows.find(r => r.id === recordId); return row ? Response.json(view(row)) : Response.json({}, { status: 404 }); }
      const formula = url.searchParams.get("filterByFormula") || "", values = [...formula.matchAll(/'([^']*)'/g)].map(m => m[1]).filter(v => v !== "active");
      return Response.json({ records: rows.filter(r => !formula || values.some(v => Object.values(r.fields).includes(v))).map(view) });
    }
    const body = await request.json(), records = body.records || [{ id: recordId, fields: body.fields }];
    const done = records.map(({ id, fields }) => { let row = rows.find(r => r.id === (id || recordId)); if (!row) rows.push(row = { id: `rec${String(++n).padStart(14, "0")}`, fields: {} }); Object.assign(row.fields, fields); return view(row); });
    return Response.json(recordId && !body.records ? done[0] : { records: done });
  }
  // Older handlers call fetch directly. Anything outside these two hosts is a mistake in the test.
  env.fixtureFetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init), host = new URL(request.url).host;
    if (host === "api.airtable.com") return airtable(request);
    if (host === "api.telegram.org") { const body = await request.json(); sent.push(body.text || ""); return Response.json({ ok: true, result: {} }); }
    throw new Error("unexpected network call: " + host);
  };
  const ctx = { waitUntil: p => void Promise.resolve(p).catch(() => {}), passThroughOnException() {} };
  return { env, ctx, tables, table, sent };
}
function bucket(store, prices) {
  let etag = 0;
  return {
    async get(key) {
      if (/promotions/.test(key)) return { etag: "1", text: async () => JSON.stringify({ schema: "mmd_membership_promotions_v1", revision: 1, items: [], prices, log: [] }) };
      const v = store.get(key); if (!v) return null; const blob = new Blob([v.body]);
      return { key, etag: v.etag, httpEtag: v.etag, size: blob.size, httpMetadata: v.meta?.httpMetadata, customMetadata: v.meta?.customMetadata, body: blob.stream(), text: () => blob.text(), json: async () => JSON.parse(await blob.text()), arrayBuffer: () => blob.arrayBuffer() };
    },
    async head(key) { return this.get(key); },
    async put(key, body, meta) {
      const old = store.get(key), only = meta?.onlyIf; const none = only instanceof Headers ? only.get("if-none-match") : only?.etagDoesNotMatch, match = only instanceof Headers ? only.get("if-match") : only?.etagMatches;
      if (none === "*" && old || match && old?.etag !== match) return null;
      store.set(key, { body: body instanceof ReadableStream ? await new Response(body).arrayBuffer() : body ?? "", meta, etag: `e${++etag}` }); return { key, etag: `e${etag}` };
    },
    async delete(key) { store.delete(key); },
    async list({ prefix = "" } = {}) { return { objects: [...store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; },
  };
}
export const API = "https://sigil.mmdbkk.com", ORIGIN = "https://www.mmdbkk.com";
export const post = (worker, f, path, body) => { globalThis.fetch = f.env.fixtureFetch; return worker.fetch(new Request(API + path, { method: "POST", headers: { origin: ORIGIN, ...(body instanceof FormData ? {} : { "content-type": "application/json" }) },
  body: body instanceof FormData ? body : JSON.stringify(body) }), f.env, f.ctx); };
