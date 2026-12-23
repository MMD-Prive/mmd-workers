import { readCredentialBoundAdminActor } from './credential-bound-admin-session.js';
import { MAX_SHOWN, isEpisode, listEpisodes, readRows, setShown } from '../../shared/tmib-comments.mjs';
import { renderTmibCommentsPage } from './tmib-comments-owner-page.js';

export const TMIB_COMMENTS_PATH = '/internal/admin/tmib-comments';
const DATA_PATH = TMIB_COMMENTS_PATH + '/data';
const ORIGINS = new Set(['https://mmdbkk.com', 'https://www.mmdbkk.com']);
const HEADERS = { 'cache-control': 'private, no-store', vary: 'Cookie', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'x-mmd-route-owner': 'admin-worker' };
const STATUS = { NOT_FOUND: 404, CHANGED: 409, SHOWN_LIMIT: 409, TRY_AGAIN: 503 };
const pathOf = request => new URL(request.url).pathname.replace(/\/+$/, '');

export function isTmibCommentsRequest(request) {
  return [TMIB_COMMENTS_PATH, DATA_PATH].includes(pathOf(request));
}

export async function handleTmibComments(request, env) {
  const url = new URL(request.url);
  const isData = pathOf(request) === DATA_PATH;
  const json = (body, status = 200) => Response.json(body, { status, headers: HEADERS });
  const empty = (status, extra) => new Response(null, { status, headers: { ...HEADERS, ...extra } });
  if (!ORIGINS.has(url.origin) || (request.headers.has('origin') && request.headers.get('origin') !== url.origin)) return empty(403);
  const actor = await readCredentialBoundAdminActor(request, env);
  if (!actor) return isData ? json({ ok: false, error: 'LOGIN_REQUIRED' }, 401) : empty(303, { location: '/internal/admin/login?next=' + encodeURIComponent(TMIB_COMMENTS_PATH) });
  if (!['owner', 'admin'].includes(actor.role)) return empty(403);

  if (!isData) {
    if (request.method !== 'GET') return empty(405, { allow: 'GET' });
    const nonce = crypto.randomUUID();
    return new Response(renderTmibCommentsPage(nonce), { headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
  }

  const bucket = env.PRIVATE_MODEL_MEDIA;
  try {
    if (request.method === 'GET') {
      const episodes = await Promise.all((await listEpisodes(bucket)).map(async episode => ({ episode,
        // The stored member hash stays on the server.
        comments: (await readRows(bucket, episode)).rows.map(({ id, name, text, at, show }) => ({ id, name, text, at, show: show === true })) })));
      return json({ ok: true, limit: MAX_SHOWN, episodes });
    }
    if (request.method !== 'POST') return empty(405, { allow: 'GET, POST' });
    // The JSON content type and an exact Origin keep other sites from posting with the owner's cookie.
    if (request.headers.get('origin') !== url.origin || !/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ ok: false, error: 'FORBIDDEN' }, 403);
    const body = await request.json().catch(() => null);
    if (!isEpisode(body?.episode) || typeof body.id !== 'string' || typeof body.show !== 'boolean') return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
    const saved = await setShown(bucket, body.episode, body.id, body.show, body);
    return saved.error ? json({ ok: false, error: saved.error }, STATUS[saved.error]) : json({ ok: true });
  } catch {
    return json({ ok: false, error: 'UNAVAILABLE' }, 503);
  }
}
