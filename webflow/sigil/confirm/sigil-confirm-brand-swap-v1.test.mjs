import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./sigil-confirm-brand-swap-v1.js", import.meta.url), "utf8");

test("brand swap only runs on the four SIGIL confirm pages", () => {
  const guard = src.match(/if \(!(\/\^\\\/sigil\\\/confirm\\\/\(.+?\)\/)\.test\(location\.pathname\)\) return;/);
  assert.ok(guard, "path guard present");
  const re = new RegExp(guard[1].slice(1, -1));
  for (const p of ["job-confirmation", "job-model", "payment-confirmation", "model-confirmation"]) assert.ok(re.test(`/sigil/confirm/${p}`), p);
  for (const p of ["/", "/member/my-mmd", "/sigil/pay", "/sigil/confirm"]) assert.equal(re.test(p), false, p);
});

test("neutral Partner links keep the brand block untouched", () => {
  assert.match(src, /data-mmd-neutral/);
});

test("uses the SIGIL SYSTEM logo asset and has no network calls", () => {
  assert.match(src, /6aee826654df354be4f72513_sigil-system-logo-v1\.png/);
  assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon/);
});

const pages = [
  { route: "payment-confirmation", scene: "payment", id: "mmd-payment-confirmation",
    markup: '<div class="mpc-brand"><strong>MMD Privé</strong></div><div class="mpc-card"><h1>ได้รับหลักฐานแล้วครับ</h1><p class="mpc-lead">กำลังตรวจยอด</p><a href="/member/my-mmd">MY MMD</a></div>',
    activate: (_, root) => { root.dataset.paymentWorld = "public"; },
    activatePrivate: (_, root) => { root.setAttribute("data-payment-private-artwork", ""); },
  },
  { route: "job-confirmation", scene: "customer", id: "mmd-job-confirm-v16",
    markup: '<div class="mjc16__brand">MMD PRIVÉ</div><section class="mjc16__intro"><h1>นัดหมายของคุณ</h1></section>',
    activate: (_, root) => { root.dataset.workLane = "public_model"; },
    activatePrivate: (_, root) => { root.dataset.workLane = "private_model"; },
  },
  { route: "job-model", scene: "model", id: "mmd-model-confirm-v15",
    markup: '<div class="mm15__brand">MMD</div><section class="mm15__intro"><h1>ยืนยันรับงาน</h1></section>',
    activate: doc => { doc.documentElement.dataset.modelJobBrand = "public_model"; },
    activatePrivate: doc => { doc.documentElement.dataset.modelJobBrand = "private_model"; },
  },
];

for (const page of pages) {
  test(`${page.route} switches to Curated only after its server-backed lane is rendered`, async t => {
    const { JSDOM } = await import("jsdom");
    const dom = new JSDOM(`<main id="${page.id}">${page.markup}</main>`, {
      url: `https://www.mmdbkk.com/sigil/confirm/${page.route}?world=public`,
      runScripts: "outside-only",
      pretendToBeVisual: true,
    });
    const { window } = dom;
    const observers = [];
    const NativeObserver = window.MutationObserver;
    window.MutationObserver = class extends NativeObserver {
      constructor(callback) {
        super(callback);
        observers.push(this);
      }
    };
    t.after(() => {
      for (const observer of observers) observer.disconnect();
      window.close();
    });
    const doc = window.document;
    const root = doc.getElementById(page.id);
    Object.defineProperty(doc, "currentScript", { value: {
      src: "https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-workers@fixture/webflow/sigil/confirm/sigil-confirm-brand-swap-v1.js",
    }});
    const originalHeading = root.querySelector("h1");
    const settle = () => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    window.eval(src);
    await settle();
    assert.equal(root.hasAttribute("data-confirm-curated"), false);
    assert.equal(doc.getElementById("confirmation-presentation"), null);
    assert.equal(root.hasAttribute("data-confirm-surface"), false);

    page.activatePrivate(doc, root);
    await settle();
    assert.equal(root.dataset.confirmSurface, "private");
    assert.equal(root.hasAttribute("data-confirm-curated"), false);
    assert.equal(root.querySelector("[data-confirm-intro] h1"), originalHeading);

    page.activate(doc, root);
    await settle();
    assert.equal(root.dataset.confirmCurated, page.scene);
    assert.equal(root.dataset.confirmSurface, "curated");
    assert.equal(root.querySelector("h1"), originalHeading);
    assert.match(root.textContent, /MMD/);
    assert.equal(doc.getElementById("confirmation-presentation").href,
      "https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-workers@fixture/webflow/sigil/confirm/assets/confirmation.css");

    doc.documentElement.setAttribute("data-mmd-neutral", "1");
    await settle();
    assert.equal(root.hasAttribute("data-confirm-curated"), false);
    assert.equal(root.querySelector(".curated-confirm-label"), null);
    assert.equal(root.hasAttribute("data-confirm-surface"), false);
    assert.equal(root.querySelector("h1"), originalHeading);
  });
}
