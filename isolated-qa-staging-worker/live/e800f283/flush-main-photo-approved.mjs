export const CURATED_FLUSH_CATEGORIES = Object.freeze(["travel", "extreme"]);
export const FLUSH_MAIN_PHOTO_CATEGORIES = Object.freeze(["standard", "premium", ...CURATED_FLUSH_CATEGORIES]);

// Server-side join. Only call with a persisted Flush run and records from trusted readers.
export async function resolveApprovedFlushMainPhoto({
  model, run, receipt, approvedAssets, verifiedAccess, readApprovedObject,
}) {
  const modelId = model?.id;
  const folderId = model?.fields?.drive_folder_id;
  const tier = model?.accessFolder;
  if (!/^rec[A-Za-z0-9]+$/.test(modelId || "") || !folderId ||
      !FLUSH_MAIN_PHOTO_CATEGORIES.includes(tier)) return null;

  const customerScopeAllowed = verifiedAccess?.kind === "booking" && ["standard", "premium"].includes(tier) ||
    verifiedAccess?.kind === "curated_discovery" && (tier === "standard" || CURATED_FLUSH_CATEGORIES.includes(tier));
  const customerAllowed = customerScopeAllowed &&
    verifiedAccess.visibilityEnforced === true &&
    verifiedAccess.allowedFolders?.includes(tier) &&
    verifiedAccess.eligibleModelIds?.includes(modelId);
  const modelAllowed = verifiedAccess?.kind === "my_model" && verifiedAccess.modelId === modelId;
  if (!customerAllowed && !modelAllowed) return null;

  if (!Array.isArray(run?.main_photos) || !Array.isArray(run.candidates) ||
      !Array.isArray(approvedAssets) || typeof readApprovedObject !== "function") return null;
  const choices = run.main_photos.filter(choice => choice.folder_id === folderId);
  if (choices.length !== 1) return null;
  const selected = choices[0];
  const candidates = run.candidates.filter(candidate =>
    candidate.category === tier && candidate.ancestry?.[1] === folderId &&
    candidate.visibility === "review" && candidate.file_id === selected.file_id &&
    candidate.version === selected.version && typeof selected.version === "string" && selected.version);
  if (candidates.length !== 1 || !/^rec[A-Za-z0-9]+$/.test(receipt?.review_record_id || "") ||
      !/^[a-f0-9]{64}$/.test(receipt?.sha256 || "")) return null;
  const candidate = candidates[0];
  const input = JSON.stringify([candidate.root_id,candidate.file_id,candidate.version,candidate.visibility]);
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input));
  const intakeId = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
  if (receipt.id !== intakeId) return null;

  const matches = approvedAssets.filter(row => {
    const f = row?.fields;
    return Array.isArray(f?.Model) && f.Model.length === 1 && f.Model[0] === modelId &&
    Array.isArray(f["MMD — Model Review Requests"]) && f["MMD — Model Review Requests"].length === 1 &&
    f["MMD — Model Review Requests"][0] === receipt.review_record_id &&
    f.media_type === "private_gallery" && ["private", "private_candidate"].includes(f.media_visibility) &&
    f.review_status === "approved" && f.private_safe === true &&
    /^media_[A-Za-z0-9-]+$/.test(f.media_id || "") &&
    ["image/jpeg","image/png","image/webp"].includes(f.file_type);
  });
  if (matches.length !== 1) return null;
  const asset = matches[0];
  const object = await Promise.resolve().then(() => readApprovedObject(asset)).catch(() => null);
  if (object?.sha256 !== receipt.sha256 || object.kind !== "private_pic") return null;
  return {mediaId:asset.fields.media_id};
}
