// One transfer, two slips: the customer opens a bill on the website, sends the slip there, and also
// drops it in the LINE chat. The pictures differ, so the image hash cannot pair them.
// Pairing is a review hint and a stop against counting money twice. It never verifies money.
import { paymentProofIdentity, paymentProofNote } from "./payment-proof-precheck.mjs";

const MINUTE = 60_000, NEAR = 12 * 60 * MINUTE;
const text = value => String(value ?? "").trim();
const ids = value => Array.isArray(value) ? value.map(row => text(row?.id || row)).filter(Boolean) : [];
// The same person is often "Oat59" on the website and "Oat 59" with an emoji in LINE. Letters and digits decide; a name made of emoji only keeps them.
const nameKey = value => {
  const name = text(value).normalize("NFKC").toLowerCase();
  return name.replace(/[^\p{L}\p{M}\p{N}]|\p{Variation_Selector}/gu, "") || name.replace(/\s+/g, " ");
};
const createdAt = row => Date.parse(text(row?.fields?.created_at || row?.createdTime));

export function lineSlip(row = {}) {
  const f = row.fields || {}, note = paymentProofNote(f.note), identity = paymentProofIdentity(row);
  if (text(f.channel) !== "line_ofc" || text(f.payment_ref) || ids(f.payment).length || ids(f.session).length) return null;
  const created = createdAt(row);
  if (!identity.amount || !Number.isFinite(created)) return null;
  return { amount: identity.amount, at: identity.at, created, clients: identity.clients, name: nameKey(note.sender_display_name || f.payer_name) };
}

// The website slip of the same transfer, or null when there is none or more than one.
export function findWebTwin(slip, webRows = []) {
  if (!slip) return null;
  const found = webRows.filter(row => {
    const f = row.fields || {}, created = createdAt(row), identity = paymentProofIdentity(row);
    if (text(f.channel) !== "web_pay" || !text(f.payment_ref) || ids(f.payment).length !== 1 || !Number.isFinite(created)) return false;
    if (!["pending", "verified"].includes(text(f.status).toLowerCase()) || identity.amount !== slip.amount || Math.abs(slip.created - created) > NEAR) return false;
    // The transfer happened shortly before the website slip was sent. LINE slips are read to the minute.
    const near = slip.at !== null ? slip.at <= created + 2 * MINUTE && slip.at >= created - 30 * MINUTE : Math.abs(slip.created - created) <= 15 * MINUTE;
    const samePerson = slip.clients.some(id => identity.clients.includes(id)) || Boolean(slip.name) && slip.name === nameKey(f.payer_name);
    return near && samePerson;
  });
  if (found.length !== 1) return null;
  const f = found[0].fields;
  return { proof_id: text(f.proof_id), payment_ref: text(f.payment_ref), verified: text(f.status).toLowerCase() === "verified" };
}

// Airtable query that covers every slip given.
export function webTwinQuery(slips = []) {
  const all = slips.filter(Boolean);
  if (!all.length) return null;
  const iso = ms => new Date(ms).toISOString(), amounts = [...new Set(all.map(slip => slip.amount))];
  return `AND({channel}='web_pay',OR(${amounts.map(amount => `{amount_thb}=${amount}`).join(",")}),` +
    `IS_AFTER({created_at},'${iso(Math.min(...all.map(slip => slip.created)) - NEAR)}'),IS_BEFORE({created_at},'${iso(Math.max(...all.map(slip => slip.created)) + NEAR)}'))`;
}

// Looking for a twin must never stop a slip from being received or listed.
export async function webTwins(rows, list) {
  const slips = new Map(rows.map(row => [row, lineSlip(row)]).filter(([, slip]) => slip)), formula = webTwinQuery([...slips.values()]);
  if (!formula) return new Map();
  try {
    const web = await list(formula);
    return new Map([...slips].map(([row, slip]) => [row, findWebTwin(slip, web)]).filter(([, twin]) => twin));
  } catch { return new Map(); }
}
