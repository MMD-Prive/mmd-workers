// Only the existing released Job Board intake can enter this queue.
export function curatedSource(p, id) {
  const review = p?.shortlist_review;
  const hash = /^[a-f0-9]{32}$/;
  return p?.application_source === "job_board" && p.admission_round === "R2" &&
    /^jbc_[a-f0-9]{32}$/.test(p.job_board_transfer_id) &&
    id === "pma_jb_" + p.job_board_transfer_id.slice(4) &&
    hash.test(review?.presentation_id) && hash.test(review?.finalization_id) &&
    Number.isFinite(Date.parse(review?.finalized_at)) && Array.isArray(review?.photos);
}

export function travelCategory(p, category) {
  const value = jobBoardCategory(p,category);
  return value === "extreme" ? "other" : value;
}

export function jobBoardCategory(p, category) {
  const labels = [category, p.mmd_public_model_category, p.mmd_public_model_category_label]
    .filter(Boolean).map(v => String(v.name || v).trim().toLowerCase().replace(/[_ -]+/g," "));
  if (labels.length && labels.every(v => /^(?:mmd |curated )?extreme(?: models?)?$/.test(v))) return "extreme";
  if (labels.some(v => !/^(?:mmd |curated )?travel(?: models?)?$/.test(v))) return "other";
  return labels.length ? "travel" : "unknown";
}

// Check the exact reviewed presentation bytes, not just ownership of an upload.
export function reviewedPhoto(p, key, type) {
  const match = /^public-model\/v1\/job-board\/(jbc_[a-f0-9]{32})\/([1-8])-([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(key);
  return !!match && match[1] === p.job_board_transfer_id &&
    type === "image/" + (match[4] === "jpg" ? "jpeg" : match[4]) &&
    p.shortlist_review.photos.some(photo => photo?.slot === Number(match[2]) && photo.sha256 === match[3]);
}
