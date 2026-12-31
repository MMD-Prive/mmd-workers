// Pin this entry module to the reviewed release commit in Webflow custom code.
// Relative imports keep the entry and its shared theme at the same revision.
import { installInternalWorkspace } from './sigil-internal-workspace-v3.mjs';
import { usesSilverWorkspace, installInternalSilverTheme } from './sigil-internal-theme-v1.mjs';
import { adminSurfaceCss } from './admin-night-surfaces.mjs';

const surfaces = adminSurfaceCss(location.pathname);
if (!surfaces || !document.getElementById('night-2027')) installInternalSilverTheme();
if (surfaces && !document.getElementById('admin-night-surfaces') &&
    !document.getElementById('night-2027')?.textContent.includes(surfaces)) {
  const style = document.createElement('style');
  style.id = 'admin-night-surfaces';
  const nonce = document.querySelector('style[nonce],script[nonce]')?.nonce;
  if (nonce) style.nonce = nonce;
  style.textContent = surfaces;
  document.head.appendChild(style);
}

// The directory is presentation only and uses the page's existing links/session.
if (usesSilverWorkspace(location.pathname)) {
  const install = () => installInternalWorkspace();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
}
