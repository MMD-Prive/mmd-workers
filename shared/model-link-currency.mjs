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
