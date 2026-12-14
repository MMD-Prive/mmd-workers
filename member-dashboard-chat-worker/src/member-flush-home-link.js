// Served as a separate same-origin script after the pinned V Final scripts.
// Keep this function self-contained: the gateway serializes it for entry.js.
export function memberFlushHomeLinkScript() {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined'
    || typeof RT === 'undefined' || typeof render !== 'function'
    || RT.isCustomerApp !== true || RT.isIsolatedQa === true
    || location.protocol !== 'https:' || !['mmdbkk.com', 'www.mmdbkk.com'].includes(location.hostname)
    || !/^\/my-mmd\/_vfinal\/[a-f0-9]{64}\/_home$/.test(location.pathname)
    || render.memberFlushHomeLinkInstalled === true) return;

  const marker = '[data-member-flush-nav]';
  const copy = {
    th: ['นายแบบใหม่', 'ดูโปรไฟล์'],
    en: ['New models', 'View profiles'],
    zh: ['新模特', '查看资料'],
  };

  function applyLink() {
    const root = document.getElementById('app');
    if (!root) return;
    const old = [...root.querySelectorAll(marker)];
    const state = RT.rt;
    const scope = state?.brand === 'curated' && root.dataset.view === 'home' ? 'public'
      : state?.brand === 'sigil' && root.dataset.view === 'sigil-home'
        && state.membership?.data?.access === 'granted' ? 'private' : '';
    const expectedWorld = scope === 'private' ? 'sigil' : 'public';
    const strip = root.querySelector('main > .next-member-strip');
    if (RT.isCustomerApp !== true || RT.isIsolatedQa === true || state?.session !== 'ok' || !scope
      || document.documentElement.dataset.mmdApp !== '2027'
      || document.documentElement.dataset.mmdWorld !== expectedWorld
      || !root.classList.contains('next-lv') || !strip) {
      old.forEach(link => link.remove());
      return;
    }
    const locale = document.documentElement.lang;
    const lang = locale === 'en' ? 'en' : /^zh(?:-|$)/i.test(locale) ? 'zh' : 'th';
    const link = old.shift() || document.createElement('a');
    old.forEach(extra => extra.remove());
    link.className = 'row';
    link.setAttribute('data-member-flush-nav', '');
    link.setAttribute('href', '/my-mmd/profiles?scope=' + scope + '&lang=' + lang);
    const label = document.createElement('span');
    label.append(document.createTextNode(copy[lang][0]));
    const detail = document.createElement('small');
    detail.textContent = copy[lang][1];
    label.append(detail);
    link.replaceChildren(label);
    // Use the original V Final icon, with no new stylesheet or click handler.
    if (typeof icon === 'function') link.insertAdjacentHTML('beforeend', icon('arrow'));
    strip.after(link);
  }

  const previousRender = render;
  function withFlushHomeLink(...args) {
    const result = previousRender.apply(this, args);
    // A navigation enhancement must never interrupt the existing Home render.
    try { applyLink(); } catch {}
    return result;
  }
  Object.defineProperty(withFlushHomeLink, 'memberFlushHomeLinkInstalled', { value: true });
  render = withFlushHomeLink;
  try { applyLink(); } catch {}
}
