import {shortlistGallery, checkedPreview} from '../../shared/shortlist-publication.mjs';

const modelId = /^rec[A-Za-z0-9]{14}$/;
const versionId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

// Always derive object keys from current owner decisions. RPC never accepts a
// bucket, prefix, candidate ID or photo path, and never returns raw evidence.
async function approved(env, id) {
  const rows = await shortlistGallery(env, key => modelId.test(key), id);
  return rows.filter(row => rows.filter(other => other.id === row.id).length === 1);
}

export async function listApproved(env, id = null) {
  if (id !== null && (typeof id !== 'string' || !modelId.test(id))) return [];
  return (await approved(env,id)).map(({id,name,category,at,version}) => ({id,name,category,at,version}));
}

export async function readApprovedPhoto(env, id, version) {
  if (typeof id !== 'string' || !modelId.test(id) ||
      typeof version !== 'string' || !versionId.test(version)) return null;
  const [row] = await approved(env,id);
  if (!row || row.version !== version) return null;
  const bytes = await checkedPreview(env.PRIVATE_MODEL_MEDIA,row.presentation,row.photo);
  if (!bytes) return null;
  const [fresh] = await approved(env,id);
  return fresh?.key === row.key && fresh.version === version ? bytes : null;
}
