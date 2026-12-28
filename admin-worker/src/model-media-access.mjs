// Read only review metadata. Airtable linked fields display names in formulas,
// so compare the raw canonical link, never a nickname or application preference.
const fields = {
  type: "fld3KMefCywUTNIoQ", link: "fldBPLNmVfbfjsNeN",
  review: "fldInXMklAz53CiCq", intake: "fldHk2h9Rf6g5UlZw",
};

export async function approvedMediaLanes(env, id, read = fetch) {
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(id) || !env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY) return [];
  const url = new URL("https://api.airtable.com/v0/" + encodeURIComponent(env.AIRTABLE_BASE_ID) + "/tblwUa8ySWln8OfaJ");
  url.searchParams.set("filterByFormula", "AND({review_status}='accepted',OR({application_type}='public_model',{application_type}='private_model'))");
  url.searchParams.set("returnFieldsByFieldId", "true");
  for (const field of Object.values(fields)) url.searchParams.append("fields[]", field);
  const lanes = new Set();
  for (let page = 0; page < 20; page++) {
    const response = await read(url.toString(), { headers: { authorization: "Bearer " + env.AIRTABLE_API_KEY } });
    if (!response.ok) throw new Error("review_lookup_failed");
    const data = await response.json();
    for (const {fields: f} of data.records) {
      const links = f?.[fields.link];
      if (!Array.isArray(links) || links.length !== 1 || links[0] !== id) continue;
      if (f[fields.review] !== "accepted" || f[fields.intake] !== "approved") continue;
      if (["public_model", "private_model"].includes(f[fields.type])) lanes.add(f[fields.type]);
    }
    if (!data.offset || lanes.size === 2) return [...lanes];
    url.searchParams.set("offset", data.offset);
  }
  throw new Error("review_lookup_incomplete");
}

// Read-only device preview for the same verified test subject as PER-1228-01.
// This must never contribute to approvedMediaLanes or any write authorization.
export async function perDevicePreview(session, now = Date.now()) {
  if (now >= Date.parse("2027-01-04T00:00:00+07:00") ||
      session?.model_record_id !== "rec04gITu6cGugwZK" ||
      session.line_environment !== "published" ||
      !/^U[0-9a-f]{32}$/i.test(session.line_user_id)) return false;
  const bytes = new TextEncoder().encode(session.line_user_id);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("") ===
    "f2e454da52b7199592aab46fb2e9e3c62b1cadf9957cd7bf8b62c94c62501be7";
}

export function mediaVisible(fields, lanes, policy) {
  if (policy.self_managed) return lanes.includes("public_model");
  return lanes.includes("private_model") && ["private_gallery", "flash_preview"].includes(fields.media_type);
}
