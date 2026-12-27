// Chromium can send the redirect leg outside Playwright's in-process route.
// Use a same-page local navigation for the 303, so the follow-up GET is intercepted too.
export function localRedirect(res,path,origin) {
  if (res.status!==303) return res;
  const next=new URL(res.headers.get('location')||'/',origin);
  if(next.origin!==origin || next.pathname!==path || !/^\?lang=(th|en|zh)$/.test(next.search) ||
     next.hash || next.username || next.password)throw Error('unexpected redirect');
  return new Response('<!doctype html><meta http-equiv="refresh" content="0;url='+next.pathname+next.search+'">',{
    headers:{'Content-Type':'text/html','Cache-Control':'no-store'}
  });
}
