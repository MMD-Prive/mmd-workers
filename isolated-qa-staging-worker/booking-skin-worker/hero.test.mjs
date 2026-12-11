import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const heroScript = readFileSync(new URL("./hero.js.txt", import.meta.url), "utf8");

function wizard(world = "sigil") {
  const location = new URL("https://qa.invalid/booking-test/server-index.html?server=1&view=booking&world=" + world);
  let scene;
  let onRender;
  const app = {
    querySelector(selector) {
      assert.equal(selector, "figure.kenji-step-scene + .page-head");
      return scene?.headingSibling ?? null;
    },
  };

  runInNewContext(heroScript, {
    URL,
    location,
    document: { getElementById: id => id === "app" ? app : null },
    window: { addEventListener() {} },
    MutationObserver: class {
      constructor(callback) { onRender = callback; }
      observe(target, options) {
        assert.equal(target, app);
        assert.equal(options.subtree, true);
        assert.equal(options.childList, true);
      }
    },
  });

  return (view, title) => {
    location.searchParams.set("view", view);
    const classes = new Set(["kenji-step-scene"]);
    const originalCaption = { textContent: "KENJI / AT YOUR SERVICE" };
    const captionChildren = [originalCaption];
    const caption = {
      append(node) {
        assert.equal(node, scene.headingSibling);
        captionChildren.push(node);
        scene.headingSibling = null;
      },
    };
    const figure = {
      classList: classes,
      querySelector(selector) {
        assert.equal(selector, ":scope > figcaption");
        return caption;
      },
    };
    const heading = {
      previousElementSibling: figure,
      querySelector: selector => selector === "h1" ? { textContent: title } : null,
    };
    scene = { headingSibling: heading };
    onRender();
    onRender(); // Moving a node itself queues a mutation.
    return { classes, captionChildren, originalCaption, heading, headingSibling: scene.headingSibling };
  };
}

test("SĪGIL Schedule and Review move the existing heading into the hero caption", () => {
  const render = wizard();
  for (const [view, title] of [["schedule", "วันเวลาและสถานที่"], ["review", "ตรวจคำขอ"]]) {
    const result = render(view, title);
    assert.ok(result.classes.has("sigil-booking-heading-hero"));
    assert.deepEqual(result.captionChildren, [result.originalCaption, result.heading]);
    assert.equal(result.captionChildren[1].querySelector("h1").textContent, title);
    assert.equal(result.headingSibling, null);
  }
});

test("Curated and other SĪGIL steps leave their headings in place", () => {
  for (const [world, views] of [["curated", ["schedule", "review"]], ["sigil", ["booking", "request"]]]) {
    const render = wizard(world);
    for (const view of views) {
      const result = render(view, view);
      assert.equal(result.classes.has("sigil-booking-heading-hero"), false);
      assert.deepEqual(result.captionChildren, [result.originalCaption]);
      assert.equal(result.headingSibling, result.heading);
    }
  }
});
