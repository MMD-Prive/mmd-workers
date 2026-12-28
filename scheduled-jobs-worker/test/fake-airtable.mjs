// In-memory Airtable with synthetic rows. Supports only the calls and formulas the three jobs use.
export const TOKEN = 'synthetic-airtable-token';
const T = {
  clients: 'tblVv58TCbwh5j1fS', members: 'tblgWc5VRon5o8Mhk', legacy: 'tbl1u0foFBvgFpT9G', current: 'tblOs8yyLK09SKrCt',
  sessions: 'tblC98mKWbzmPuNzX', payments: 'tblWGGJJOx5eBvBZJ', points: 'tbl5dfnwjUFMLbnWL', reconciliation: 'tblNV1b5sMC2fQPxt',
};
export const tables = T;
const rec = (prefix, n) => 'rec' + prefix + String(n).padStart(14 - prefix.length, '0');
const line = n => 'U' + n.toString(16).padStart(32, '0');

export function seed(clients = 230) {
  const db = new Map(Object.values(T).map(id => [id, []]));
  const add = (table, id, fields) => db.get(table).push({ id, createdTime: '2026-01-01T00:00:00.000Z', fields });
  for (let n = 1; n <= clients; n += 1) {
    const linked = n % 10 !== 0; // every tenth client still waits for a reviewed LINE link
    const hasEmail = n % 7 !== 0;
    add(T.clients, rec('Client', n), { ...(linked ? { line_user_id: line(n) } : {}), ...(hasEmail ? { 'Contact Email': `person${n}@customer.co.th` } : {}) });
    if (!linked && hasEmail) add(T.legacy, rec('Legacy', n), {
      import_id: 'import_' + n, line_user_id: line(n), decision: 'link_existing_client', decision_source: 'manual_review',
      review_status: 'ready_to_commit', reviewed_by: 'owner', reviewed_at: '2026-12-20T00:00:00Z', matched_client_id: rec('Client', n), line_tags_raw: '#client',
    });
    if (linked && !hasEmail) add(T.current, rec('Current', n), { 'Canonical Client': [rec('Client', n)], Email: `found${n}@customer.co.th` });
    if (n % 3 === 0) {
      add(T.sessions, rec('Session', n), { Client: [rec('Client', n)], session_id: 's' + n, 'Session Status': 'Completed', job_date: '2026-11-01', 'Total Amount': 5000 });
      add(T.members, rec('Member', n), { Clients: [rec('Client', n)], member_id: 'm' + n });
      add(T.points, rec('Point', n), { member_id: 'm' + n, points: 50, status: 'posted', posted_at: '2026-11-02T00:00:00Z', idempotency_key: 'p' + n });
      add(T.payments, rec('Payment', n), { Client: [rec('Client', n)], session_id: 's' + n, Amount: 5000, 'Payment Status': 'Paid', 'Verification Status': 'Verified', 'Payment Date': '2026-11-01' });
    }
  }
  // Same person reviewed twice for different clients: must be refused, never guessed.
  for (const n of [1, 2]) add(T.legacy, rec('Conflict', n), {
    import_id: 'conflict_' + n, line_user_id: line(9999), decision: 'link_existing_client', decision_source: 'manual_review',
    review_status: 'ready_to_commit', reviewed_by: 'owner', reviewed_at: '2026-12-20T00:00:00Z', matched_client_id: rec('Client', 10 * n),
  });
  return db;
}

function matches(row, formula) {
  if (!formula) return true;
  if (formula === 'FIND("#client",LOWER({line_tags_raw}&""))>0') return String(row.fields.line_tags_raw ?? '').toLowerCase().includes('#client');
  const terms = [...formula.matchAll(/(RECORD_ID\(\)|\{[^}]+\})(!?=)"((?:[^"\\]|\\.)*)"/g)];
  const rest = formula.replace(/(RECORD_ID\(\)|\{[^}]+\})(!?=)"((?:[^"\\]|\\.)*)"/g, '');
  if (!terms.length || !/^(?:AND\(,*\))?$/.test(rest)) throw new Error('unsupported formula ' + formula);
  return terms.every(([, field, op, value]) => {
    const actual = field === 'RECORD_ID()' ? row.id : String(row.fields[field.slice(1, -1)] ?? '');
    return (actual === value) === (op === '=');
  });
}

export function fakeAirtable(db, { fail = () => 0 } = {}) {
  const calls = [];
  let created = 0;
  const handle = async request => {
    const url = new URL(request.url);
    const [, version, base, table] = url.pathname.split('/');
    calls.push({ method: request.method, table, path: url.pathname, query: url.search });
    if (url.host !== 'api.airtable.com' || version !== 'v0' || base !== 'appsV1ILPRfIjkaYg') return Response.json({ error: 'unexpected host' }, { status: 418 });
    if (request.headers.get('authorization') !== 'Bearer ' + TOKEN) return Response.json({ error: { type: 'AUTHENTICATION_REQUIRED' } }, { status: 401 });
    const status = fail(calls.length, request.method, table);
    if (status) return Response.json({ error: { type: 'SYNTHETIC', message: 'private person1@customer.co.th' } }, { status });
    if (!db.has(table)) db.set(table, []);
    const rows = db.get(table);
    if (request.method === 'GET') {
      const found = rows.filter(row => matches(row, url.searchParams.get('filterByFormula'))).slice(0, Number(url.searchParams.get('maxRecords') || Infinity));
      const from = Number(url.searchParams.get('offset') || 0), to = from + Number(url.searchParams.get('pageSize') || 100);
      return Response.json({ records: found.slice(from, to), ...(to < found.length ? { offset: String(to) } : {}) });
    }
    const { records } = await request.json();
    if (records.length > 10) return Response.json({ error: 'too many' }, { status: 422 });
    return Response.json({ records: records.map(({ id, fields }) => {
      let row = rows.find(item => item.id === id);
      if (request.method === 'POST') rows.push(row = { id: rec('New', created += 1), createdTime: '2026-12-26T00:00:00.000Z', fields: {} });
      if (!row) throw new Error('unknown record ' + id);
      Object.assign(row.fields, fields);
      return row;
    }) });
  };
  return { handle, calls, writes: () => calls.filter(call => call.method !== 'GET') };
}

// Final Airtable contents without the run's own clock values.
export function snapshot(db) {
  const scrub = (key, value) => ['computed_at', 'committed_at'].includes(key) ? '<time>'
    : key === 'projection_json' ? JSON.parse(value, scrub) : value;
  return JSON.parse(JSON.stringify([...db].filter(([, rows]) => rows.length).sort(([a], [b]) => a.localeCompare(b)), scrub));
}
