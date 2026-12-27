// Server-side QA registry keyed by the canonical model ID from the verified session.
export function resolveProfileWelcomeContext(registry, modelId) {
  if (!registry || typeof modelId !== 'string' || !Object.hasOwn(registry, modelId)) return undefined;
  const entry = registry[modelId];
  if (entry?.model_id !== modelId || entry.approved !== true || entry.authority !== 'admin-worker') return undefined;
  const lane = entry.model_lane;
  if (lane !== 'public' && lane !== 'private' && lane !== 'both') return undefined;
  const primary = lane === 'both' ? entry.primary_welcome_lane : lane;
  if (primary !== 'public' && primary !== 'private') return undefined;
  return {
    authority: 'admin-worker',
    resolved: true,
    subject_bound: true,
    version: 'model_welcome_v2',
    model_lane: lane,
    primary_welcome_lane: primary,
  };
}
