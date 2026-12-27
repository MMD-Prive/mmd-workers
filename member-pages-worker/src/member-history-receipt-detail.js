// The canonical bridge merges primary rows first. Carry only the newly read
// detail into an otherwise identical payment, without changing merge priority.
export function overlayStoredMembershipPaymentDetails(items, verifiedItems) {
  if (!Array.isArray(items) || !Array.isArray(verifiedItems)) return items;
  const byKey = new Map();
  for (const row of verifiedItems) {
    if (row?.kind !== "payment" || !row.id || !row.paymentReference) continue;
    const key = JSON.stringify([row.id, row.paymentReference]);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  return items.map(item => {
    if (item?.kind !== "payment" || item.detail != null) return item;
    const matches = byKey.get(JSON.stringify([item.id, item.paymentReference])) || [];
    if (matches.length !== 1) return item;
    const verified = matches[0];
    if (typeof verified.detail !== "string"
        || !verified.detail.startsWith("อ้างอิง " + item.paymentReference + " · ")
        || !["id", "paymentReference", "kind", "source", "occurredAt", "amountThb", "currency", "statusLabel"]
          .every(field => item[field] === verified[field])) return item;
    return { ...item, detail: verified.detail };
  });
}

// Display only: join an already verified payment to its stored paid entitlement.
// The caller supplies memberId from the signed-session canonical resolver, never
// from a browser parameter, display name, email, or the current promotion.
export async function enrichStoredMembershipPaymentHistory(items, memberId, readRows) {
  const unchanged = () => items;
  if (!Array.isArray(items) || typeof memberId !== "string"
      || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,159}$/.test(memberId)
      || typeof readRows !== "function") return unchanged();

  const safeRef = value => typeof value === "string"
    && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/.test(value) ? value : "";
  const eligible = item => item?.kind === "payment"
    && ["canonical_payment", "reviewed_history"].includes(item.source)
    && item.detail == null && safeRef(item.paymentReference);
  const counts = new Map();
  for (const item of items) {
    if (item?.kind !== "payment") continue;
    const ref = safeRef(item.paymentReference);
    if (ref) counts.set(ref, (counts.get(ref) || 0) + 1);
  }
  const refs = new Set(items.filter(eligible).map(item => item.paymentReference)
    .filter(ref => counts.get(ref) === 1));
  if (!refs.size) return unchanged();

  // Reuse the existing paginated Airtable GET adapter. One bounded owner lookup
  // avoids per-payment requests. At the sentinel limit, completeness is unknown.
  let rows;
  try {
    rows = await readRows({
      filterByFormula: `{member_id}='${memberId}'`,
      maxRecords: 101,
    });
  } catch { return unchanged(); }
  if (!Array.isArray(rows) || rows.length >= 101) return unchanged();

  const byRef = new Map();
  for (const row of rows) {
    const ref = safeRef(row?.fields?.payment_ref);
    if (!refs.has(ref)) continue;
    if (!byRef.has(ref)) byRef.set(ref, []);
    byRef.get(ref).push(row);
  }

  // This decodes the recorded term itself. A stored "2_years" does not tell us
  // whether a historical bonus was included, so no separate bonus is invented.
  function termLabel(value) {
    if (typeof value !== "string") return "";
    const match = /^(1_year|2_years)(?:_plus_([1-9][0-9]{0,2})_(days?|months?|years?))?$/.exec(value);
    if (!match) return "";
    const base = match[1] === "1_year" ? "1 ปี" : "2 ปี";
    if (!match[2]) return base;
    const unit = match[3].startsWith("day") ? "วัน"
      : match[3].startsWith("month") ? "เดือน" : "ปี";
    return `${base} + ${match[2]} ${unit}`;
  }
  function storedDate(value) {
    if (typeof value !== "string"
        || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(value)) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    const canonical = date.toISOString();
    if ((value.length === 10 ? canonical.slice(0, 10) : canonical) !== value) return null;
    return date;
  }
  const dateLabel = date => new Intl.DateTimeFormat("th-TH-u-ca-gregory", {
    day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Bangkok",
  }).format(date);

  return items.map(item => {
    if (!eligible(item) || counts.get(item.paymentReference) !== 1) return item;
    const matches = byRef.get(item.paymentReference) || [];
    if (matches.length !== 1) return item;
    const row = matches[0], fields = row?.fields;
    if (!/^rec[A-Za-z0-9]{6,32}$/.test(row?.id || "") || !fields
        || fields.member_id !== memberId
        || fields.payment_ref !== item.paymentReference
        || fields.source_ref !== `payment:${item.paymentReference}`
        || typeof fields.entitlement_id !== "string" || !fields.entitlement_id
        || ["blocked", "suspended", "revoked"].some(status =>
          [fields.member_lifecycle_status, fields.member_status, fields.access_status].includes(status))) return item;
    const packageLabel = fields.package_code === "standard" && fields.capability === "private_standard"
      ? "Standard" : fields.package_code === "premium" && fields.capability === "private_premium"
        ? "Premium" : "";
    const term = termLabel(fields.membership_term);
    const start = storedDate(fields.start_at), expiry = storedDate(fields.expire_at);
    if (!packageLabel || !term || !start || !expiry || expiry <= start) return item;
    return { ...item,
      detail: `อ้างอิง ${item.paymentReference} · ${packageLabel} · ระยะที่บันทึก ${term} · เริ่ม ${dateLabel(start)} · สิ้นสุด ${dateLabel(expiry)}`,
    };
  });
}
