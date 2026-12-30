// Model links are signed for a job, not for a person. When an admin gives the
// job to another model, every model link issued before that moment stops working.
const MARKER = "[MMD JOB EDIT v1]";
const NOTE_FIELDS = ["fldEcDkF7CH9VixWM", "fldwl9Gs5tYlXG5ls", "note", "notes"];

// Time of the latest edit that changed the model, in ms. Zero when there is none.
export function modelChangedAt(fields = {}) {
  let latest = 0;
  for (const name of NOTE_FIELDS) {
    for (const line of String(fields?.[name] ?? "").split("\n")) {
      const source = line.trim();
      if (!source.startsWith(MARKER)) continue;
      try {
        const event = JSON.parse(source.slice(MARKER.length).trim());
        const at = event?.model_changed === true ? Date.parse(event.at) : NaN;
        if (at > latest) latest = at;
      } catch { /* Not a machine record of a model change. */ }
    }
  }
  return latest;
}

// `iat` has whole seconds, so a new link made in the second of the change stays valid.
export function modelLinkReplaced(fields, claims) {
  return claims?.role === "model" && Number(claims.iat) < Math.floor(modelChangedAt(fields) / 1000);
}

// Reissue can rotate the token without changing the model, payment or issue second.
// Signature, expiry and payment checks still apply, including for legacy jobs with no URL.
export function supersededModelConfirmation(fields, claims, token) {
  if (claims?.role !== "model") return false;
  // The Partner issuer owns its neutral link separately. Both flags come from verified claims.
  if (claims.kind === "model_confirm" && claims.via === "partner" && claims.neutral === true) return false;
  const value = String(fields?.fld0mFma9J9yfEaKb ?? fields?.model_confirmation_url ?? "").trim();
  if (!value) return false;
  try {
    const url = new URL(value);
    return !["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin)
      || !["/sigil/confirm/job-model", "/confirm/job-model"].includes(url.pathname)
      || Boolean(url.username || url.password || url.hash)
      || url.searchParams.getAll("t").length !== 1
      || url.searchParams.get("t") !== token;
  } catch { return true; }
}
