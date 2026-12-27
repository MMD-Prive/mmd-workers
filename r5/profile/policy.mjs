// Policy evaluated against trusted mock records. Never accept a tier or points from a form.
export const groups = Object.freeze(['first','returning','premium','vip','blackcard']);
export const canSetAudience = tier => ['premium','gws','ems'].includes(tier);

export function customerGroup(viewer) {
  if (viewer?.verifiedMember !== true) return null;
  if (viewer.tier === 'blackcard') return viewer.exclusive === true ? 'blackcard' : null;
  const points = viewer.earnedTotal;
  if (!Number.isFinite(points) || points < 0) return null;
  switch (viewer.tier) {
    case 'premium': return points >= 50 && points < 120 ? 'premium' : null;
    case 'vip': return points >= 120 && points <= 250 ? 'vip' : null;
    case 'member':
      if (!Number.isSafeInteger(viewer.completedServices) || viewer.completedServices < 0) return null;
      if (viewer.completedServices === 0) return points <= 20 ? 'first' : null;
      return points <= 50 ? 'returning' : null;
    default: return null;
  }
}
export function photosFor(model) {
  if (!model?.id || !Array.isArray(model.media)) return [];
  const list = model.media.filter(p => p?.model_id === model.id &&
    p.review_status === 'approved' && p.scope === 'public' && p.kind === 'photo' &&
    ['profile_photo','public_gallery'].includes(p.media_type) && p.self_managed === true &&
    (p.media_id === model.main || p.can_request_main === true));
  return list.filter(p => typeof p.media_id === 'string' && p.media_id.length &&
    model.media.filter(q => q?.media_id === p.media_id).length === 1);
}
export function customerCard(model,viewer) {
  if (model?.active !== true || viewer?.verifiedMember !== true || viewer?.hidden !== false ||
      viewer?.baseAccess !== true || viewer.modelId !== model.id) return null;
  if (canSetAudience(model.tier)) {
    const group = customerGroup(viewer);
    if (!group || !Array.isArray(model.groups) || !model.groups.length ||
        !model.groups.every(k=>groups.includes(k)) || !model.groups.includes(group)) return null;
  } else if (model.tier !== 'standard') return null;
  const main = photosFor(model).find(p=>p.media_id === model.main);
  // One public projection, never the owner gallery or points/profile settings.
  return main ? {photo:main.media_id} : null;
}

export function applyPreview(model,form) {
  const editable = canSetAudience(model.tier);
  if (!editable && model.tier !== 'standard') return 403;
  if (!editable && form.has('group')) return 403;
  if ([...form.keys()].some(k=>!['revision','main','group'].includes(k))) return 400;
  if (form.getAll('revision').length !== 1 || form.get('revision') !== String(model.revision)) return 409;
  const ids = form.getAll('main'), selected = form.getAll('group');
  if (ids.length !== 1 || !photosFor(model).some(p=>p.media_id===ids[0])) return 422;
  if (editable && (!selected.length || new Set(selected).size !== selected.length ||
      selected.some(k=>!groups.includes(k)))) return 422;
  model.main = ids[0];
  if (editable) model.groups = [...selected];
  model.revision++;
  return 200;
}
