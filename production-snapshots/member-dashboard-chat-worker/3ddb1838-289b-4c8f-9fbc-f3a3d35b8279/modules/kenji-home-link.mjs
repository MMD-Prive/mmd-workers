import {restoreSourcing} from './kenji-sourcing-return.mjs';
// Both public Home entries converge on the authenticated LIFF status shell.
export function withKenjiHomeLink(worker) {
  return {
    ...worker,
    async fetch(request, env, ctx) {
      const result = await worker.fetch(request, env, ctx);
      const url = new URL(request.url);
      if (request.method !== 'GET' || !result.ok ||
          !['mmdbkk.com', 'www.mmdbkk.com'].includes(url.hostname) ||
          !['/member/liff', '/member/liff/'].includes(url.pathname) ||
          url.searchParams.get('intent') !== 'status' ||
          !result.headers.get('content-type')?.includes('text/html')) return result;

      // Use the Home section's existing layout. Leave the Personal Main control intact.
      const home = new HTMLRewriter().on('section.digital-quick > .digital-sectionline > span', {
        element(label) {
          label.setInnerContent('<a href="/member/kenji" style="display:inline-flex;align-items:center;min-height:44px;color:inherit;font-size:14px">ถาม Kenji</a>', { html: true });
        }
      });
      // Reuse the LIFF document's CSP nonce. The form handles validation and submission.
      let nonce;
      home.on('script[nonce]',{element(el){nonce=el.getAttribute('nonce')}});
      home.on('body',{element(el){el.onEndTag(end=>{
        if(nonce && /^[a-zA-Z0-9_+=/-]+$/.test(nonce))end.before('<script nonce="'+nonce+'">('+restoreSourcing.toString()+')()</script>',{html:true});
      })}});
      const response = home.transform(result);
      for (const header of ['etag', 'content-md5', 'content-length', 'last-modified']) response.headers.delete(header);
      return response;
    }
  };
}
