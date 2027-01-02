// A non-authoritative browser signal: never use this cookie to grant access.
const sessionNames = new Set(['__Host-mmd_liff_session', '__Host-mmd-qa', '__Host-sigil_qa_liff']);
const marker = '__Host-mmd-account-epoch';

export function withAccountEpoch(app) {
  return {
    ...app,
    async fetch(request, env, ctx) {
      const response = await app.fetch(request, env, ctx);
      let values;
      if (typeof response.headers.getSetCookie === 'function') values = response.headers.getSetCookie();
      else if (typeof response.headers.getAll === 'function') values = response.headers.getAll('Set-Cookie');
      else if (response.headers.has('Set-Cookie')) return new Response(null, {status:503, headers:{'Cache-Control':'no-store'}});
      else values = [];
      if (response.headers.has('Set-Cookie') && !values.length) return new Response(null, {status:503, headers:{'Cache-Control':'no-store'}});
      if (!values.some(value => sessionNames.has(value.split('=', 1)[0].trim()))) return response;
      const headers = new Headers(response.headers);
      headers.append('Set-Cookie', `${marker}=${crypto.randomUUID().replaceAll('-', '')}; Path=/; Secure; SameSite=Strict`);
      return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
    },
  };
}
