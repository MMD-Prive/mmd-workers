// QA-only identity precondition. This does not issue a session or grant a story.
const ORIGIN = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const PATH = '/qa/tmib/handoff/verify';
const headers = {'cache-control':'private, no-store', 'referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff', 'x-robots-tag':'noindex, nofollow'};
const answer = (status, ok = false) => Response.json({ok, qaOnly:true}, {status, headers});

async function boundedBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) { await reader.cancel(); return null; }
      text += decoder.decode(value, {stream:true});
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

export function createQaTmibTokenCheck({verifiedHomeAccount, verifyLineToken}) {
  return async function check(request, env, matchFilm) {
    const url = new URL(request.url);
    if (url.origin !== ORIGIN || url.pathname !== PATH || url.search ||
        env.QA_ENABLED !== 'true' || env.QA_LINE_CHANNEL_ID !== '2012247942') return answer(404);
    if (request.method !== 'POST') return answer(405);
    if (request.headers.get('origin') !== ORIGIN ||
        request.headers.get('content-type') !== 'application/json' ||
        request.headers.get('x-qa-tmib-check') !== '1') return answer(403);
    const filmOnly=typeof matchFilm==='function' && /(?:^|;\s*)__Host-mmd-tmib-qa=/.test(request.headers.get('cookie')||'');
    if (!filmOnly && (request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g) || []).length !== 1) return answer(401);
    try {
      const raw = await boundedBody(request);
      if (!raw) return answer(400);
      const body = JSON.parse(raw);
      if (!body || Array.isArray(body) || Object.keys(body).length !== 1 ||
          typeof body.id_token !== 'string' || body.id_token.length < 1 || body.id_token.length > 7800) return answer(400);
      if(filmOnly){
        const verified=await verifyLineToken(body.id_token, env.QA_LINE_CHANNEL_ID);
        if(!verified?.subject||!(await matchFilm(verified.subject)))return answer(403);
        return answer(200,true);
      }
      const initial = await verifiedHomeAccount(request, env);
      if (!initial?.subject || !initial.accountKey || !initial.fixtureId) return answer(401);
      const verified = await verifyLineToken(body.id_token, env.QA_LINE_CHANNEL_ID);
      if (!verified?.subject || verified.subject !== initial.subject) return answer(403);
      const current = await verifiedHomeAccount(request, env);
      if (!current || current.subject !== initial.subject || current.accountKey !== initial.accountKey ||
          current.fixtureId !== initial.fixtureId) return answer(401);
      return answer(200, true);
    } catch (error) {
      return answer(error instanceof SyntaxError ? 400 : 503);
    }
  };
}
