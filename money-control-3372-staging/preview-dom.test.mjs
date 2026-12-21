import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import vm from "node:vm";
import test from "node:test";
import adapter from "./.build/adapter.mjs";
import fixtures from "./.build/fixtures.mjs";
import { cases } from "./fixtures.mjs";
import { ORIGIN } from "./origin.mjs";

// DOM doubles follow the existing Money Control UI test harness.
class Element {
  children = [];
  dataset = {};
  value = "";
  text = "";
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(""); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this.text = ""; }
  addEventListener() {}
}
class Option extends Element {
  constructor(label, value) { super(); this.textContent = label; this.value = value; }
}

test("Money Control renders the customer name and membership text for six fixtures", async () => {
  const env = {
    ADMIN_LOGIN_CREDENTIAL: "local-fixture-owner-code",
    ADMIN_SESSION_SECRET: "local-fixture-only-session-secret-3372",
    AIRTABLE_HTTP: fixtures,
  };
  const page = "/internal/admin/payments";
  const login = await adapter.fetch(new Request(ORIGIN + "/internal/admin/login/session", {
    method:"POST", headers:{Origin:ORIGIN},
    body:new URLSearchParams({action:"owner_login", next:page, credential:env.ADMIN_LOGIN_CREDENTIAL}),
  }), env);
  assert.equal(login.status, 303);
  const Cookie = login.headers.get("Set-Cookie").split(";")[0];
  for (const row of cases) {
    const url = ORIGIN + page + "?proof_id=" + row.id;
    const response = await adapter.fetch(new Request(url, {headers:{Cookie}}),env);
    const script = (await response.text()).match(/<script>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(script);
    const elements = new Map();
    const document = {
      createElement: () => new Element(),
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
      },
    };
    vm.runInNewContext(script, {
      document, Option, URL, URLSearchParams, location: { href:url, origin:ORIGIN },
      addEventListener() {},
      fetch: (input, init) => {
        const target = new URL(String(input), url);
        assert.equal(target.origin, ORIGIN);
        return adapter.fetch(new Request(target, {...init, headers:{...init?.headers,Cookie}}),env);
      },
    });
    for (let retry = 0; retry < 80 && !elements.has("detail-title"); retry++) await delay(10);
    const name = row.name ?? (row.state === "conflict" ? "ข้อมูลลูกค้าขัดกัน" : "ยังไม่ผูกลูกค้า");
    assert.ok(elements.has("detail-title"), JSON.stringify([...elements].map(([id,el])=>[id,el.textContent])));

    assert.equal(elements.get("detail-title").textContent.replace(/\s+/g,' '), name+' · 2,999.00 บาท', row.id);
    assert.ok(elements.get("q-list").textContent.includes(name), row.id);
    const detail = elements.get("detail-grid").textContent;
    assert.match(detail, /สถานะสมาชิก/);
    assert.ok(detail.includes(row.status ?? "ยังยืนยันสถานะไม่ได้"), row.id);
  }
});
