import { MMD_2027_LOGO } from '../../shared/mmd-2027-brand-assets.mjs';

const memberShellPaths = new Set(['/member/liff', '/my-mmd', '/member/my-mmd']);

export function applyLiffPublicBrandLogo(request, response) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (request.method !== 'GET' || !memberShellPaths.has(path) || !response.ok ||
      !response.headers.get('content-type')?.includes('text/html') || typeof HTMLRewriter !== 'function') {
    return response;
  }

  const replaceLogo = {
    element(img) {
      img.setAttribute('src', MMD_2027_LOGO);
      img.removeAttribute('srcset');
    },
  };
  return new HTMLRewriter()
    .on('#customer-brand-v6 [data-brand-panel="public"] > img', replaceLogo)
    .on('img.signup-crest-logo[src*="6aa586601bf3d46fb15c5699"]', replaceLogo)
    .transform(response);
}
