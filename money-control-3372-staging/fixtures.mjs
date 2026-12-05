export const FIXTURE_BASE = "money-control-3372-fixture";
export const FIXTURE_TABLES = {
  AIRTABLE_TABLE_PAYMENT_PROOFS_ID: "proofs",
  AIRTABLE_TABLE_PAYMENTS_ID: "payments",
  AIRTABLE_TABLE_SESSIONS_ID: "sessions",
  AIRTABLE_TABLE_MEMBERS_ID: "members",
  AIRTABLE_TABLE_CLIENTS_ID: "clients",
  AIRTABLE_TABLE_PRE_SESSION_CLIENT_INDEX_ID: "aliases",
};

const tables = Object.fromEntries(Object.values(FIXTURE_TABLES).map(table => [table, []]));
export const cases = [];
for (const [channel, digit] of [["line_ofc", "1"], ["web_pay", "2"]]) {
  const sender = "U" + digit.repeat(32);
  const client = "recFixtureClient" + digit;
  const member = "recFixtureMember" + digit;
  const name = "QA Per Rename " + channel;
  const status = digit === "1" ? "Active" : "Expired";
  tables.clients.push({id: client, fields: {line_user_id: sender, mmd_client_name: "QA Canonical " + channel}});
  tables.members.push({id: member, fields: {line_id: sender, "Membership Status": status}});
  tables.aliases.push({id: "recFixtureAlias" + digit, fields: {
    line_user_id: sender, linked_client: [client], preferred_name: name,
    identity_key: "line_ofc_per_rename:qa" + digit, source_type: "line_ofc_staging",
    resolution_status: "linked", session_lookup_status: "canonical_ready",
  }});
  for (const scenario of ["matched", "missing", "conflict"]) {
    const id = "qa_" + channel + "_" + scenario;
    const ref = "pay_" + id;
    const payment = { "Payment Reference": ref, amount_thb: 2999, payment_stage: "membership", "Payment Status": "pending" };
    const proof = { proof_id: id, channel, status: "pending", payment_ref: ref, amount_thb: 2999,
      payment_stage: "membership", created_at: "2026-12-05T00:00:00Z", payment: ["rec" + ref] };
    if (channel === "line_ofc" && scenario !== "missing") {
      proof.note = JSON.stringify({ schema: "line_ofc_payment_proof_v1", pending_identity: {line_user_id: sender} });
      if (scenario === "conflict") payment.Client = ["recFixtureClient2"];
    }
    if (channel === "web_pay" && scenario !== "missing") {
      payment.Client = [client];
      if (scenario === "conflict") proof.Client = ["recFixtureClient1"];
    }
    tables.payments.push({id: "rec" + ref, fields: payment});
    tables.proofs.push({id: "rec" + id, fields: proof});
    cases.push({ id, channel, state: scenario, name: scenario === "matched" ? name : null,
      status: scenario === "matched" ? status : null });
  }
}

const fieldName = "(RECORD_ID\\(\\)|\\{[A-Za-z_ ]+\\})";
const term = new RegExp(fieldName + "='([A-Za-z0-9_ -]*)'", "g");
function fixtureFilter(formula) {
  if (!formula) return () => true;
  const terms = [...formula.matchAll(term)];
  if (!terms.length) return null;
  // The pinned runtime uses equality lists, or the proof-status list AND one proof ID.
  const shape = formula.replace(term, "=");
  const and = /^AND\(OR\(=(?:,=)*\),=\)$/.test(shape);
  if (!and && !/^(?:=|OR\(=(?:,=)*\))$/.test(shape)) return null;
  const checks = terms.map(([,field,value]) =>
    row => String((field === "RECORD_ID()" ? row.id : row.fields[field.slice(1,-1)]) ?? "") === value);
  return and
    ? row => checks.at(-1)(row) && checks.slice(0, -1).some(check => check(row))
    : row => checks.some(check => check(row));
}

export default {
  fetch(request) {
    if (request.method !== "GET") return Response.json({error:"fixture_read_only"}, {status:405});
    const url = new URL(request.url);
    const [v0, base, table, ...tail] = url.pathname.slice(1).split("/");
    if (url.origin !== "https://api.airtable.com" || v0 !== "v0" || base !== FIXTURE_BASE
        || !Object.hasOwn(tables, table) || tail.length) return Response.json({error:"fixture_not_found"}, {status:404});
    const filter = fixtureFilter(url.searchParams.get("filterByFormula"));
    if (!filter) return Response.json({error:"fixture_formula_unsupported"}, {status:400});
    const limit = Number(url.searchParams.get("maxRecords")) || 100;
    return Response.json({records: tables[table].filter(filter).slice(0, limit)});
  },
};
