import { isolateQaMemberEnvironment } from './qa-session-store.mjs';

const QA_ORIGIN = 'https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev';
const QA_LIFF_ORIGIN = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const QA_CHANNEL_ID = '2012247942';
const LINE_VERIFY = 'https://api.line.me/oauth2/v2.1/verify';
const START = '/member/api/liff/start';
const READS = new Set(['/api/member/app/dashboard', '/api/member/app/membership', '/member/api/liff/profile']);

function failure(status, code) {
  return Response.json({ ok: false, error: { code } }, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}

async function verifyQaToken(token, authority, fetchLine, signal) {
  const response = await fetchLine(LINE_VERIFY, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal,
    body: new URLSearchParams({ id_token: token, client_id: QA_CHANNEL_ID }),
  });
  const claims = response.ok ? await response.json().catch(() => null) : null;
  if (!/^U[0-9a-f]{32}$/i.test(claims?.sub || '') || claims?.aud !== QA_CHANNEL_ID ||
      !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) return null;
  if (!await authority.allowsCuratedSubject(claims.sub)) return null;
  return { sub: claims.sub, aud: claims.aud, exp: claims.exp };
}

// The Gateway mounts this handler on the exact staging host. Member Pages
// remains responsible for issuing and rotating its normal host-only cookie.
export function createVFinalLineQaEntry(memberPages, fetchLine = (...args) => globalThis.fetch(...args)) {
  return async function handle(request, env, ctx) {
    const url = new URL(request.url);
    const start = url.pathname === START;
    if (url.origin !== QA_ORIGIN || (!start && !READS.has(url.pathname))) {
      return failure(404, 'QA_ROUTE_NOT_FOUND');
    }
    if (request.method !== (start ? 'POST' : 'GET')) return failure(405, 'QA_METHOD_NOT_ALLOWED');
    const origin = request.headers.get('origin');
    if (start ? origin !== QA_LIFF_ORIGIN : origin && origin !== QA_ORIGIN) {
      return failure(403, 'QA_ORIGIN_NOT_ALLOWED');
    }

    if (!env?.VFINAL_QA_AUTHORITY?.allowsCuratedSubject || !env.VFINAL_QA_MEMBER_RESOLVER?.fetch ||
        (env.VFINAL_QA_RESOLVER_SECRET?.length || 0) < 32 ||
        (env.VFINAL_QA_LINE_SESSION_SECRET?.length || 0) < 32) {
      return failure(503, 'QA_IDENTITY_NOT_CONFIGURED');
    }

    let qaEnv;
    try {
      qaEnv = isolateQaMemberEnvironment(env);
    } catch {
      return failure(503, 'QA_SESSION_STORAGE_REQUIRED');
    }
    Object.assign(qaEnv, {
      LINE_LOGIN_CHANNEL_ID: QA_CHANNEL_ID,
      LINE_ID_TOKEN_VERIFY_URL: LINE_VERIFY,
      MEMBER_STATUS_RESOLVER: env.VFINAL_QA_MEMBER_RESOLVER,
      MEMBER_STATUS_RESOLVER_SECRET: env.VFINAL_QA_RESOLVER_SECRET,
      LIFF_SESSION_SECRET: env.VFINAL_QA_LINE_SESSION_SECRET,
      CARE_BACK_STAGING_MODE: 'synthetic',
    });

    if (start) {
      if (url.search) return failure(400, 'QA_START_QUERY_NOT_ALLOWED');
      if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') || '')) {
        return failure(415, 'QA_START_CONTENT_TYPE_INVALID');
      }
      const body = request.body?.getReader();
      const decoder = new TextDecoder();
      let encoded = '';
      let size = 0;
      if (!body) return failure(400, 'QA_START_BODY_INVALID');
      for (;;) {
        const {done, value} = await body.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) {
          await body.cancel();
          return failure(413, 'QA_START_BODY_TOO_LARGE');
        }
        encoded += decoder.decode(value, {stream: true});
      }
      const fields = new URLSearchParams(encoded + decoder.decode());
      const token = fields.get('id_token');
      if ([...fields].length !== 1 || !token) {
        return failure(400, 'QA_START_BODY_INVALID');
      }
      let verified;
      try {
        verified = await verifyQaToken(token, env.VFINAL_QA_AUTHORITY, fetchLine, AbortSignal.timeout(8000));
      } catch {
        return failure(502, 'QA_LINE_VERIFICATION_UNAVAILABLE');
      }
      if (!verified) return failure(401, 'QA_LINE_ACCOUNT_NOT_VERIFIED');
      qaEnv.LINE_ID_TOKEN_VERIFIER = {
        async fetch(check) {
          const expected = new URLSearchParams(await check.text());
          if (expected.get('client_id') !== QA_CHANNEL_ID || expected.get('id_token') !== token) {
            return failure(401, 'QA_LINE_TOKEN_INVALID');
          }
          return Response.json(verified);
        },
      };
      request = new Request(request.url, {
        method: 'POST',
        headers: { origin: QA_ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ id_token: token, intent: 'status', liff_intent: 'status' }),
      });
    }
    const response = await memberPages.fetch(request, qaEnv, ctx);
    if (start && response.ok) {
      const result = await response.clone().json().catch(() => null);
      if (result?.data?.member_resolved !== true || !response.headers.has('set-cookie')) {
        return failure(409, 'QA_CURATED_MEMBER_UNRESOLVED');
      }
      const headers = new Headers({
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      for (const cookie of response.headers.getSetCookie()) headers.append('set-cookie', cookie);
      return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="0;url=/my-mmd/"><a href="/my-mmd/">เปิด CURATED Home</a>', { headers });
    }
    return response;
  };
}
