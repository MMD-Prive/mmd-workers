import assert from "node:assert/strict";
import test from "node:test";
import { checkHome } from "./home-check.mjs";
import { plainHome, compose, version } from "./compose.mjs";

const pending = { member_resolved: false, pending_identity: true, home_check: "a".repeat(64) };
const verified = { ...pending, member_resolved: true, pending_identity: false };
const ready = { code: 200, payload: { ok: true, data: { member_binding: "b".repeat(64), home_checked: true } } };
const missing = { code: 404, payload: { ok: false, error: { code: "MEMBER_PROFILE_NOT_FOUND" } } };
const ui = (...responses) => {
  const view = {
    lineState: {}, memberState: {}, heading: {}, status: {}, retry: {},
    account: { href: "line-login", textContent: "LINE" }, opened: 0, reads: 0,
    async readProfile(key) {
      view.reads++;
      assert.equal(key, pending.home_check);
      return responses.shift();
    },
    openHome() { view.opened++; },
  };
  return view;
};

test("only plain Home is independent of a pending campaign marker", () => {
  for (const path of ["/my-mmd", "/my-mmd/", "/my-mmd/entry", "/my-mmd/home?lang=th&view=home"]) {
    assert.equal(plainHome(new URL(path, "https://mmdbkk.com")), true, path);
  }
  for (const path of ["/my-mmd/membership", "/my-mmd/?view=membership", "/my-mmd/?view=home&view=home",
    "/my-mmd/?session_id=book", "/my-mmd/?campaign=care", "/my-mmd/?wish_link_token=pending", "/my-mmd/?next=/other"]) {
    assert.equal(plainHome(new URL(path, "https://mmdbkk.com")), false, path);
  }
  assert.throws(() => compose("older", {}), /version changed/);
  assert.throws(() => compose(version, {}), /module drift/);
});

test("a status response by itself never opens Home", async () => {
  for (const start of [undefined, {}, { ...pending, home_check: "" }, { ...pending, member_resolved: true }]) {
    const view = ui(ready);
    await assert.rejects(checkHome(start, view), /Incomplete/);
    assert.equal(view.reads + view.opened, 0);
  }
  for (const data of [{}, { member_binding: "b".repeat(64) }, { home_checked: true },
    { ...ready.payload.data, review_required: true }, { ...ready.payload.data, member_resolved: false }]) {
    const view = ui({ code: 200, payload: { ok: true, data } });
    await checkHome(verified, view);
    assert.equal(view.opened, 0);
  }
});

test("the matched LINE account can continue, including after a pending start", async () => {
  for (const start of [verified, pending]) {
    const view = ui(ready);
    await checkHome(start, view);
    assert.equal(view.opened, 1);
    assert.equal(view.reads, 1);
  }
});

test("review and missing links have distinct actions, with no automatic review submission", async () => {
  for (const [start, profile] of [[{ ...pending, review_required: true }, missing],
    [pending, { ...missing, payload: { ok: false, error: { ...missing.payload.error, review_required: true } } }]]) {
    const view = ui(profile, ready);
    await checkHome(start, view);
    assert.equal(view.opened, 0);
    assert.equal(view.memberState.textContent, "รอตรวจสอบ");
    assert.equal(view.account.hidden, true);
    await Promise.all([view.retry.onclick(), view.retry.onclick()]);
    assert.equal(view.opened, 1);
    assert.equal(view.reads, 2);
  }
  const view = ui(missing, { code: 401 });
  await checkHome(pending, view);
  assert.equal(view.account.href, "/member/liff?intent=status&view=account");
  await view.retry.onclick();
  assert.equal(view.opened, 0);
  assert.equal(view.account.href, "line-login");
  assert.equal(view.retry.hidden, true);
});

test("outage or malformed result is retryable without starting LINE again", async () => {
  for (const profile of [undefined, { code: 503 }, { code: 404 }, { code: 200, payload: { ok: false } }]) {
    const view = ui(profile, ready);
    await checkHome(verified, view);
    assert.equal(view.opened, 0);
    assert.equal(view.memberState.textContent, "อ่านข้อมูลไม่ได้");
    assert.equal(view.account.hidden, true);
    await view.retry.onclick();
    assert.equal(view.opened, 1);
  }
});
