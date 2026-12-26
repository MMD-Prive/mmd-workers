/*!
 * SĪGIL confirmation pages — shared presentation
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
    ? new URL("./assets/confirmation.css", document.currentScript.src) : null;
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

  function paymentIntro(root) {
    const existing = root.querySelector("[data-confirm-intro]");
    if (existing) return existing;
    const heading = root.querySelector(".mpc-card h1");
    const lead = root.querySelector(".mpc-lead");
    if (!heading || !lead) return null;

    const intro = document.createElement("div");
    heading.before(intro);
    intro.append(heading, lead);
    return intro;
  }

  function syncPresentation() {
    const scene = scenes[path];
    if (!scene) return false;
    const [kind, id] = scene;
    const root = document.getElementById(id);
    const page = document.documentElement;
    if (!root) return false;

    const lane = kind === "payment"
      ? root.dataset.paymentWorld === "public" ? "public_model"
        : root.hasAttribute("data-payment-private-artwork") ? "private_model" : ""
      : kind === "customer" ? root.dataset.workLane : page.dataset.modelJobBrand;
    const neutral = page.hasAttribute("data-mmd-neutral") || root.hasAttribute("data-confirm-neutral");
    const curated = lane === "public_model" && !neutral;
    const privateJob = lane === "private_model" && !neutral;
    const introSelector = kind === "customer" ? ".mjc16__intro" : ".mm15__intro";

    if (curated || privateJob) {
      const intro = kind === "payment" ? paymentIntro(root) : root.querySelector(introSelector);
      if (!intro) return false;
      if (!intro.hasAttribute("data-confirm-intro")) intro.setAttribute("data-confirm-intro", "");
      if (kind !== "customer" && curated && !intro.querySelector(".curated-confirm-label")) intro.prepend(label());
      if (!curated) intro.querySelector(".curated-confirm-label")?.remove();
      if (stylesheet && !document.getElementById("confirmation-presentation")) {
        const css = document.createElement("link");
        css.id = "confirmation-presentation";
        css.rel = "stylesheet";
        css.href = stylesheet.href;
        document.head.append(css);
      }
      const surface = curated ? "curated" : "private";
      if (root.dataset.confirmSurface !== surface) root.dataset.confirmSurface = surface;
    } else {
      const intro = root.querySelector("[data-confirm-intro]");
      if (kind === "payment") intro?.replaceWith(...intro.querySelectorAll("h1,.mpc-lead"));
      else {
        intro?.querySelector(".curated-confirm-label")?.remove();
        intro?.removeAttribute("data-confirm-intro");
      }
      root.removeAttribute("data-confirm-surface");
    }

    if (curated) {
      if (root.dataset.confirmCurated !== kind) root.dataset.confirmCurated = kind;
      if (page.dataset.confirmCurated !== kind) page.dataset.confirmCurated = kind;
    } else {
      root.removeAttribute("data-confirm-curated");
      page.removeAttribute("data-confirm-curated");
    }
    return curated;
  }

  function run() {
    q = 0;
    if (!document.body) return;
    const curated = syncPresentation();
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
      attributeFilter: ["data-work-lane", "data-payment-world", "data-payment-private-artwork", "data-confirm-neutral"],
    });
    observer.observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-model-job-brand", "data-mmd-neutral"],
    });
  }
  document.readyState == "loading" ? document.addEventListener("DOMContentLoaded", go) : go();
})();
