// Exact already-merged RUNTIME_PATCH from #3529, 1f72f13888a4aabe85bfaad58435d8e6cfc7335b.
// No policy, fetch, identity, entitlement, appearance or payment change.
export function applyStickyRetry(source) {
  const from = "    const explicit = new URLSearchParams(location.search).get('view');";
  const to = "    const requested = new URLSearchParams(location.search).get('view');\n    const explicit = requested === 'network-error' ? null : requested;";
  if (typeof source !== 'string' || source.split(from).length !== 2) throw new Error('Unexpected 6366 runtime source');
  return source.replace(from, to);
}
