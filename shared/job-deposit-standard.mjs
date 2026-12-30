// The deposit a job was sold with, read from the terms saved when the job was created:
// Public jobs ask for 20%, Private and Curated jobs what was agreed. Jobs without saved terms keep 30%.
const MARKER = "[SIGIL Pricing v1]";
const positive = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };

function savedTerms(notes) {
  for (const line of notes.flatMap(note => String(note ?? "").split("\n"))) {
    const at = line.trimStart();
    if (!at.startsWith(MARKER)) continue;
    try {
      const terms = JSON.parse(at.slice(MARKER.length));
      if (terms && typeof terms === "object" && !Array.isArray(terms)) return terms;
    } catch { /* A cut-off marker is no terms. */ }
  }
  return {};
}

export function jobDepositStandard(serviceTotal, ...notes) {
  const total = positive(serviceTotal), terms = savedTerms(notes);
  const saved = positive(terms.deposit_minimum_percent);
  let percent = saved !== null && saved <= 100 ? saved : terms.deposit_policy === "public_model_v1" ? 20 : 30;
  if (total === null) return { percent, minimum_thb: null };
  // The saved amount counts any discount, but only fits the total it was worked out for.
  const amount = positive(terms.deposit_minimum_thb);
  if (amount !== null && amount <= total && positive(terms.net_price_thb) === total) {
    if (saved === null) percent = Number((amount / total * 100).toFixed(2));
    return { percent, minimum_thb: amount };
  }
  return { percent, minimum_thb: Math.ceil(Number((total * percent / 100).toFixed(4))) };
}
