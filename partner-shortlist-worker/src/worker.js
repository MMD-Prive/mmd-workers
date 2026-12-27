import { handleShortlist, requireOwner, securityHeaders } from './index.js';
import { renderOwnerPage } from './owner-page.js';
import { partnerModelsPage } from './partner-models-page.js';
import { curatedPresentationPage, CURATED_BANGKOK_EVENING_IMAGE, CURATED_PRESENT_HERO, CURATED_SELECTION_HERO } from './curated-presentation-page.js';
import { MMD_2027_LOGO, MMD_2027_TOUCH_ICON } from '../../shared/mmd-2027-brand-assets.mjs';

const OWNER_PAGE = '/internal/admin/model-selections';

export default {
  async scheduled(_event, env) {
    const response = await handleShortlist(new Request('https://curated-selection.internal/__internal/curated-finalization/drain', {
      method: 'POST', headers: {'x-mmd-service-caller': 'partner-shortlist-worker'},
    }), env);
    if (!response.ok) throw new Error('curated_finalization_drain_unavailable');
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    let response;
    if (path === '/partner/models' && new URL(request.url).searchParams.has('curated')) {
      const nonce=crypto.randomUUID();
      response=['GET','HEAD'].includes(request.method)?new Response(request.method==='HEAD'?null:curatedPresentationPage(nonce,MMD_2027_LOGO),{headers:{...securityHeaders,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; font-src https://cdn.prod.website-files.com; img-src 'self' blob: "+MMD_2027_LOGO+" "+CURATED_BANGKOK_EVENING_IMAGE+" "+CURATED_PRESENT_HERO+" "+CURATED_SELECTION_HERO+"; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}}):Response.json({ok:false,error:'method_not_allowed'},{status:405,headers:securityHeaders});
    } else if (path === '/partner/models') {
      const nonce = crypto.randomUUID();
      const html = partnerModelsPage.replace(/<script(\s|>)/g, '<script nonce="' + nonce + '"$1');
      response = ['GET', 'HEAD'].includes(request.method)
        ? new Response(request.method === 'HEAD' ? null : html, { headers: { ...securityHeaders, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; font-src https://cdn.prod.website-files.com; img-src 'self' blob: https://cdn.prod.website-files.com https://s3.amazonaws.com/webflow-prod-assets/ ${MMD_2027_LOGO} ${MMD_2027_TOUCH_ICON}; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` } })
        : Response.json({ ok: false, error: 'method_not_allowed' }, { status: 405, headers: securityHeaders });
    } else if (path === OWNER_PAGE) {
      try {
        await requireOwner(request, env);
        if (!['GET', 'HEAD'].includes(request.method)) {
          response = Response.json({ ok: false, error: 'method_not_allowed' }, { status: 405, headers: securityHeaders });
        } else {
          const nonce = crypto.randomUUID();
          response = new Response(request.method === 'HEAD' ? null : renderOwnerPage(nonce), {
            headers: {
              ...securityHeaders,
              'content-type': 'text/html; charset=utf-8',
              'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src https://cdn.prod.website-files.com; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
            },
          });
        }
      } catch (error) {
        if (error.status === 401 && ['GET', 'HEAD'].includes(request.method)) {
          response = new Response(null, { status: 303, headers: { ...securityHeaders, location: '/internal/admin/login?next=' + encodeURIComponent(OWNER_PAGE) } });
        } else {
          response = Response.json({ ok: false, error: error.code || 'owner_page_unavailable' }, { status: error.status || 503, headers: securityHeaders });
        }
      }
    } else response = await handleShortlist(request, env);
    if (/^[a-f0-9]{40}$/.test(env.BUILD_SHA || '')) response.headers.set('x-mmd-build', env.BUILD_SHA);
    return response;
  },
};
