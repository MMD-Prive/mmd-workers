'use strict';
// Intro poster over the loading screen. Static, no network, no personal data: a design preview of the ad slot.
// Opt out with ?intro=0 (design checks use ?demo=1); force with ?intro=1. Plays once per browser session.
(() => {
  // The connected runtime enters after the existing server-owned AD.
  // Keep this design-preview poster out of that journey; do not replace the AD.
  if (typeof RT !== 'undefined') return;
  const q = new URLSearchParams(location.search);
  const flag = q.get('intro');
  if (flag === '0' || typeof world === 'undefined' || world === 'model') return;
  let seen = false;
  try { seen = sessionStorage.getItem('next-intro-seen') === '1'; } catch (error) { seen = false; }
  if (flag !== '1' && (q.get('demo') === '1' || seen)) return;
  if (flag !== '1' && !['loading', 'entry', 'sigil-entry', 'line', 'home', 'sigil-home'].includes(current)) return;

  const sigil = world === 'sigil';
  const poster = document.createElement('div');
  poster.className = 'next-intro';
  poster.dataset.adSlot = 'intro-poster';
  poster.setAttribute('role', 'dialog');
  poster.setAttribute('aria-modal', 'true');
  poster.setAttribute('aria-label', sigil ? 'SĪGIL News' : 'MMD Now');
  poster.innerHTML = `<img src="assets/${sigil ? 'poster-sigil-news' : 'poster-mmd-now'}.webp" alt="" fetchpriority="high">
    <div class="next-intro-copy"><span class="next-intro-tag">${sigil ? 'SĪGIL NEWS' : 'MMD NOW'}</span><strong>${sigil ? 'Your world.<br><i>Privately.</i>' : 'Good company.<br><i>Great stories.</i>'}</strong></div>
    <button class="next-intro-skip" type="button" aria-label="${sigil ? 'ข้ามโปสเตอร์' : 'ข้ามโปสเตอร์'}">ข้าม</button>
    <span class="next-intro-bar" aria-hidden="true"><i></i></span>`;
  document.body.appendChild(poster);
  const appRoot = document.getElementById('app');
  try { appRoot.inert = true; } catch (error) { /* older WebViews: the overlay still covers the app */ }
  const skip = poster.querySelector('.next-intro-skip');
  skip.focus({ preventScroll: true });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try { sessionStorage.setItem('next-intro-seen', '1'); } catch (error) { /* storage can be blocked */ }
    try { appRoot.inert = false; } catch (error) { /* ignore */ }
    poster.classList.add('is-leaving');
    setTimeout(() => poster.remove(), 380);
  };
  skip.addEventListener('click', close);
  poster.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  setTimeout(close, 3200);
})();
