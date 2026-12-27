import assert from "node:assert/strict";
import test from "node:test";
import { prepareR5OriginalEntry } from "../src/r5-original-entry.js";

const productionRoot = "/sigil/model/console/fold";
const stagingRoot = "/sigil/model/dashboard/r5-qa/fold";

function browser(pathname, state) {
  const calls = [];
  const location = new URL("https://mmdbkk.com" + pathname + "?lang=zh&session_id=session_A#account");
  const window = {
    location,
    history: {
      state,
      replaceState(next, title, href) {
        calls.push({ next, title, href });
        this.state = next;
      },
    },
    get localStorage() { throw new Error("entry preparation must not access localStorage"); },
    get sessionStorage() { throw new Error("entry preparation must not access sessionStorage"); },
  };
  return { window, calls };
}

test("fresh Home clears only its masked router location and key, preserving URL and all other state", () => {
  for (const root of [productionRoot, stagingRoot]) {
    for (const pathname of [root, root + "/"]) {
      const kept = { key: "entry", __TSR_key: "entry", __TSR_index: 4, scroll: { x: 0, y: 240 }, language: "zh", custom: ["retained"] };
      const state = { ...kept, __tempLocation: { pathname: root + "/photos" }, __tempKey: "old-route" };
      const original = structuredClone(state);
      const { window, calls } = browser(pathname, state);
      const href = window.location.href;
      assert.equal(prepareR5OriginalEntry({ root }, window), true);
      assert.deepEqual(calls, [{ next: kept, title: "", href }]);
      assert.deepEqual(window.history.state, kept);
      assert.deepEqual(state, original, "the existing state object is not mutated");
      assert.equal(window.location.href, href);
      assert.equal(prepareR5OriginalEntry({ root }, window), false, "the cleanup is one-time");
      assert.equal(calls.length, 1);
    }
  }
});

test("intentional Photos and other child routes retain their complete router state", () => {
  for (const root of [productionRoot, stagingRoot]) {
    for (const pathname of [root + "/photos", root + "/profile", root + "/photos/", root + "//", root + "-other", "/sigil/model/dashboard/r5-qa"]) {
      const state = { key: "child", __tempLocation: { pathname: root + "/photos" }, __tempKey: "child-mask" };
      const { window, calls } = browser(pathname, state);
      assert.equal(prepareR5OriginalEntry({ root }, window), false);
      assert.equal(window.history.state, state);
      assert.equal(calls.length, 0);
    }
  }
});

test("absent, non-object, non-record or inherited-only mask states are unchanged", () => {
  for (const state of [undefined, null, false, 0, "photos", [], new Date(0), new Map(), new Set(), {},
    { key: "normal", scroll: 100 }, Object.create({ __tempLocation: { pathname: "/photos" }, __tempKey: "inherited" })]) {
    const { window, calls } = browser(stagingRoot, state);
    assert.equal(prepareR5OriginalEntry({ root: stagingRoot }, window), false);
    assert.equal(window.history.state, state);
    assert.equal(calls.length, 0);
  }
});

test("either own mask key is removed even when its value is empty, without requiring the other", () => {
  for (const [key, value] of [["__tempLocation", undefined], ["__tempKey", null]]) {
    const state = Object.assign(Object.create(null), { key: "entry", language: "th", [key]: value });
    const { window, calls } = browser(stagingRoot, state);
    assert.equal(prepareR5OriginalEntry({ root: stagingRoot }, window), true);
    assert.deepEqual(window.history.state, { key: "entry", language: "th" });
    assert.equal(Object.hasOwn(window.history.state, key), false);
    assert.equal(Object.hasOwn(state, key), true);
    assert.equal(calls.length, 1);
  }
});
