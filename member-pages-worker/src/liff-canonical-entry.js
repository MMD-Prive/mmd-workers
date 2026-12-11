// LINE registers the apex /member/liff endpoint. Canonicalize before the
// frozen live renderer can call liff.login with a www redirectUri.
export function canonicalMemberLiffRedirect(request) {
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method) ||
      url.hostname !== 'www.mmdbkk.com' ||
      !['/member/liff', '/member/liff/'].includes(url.pathname)) return null;
  url.protocol = 'https:';
  url.host = 'mmdbkk.com';
  return new Response(null, {
    status: 302,
    headers: { Location: url.href, 'Cache-Control': 'no-store' },
  });
}
