// This setting chooses the broadcast entry route, not Model identity or access.
// Jobs stored before it existed keep their original entry behavior.
export function resolveJobBoardEntryMode(fields = {}) {
  const requested = fields.application_entry_mode;
  if (requested !== undefined && requested !== "my_model" && requested !== "direct") {
    throw Object.assign(new Error("job_entry_mode_invalid"), { status: 400 });
  }
  if (fields.world === "private") {
    if (requested === "direct") {
      throw Object.assign(new Error("job_entry_mode_private_requires_my_model"), { status: 400 });
    }
    return "my_model";
  }
  return requested ?? (fields.world === "public" && fields.listing_kind === "recruitment" ? "direct" : "my_model");
}
