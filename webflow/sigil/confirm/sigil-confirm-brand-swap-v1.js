/*!
 * SĪGIL confirm pages — brand swap v1.0.0
 * Source of truth for the Webflow script `sigilconfirmbrandswap` (previously inline-only).
 * Loaded as a hosted script pinned to a commit SHA with SRI. Do not edit in Webflow.
 *
 * Pages: /sigil/confirm/{job-confirmation,job-model,payment-confirmation,model-confirmation}
 * - Replaces the brand block / logo with the SĪGIL SYSTEM logo.
 * - Rewrites visible "MMD PRIVÉ" -> "SĪGIL SYSTEM", "MY MMD"/"MMD" -> "SĪGIL" in text and title.
 * - Skips the logo swap when <html data-mmd-neutral> is set (neutral Partner-issued model links).
 * A server-identified Curated job keeps its public identity and receives the matching artwork.
 */
(() => {
  if (!/^\/sigil\/confirm\/(job-confirmation|job-model|payment-confirmation|model-confirmation)/.test(location.pathname)) return;
  const stylesheet = document.currentScript?.src
    ? new URL("./assets/curated/confirmation.css", document.currentScript.src) : null;
  const path = location.pathname.replace(/\/$/, "");
  const scenes = {
    "/sigil/confirm/payment-confirmation": ["payment", "mmd-payment-confirmation"],
    "/sigil/confirm/job-confirmation": ["customer", "mmd-job-confirm-v16"],
    "/sigil/confirm/job-model": ["model", "mmd-model-confirm-v15"],
  };
  const originalText = new WeakMap();
  const originalBrand = new WeakMap();
  let currentScene;
  let originalTitle;
  var L = "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6aee826654df354be4f72513_sigil-system-logo-v1.png",
    B = "SĪGIL SYSTEM",
    R = [[/MMD PRIV[ÉE]/gi, B], [/\b(?:MY|My) MMD\b/g, "SĪGIL"], [/\bMMD\b/g, "SĪGIL"]],
    q = 0;
  function T(s) { R.forEach(function (r) { s = s.replace(r[0], r[1]); }); return s; }
  function label() {
    const element = document.createElement("div");
    element.className = "curated-confirm-label";
    element.textContent = "CURATED";
    return element;
  }

  function syncCurated() {
    const scene = scenes[path];
    if (!scene) return false;
    const [kind, id] = scene;
    const root = document.getElementById(id);
    const page = document.documentElement;
    if (!root) return false;

    const canonical = kind === "payment" ? root.dataset.paymentWorld === "public"
      : kind === "customer" ? root.dataset.workLane === "public_model"
      : page.dataset.modelJobBrand === "public_model";
    if (!canonical || page.hasAttribute("data-mmd-neutral") || root.hasAttribute("data-confirm-neutral")) {
      const hero = root.querySelector(".mpc-curated-intro");
      if (hero) hero.replaceWith(...hero.querySelectorAll("h1,.mpc-lead"));
      root.querySelector(".mm15__intro > .curated-confirm-label")?.remove();
      root.removeAttribute("data-confirm-curated");
      page.removeAttribute("data-confirm-curated");
      return false;
    }

    if (kind === "payment" && !root.querySelector(".mpc-curated-intro")) {
      const heading = root.querySelector(".mpc-card h1");
      const lead = root.querySelector(".mpc-lead");
      if (!heading || !lead) return false;
      const hero = document.createElement("div");
      hero.className = "mpc-curated-intro";
      heading.before(hero);
      hero.append(label(), heading, lead);
    } else if (kind === "model") {
      const intro = root.querySelector(".mm15__intro");
      if (intro && !intro.querySelector(".curated-confirm-label")) intro.prepend(label());
    }
    if (stylesheet && !document.getElementById("curated-confirmation-artwork")) {
      const css = document.createElement("link");
      css.id = "curated-confirmation-artwork";
      css.rel = "stylesheet";
      css.href = stylesheet.href;
      document.head.append(css);
    }
    if (root.dataset.confirmCurated !== kind) root.dataset.confirmCurated = kind;
    if (page.dataset.confirmCurated !== kind) page.dataset.confirmCurated = kind;
    return true;
  }

  function run() {
    q = 0;
    if (!document.body) return;
    const curated = syncCurated();
    if (curated) {
      if (!currentScene) {
        document.querySelectorAll(".mjc16__brand,.mm15__brand").forEach(brand => {
          if (brand.querySelector("img[data-sg]") && originalBrand.has(brand)) {
            brand.replaceChildren(...originalBrand.get(brand));
          }
        });
        const walker = document.createTreeWalker(document.body, 4);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const previous = originalText.get(node);
          if (previous?.replaced === node.nodeValue) node.nodeValue = previous.original;
        }
        if (originalTitle?.replaced === document.title) document.title = originalTitle.original;
      }
      currentScene = true;
      return;
    }
    currentScene = false;
    document.querySelectorAll(".mjc16__brand,.mm15__brand").forEach(function (b) {
      if (document.documentElement.hasAttribute("data-mmd-neutral") || b.querySelector("img[data-sg]")) return;
      var i = document.createElement("img");
      i.src = L; i.alt = B; i.setAttribute("data-sg", "1");
      if (b.childNodes.length) originalBrand.set(b, [...b.childNodes]);
      b.replaceChildren(i);
    });
    document.querySelectorAll(".mpc-brand img,img.mmd-jmcf__logo").forEach(function (i) {
      if (!i.hasAttribute("data-sg")) { i.src = L; i.alt = B; i.setAttribute("data-sg", "1"); }
    });
    var w = document.createTreeWalker(document.body, 4), n, a = [], p;
    while ((n = w.nextNode())) {
      p = n.parentNode.nodeName;
      if (p != "SCRIPT" && p != "STYLE" && /MMD/.test(n.nodeValue)) a.push(n);
    }
    a.forEach(node => {
      const original = node.nodeValue;
      const replaced = T(original);
      if (original !== replaced) {
        originalText.set(node, { original, replaced });
        node.nodeValue = replaced;
      }
    });
    if (/MMD/.test(document.title)) {
      originalTitle = { original: document.title, replaced: T(document.title) };
      if (originalTitle.original !== originalTitle.replaced) document.title = originalTitle.replaced;
    }
  }
  function go() {
    var s = document.createElement("style");
    s.textContent = `
      html:not([data-confirm-curated]) :is(.mjc16__brand,.mm15__brand)::before{display:none!important}
      html:not([data-confirm-curated]) :is(.mjc16__brand,.mm15__brand){min-height:0!important;padding:0!important;gap:0!important}
      html:not([data-confirm-curated]) .mjc16__assistant{padding-left:0!important}
      html:not([data-confirm-curated]) :is(.mpc-brand strong,.mmd-jmcf__brandtitle){display:none!important}
      html:not([data-confirm-curated]) img[data-sg]{display:block!important;content:normal!important;aspect-ratio:auto!important;height:42px!important;width:auto!important;max-width:220px!important;object-fit:contain!important}
    `;
    document.head.appendChild(s);
    run();
    const observer = new MutationObserver(() => {
      if (!q) { q = 1; requestAnimationFrame(run); }
    });
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["data-work-lane", "data-payment-world", "data-confirm-neutral"],
    });
    observer.observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-model-job-brand", "data-mmd-neutral"],
    });
  }
  document.readyState == "loading" ? document.addEventListener("DOMContentLoaded", go) : go();
})();
