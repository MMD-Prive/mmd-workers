import assert from "node:assert/strict";
import test from "node:test";
import { withRequestReads } from "./airtable-request-reads.mjs";

const url = "https://api.airtable.com/v0/app/Members?filterByFormula=x";
const init = { headers: { authorization: "Bearer a" } };
function setup(answer) {
  const sent = [];
  const base = { NAME: "kept", AIRTABLE_HTTP: { async fetch(request) { sent.push(request.method); return answer(sent.length, request); } } };
  return { sent, base, env: withRequestReads(base) };
}
const row = n => Response.json({ records: [n] });
const read = async (env, target = url, options = init) => (await env.AIRTABLE_HTTP.fetch(new Request(target, options))).json();

test("the same read is asked once, in turn or at the same time", async () => {
  const { env, sent } = setup(row);
  assert.deepEqual(await Promise.all([read(env), read(env)]), [{ records: [1] }, { records: [1] }]);
  assert.deepEqual(await read(env), { records: [1] });
  assert.equal(sent.length, 1);
  assert.equal(env.NAME, "kept");
});

test("another request, another question or another key is never answered from it", async () => {
  const { env, base, sent } = setup(row);
  await read(env);
  assert.deepEqual(await read(withRequestReads(base)), { records: [2] });
  assert.deepEqual(await read(env, url + "y"), { records: [3] });
  assert.deepEqual(await read(env, url, { headers: { authorization: "Bearer b" } }), { records: [4] });
  assert.equal(sent.length, 4);
});

test("a write makes the next read fresh, also for a read that overlapped it", async () => {
  const { env } = setup(row);
  await read(env);
  const write = env.AIRTABLE_HTTP.fetch(new Request(url, { method: "POST", body: "{}" }));
  await read(env);
  await write;
  assert.deepEqual(await read(env), { records: [4] });
});

test("a refused or broken read is asked again", async () => {
  const { env, sent } = setup(n => {
    if (n === 1) return Response.json({ error: "busy" }, { status: 429, headers: { "retry-after": "1" } });
    if (n === 2) throw new Error("cut off");
    return row(n);
  });
  const refused = await env.AIRTABLE_HTTP.fetch(new Request(url, init));
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get("retry-after"), "1");
  await assert.rejects(read(env), /cut off/);
  assert.deepEqual(await read(env), { records: [3] });
  assert.equal(sent.length, 3);
});

test("the next read can be asked together with the first one, once, and its failure harms nothing", async () => {
  const other = url + "z";
  const { base, sent } = setup((n, request) => { if (request.url === other && n === 2) throw new Error("cut off"); return row(n); });
  let asked = 0;
  const env = withRequestReads(base, reads => { asked += 1; return read(reads, other); });
  assert.equal(asked, 0);
  await read(env);
  assert.deepEqual(await read(env, other), { records: [3] });
  const good = setup(row);
  const again = withRequestReads(good.base, reads => read(reads, other));
  await read(again);
  assert.deepEqual(await read(again, other), { records: [2] });
  assert.deepEqual([asked, sent.length, good.sent.length], [1, 3, 2]);
});
