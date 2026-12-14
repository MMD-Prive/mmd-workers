// Keep unrelated entrypoints independent of the Flush reader's policy graph.
export const MEMBER_FLUSH_DISCOVERY_BASE = '/member/api/liff/flush-profiles';

export function isMemberFlushDiscoveryRequest(request) {
  const path = new URL(request.url).pathname;
  return path === MEMBER_FLUSH_DISCOVERY_BASE || path.startsWith(MEMBER_FLUSH_DISCOVERY_BASE + '/');
}
