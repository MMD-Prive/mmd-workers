import {trialRoute} from './developing-request.mjs';
import {foldJobPage} from './fold-job-pages.mjs';
import adminHtml from './worker-admin.html';
import verifyHtml from './verify.html';
import verifyScript from './console-qa.js.txt';
import {withVerifyFoldAssets} from './verify-fold-assets.mjs';
import {withDevelopingWorker} from './worker-developing-queue.mjs';

export {VerifyFoldDevelopingQueue} from './worker-developing-queue.mjs';

const markup = {'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};

export function createVerifyFoldQaRelease(base, readSession, qaOrigin, foldProfile, preview = null) {
  const withAssets = withVerifyFoldAssets(base);
  const queueOptions = {
    readSession,
    renderAdmin:() => new Response(adminHtml,{headers:{...markup,'Content-Security-Policy':
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'"}}),
  };
  const withQueue = withDevelopingWorker(base, queueOptions);
  const foldWithQueue = foldProfile ? withDevelopingWorker(foldProfile, queueOptions) : withQueue;
  return {
    async fetch(request,env,ctx) {
      const url = new URL(request.url);
      if (url.origin !== qaOrigin) {
        return base.fetch(request,env,ctx);
      }
      const trial = await trialRoute(request,env,ctx,readSession,foldJobPage);
      if (trial) return trial;
      // Off-path keeps the #18 profile path. Never merge Private reads without the queue.
      const guardedProfile = env.VERIFY_FOLD_DEVELOPING_ENABLED === 'true' ? foldWithQueue : withQueue;
      // No environment variable, request parameter or host can enable this local adapter.
      const showPreview = !!preview && env.VERIFY_FOLD_DEVELOPING_ENABLED === 'true';
      if (showPreview && url.pathname === '/sigil/model/console/fold/profile') {
        if (!['GET','POST'].includes(request.method)) return new Response(null,{status:405});
        if (request.method === 'POST' && request.headers.get('Origin') !== qaOrigin) return new Response(null,{status:403});
        const check = await withQueue.fetch(new Request(new URL('/v1/model/profile',url),{headers:request.headers}),env,ctx);
        if (!check.ok) return new Response(null,{status:check.status,headers:markup});
        const session = await readSession(request,env);
        if (session.error || !session.modelId) return new Response(null,{status:403,headers:markup});
        return preview.handle(request,session);
      }
      const fold = await foldJobPage(request,env,guardedProfile,ctx,showPreview);
      if (fold) return fold;
      if (env.VERIFY_FOLD_DEVELOPING_ENABLED !== 'true') return base.fetch(request,env,ctx);
      // Apply the locked HTML and assets on the same QA origin as the queue.
      if (url.pathname !== '/v1/model/profile' && url.pathname !== '/sigil/model/console/private-jobs' && !(url.pathname === '/qa/admin/verify-fold' || url.pathname.startsWith('/qa/admin/verify-fold/'))) {
        if (request.method === 'GET' && (url.pathname === '/sigil/model/console' || url.pathname === '/sigil/model/console/')) {
          return new Response(verifyHtml,{headers:markup});
        }
        if (request.method === 'GET' && url.pathname === '/console-qa.js') {
          return new Response(verifyScript,{headers:{...markup,'Content-Type':'application/javascript; charset=utf-8'}});
        }
        return withAssets.fetch(request,env,ctx);
      }
      return withQueue.fetch(request,env,ctx);
    },
  };
}
