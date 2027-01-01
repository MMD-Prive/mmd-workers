// Apply the no-code intake to v23 only. Keep the live v23 job/profile handlers
// unchanged. Neither the unassigned directory nor the expired room can grant jobs.
export function composeIntake(main,release) {
  const once = (source,before,after)=>{
    if(source.split(before).length!==2) throw Error('Developing source drift');
    return source.replace(before,()=>after);
  };
  main=once(main,'async function exchange(req, env) {',`import { requestLink } from './developing-request.mjs';
async function exchange(req, env) {`);
  main=once(main,'  const ttl = Math.min(v.exp - now, 900);',`  const linkRequest = body.requestLink === true ? await requestLink(env, v.name, ref, req.headers.get('User-Agent')) : null;
  const ttl = Math.min(v.exp - now, 900);`);
  main=once(main,'return json(200, { ok: true }, { "Set-Cookie":','return json(200, { ok: true, ...(linkRequest ? {linkRequest} : {}) }, { "Set-Cookie":');
  main=once(main,'return json(session.status,{error:session.error,reference:session.reference});','return json(session.status,{error:session.error});');
  release=once(release,"export {VerifyFoldDevelopingQueue} from './worker-developing-queue.mjs';",
    "import {withDevelopingWorker as intakeReview} from './intake-review.mjs';\nexport {VerifyFoldDevelopingQueue} from './intake-review.mjs';");
  release=once(release,'  const withQueue = withDevelopingWorker(base, {','  const options = {');
  release=once(release,'  });\n  return {\n    async fetch(request,env,ctx) {',`  };
  const withQueue = withDevelopingWorker(base, options);
  const ownerReview = intakeReview(base,options);
  return {
    async fetch(request,env,ctx) {`);
  release=once(release,'      const fold = await foldJobPage',`      if (url.pathname === '/qa/admin/verify-fold' || url.pathname.startsWith('/qa/admin/verify-fold/')) {
        return ownerReview.fetch(request,env,ctx);
      }
      const fold = await foldJobPage`);
  return {main,release};
}
