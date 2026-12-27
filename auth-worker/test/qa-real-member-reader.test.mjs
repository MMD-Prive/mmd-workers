import assert from "node:assert/strict";
import {test} from "node:test";
import worker from "../src/qa-real-member-reader.mjs";

test("existing QA caller receives only the unique approved match", async t => {
  const qaSubject = "U" + "a".repeat(32);
  const recordSubject = "U" + "b".repeat(32);
  const memberId = "synthetic-member";
  const readerSecret = "r".repeat(32);
  const env = {QA_REAL_MEMBER_READER_SECRET: readerSecret,
    QA_REAL_MEMBER_LINK: JSON.stringify({qaSubject, recordSubject, memberId}),
    AIRTABLE_API_KEY: "test-only", AIRTABLE_BASE_ID: "app_test",
    AIRTABLE_TABLE_MEMBERS: "Members", AIRTABLE_MEMBERS_LINE_USER_ID_FIELD: "line_id"};
  let rows;
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    assert.equal(init.method ?? "GET", "GET");
    const url = new URL(input);
    assert.equal(url.searchParams.get("maxRecords"), "2");
    assert.ok(url.searchParams.get("filterByFormula").includes(recordSubject));
    reads++;
    return Response.json({records:rows.map(id => ({fields:{member_id:id}}))});
  });
  for (const [subject, members, expected] of [
    [qaSubject,[memberId],200], [qaSubject,[],403], [qaSubject,[memberId, memberId],409],
    [qaSubject,["another"],403], [recordSubject,[memberId],403],
  ]) {
    rows = members;
    const response = await worker.fetch(new Request("https://auth.internal/__internal/qa-member-match", {method:"POST",
      headers:{"content-type":"application/json","x-mmd-qa-reader-secret":readerSecret},
      body:JSON.stringify({lineSubject:subject})}),env);
    assert.equal(response.status,expected);
    assert.deepEqual(await response.json(),{confirmed:expected===200});
  }
  assert.equal((await worker.fetch(new Request("https://auth.internal/v1/admin/access/grant",{method:"POST"}),env)).status,404);
  assert.equal(reads,4);
});

test("SĪGIL profile read passes a member with no SĪGIL package through as state none", async t => {
  const qaSubject = "U" + "c".repeat(32);
  const recordSubject = "U" + "d".repeat(32);
  const memberId = "synthetic-member";
  const readerSecret = "s".repeat(32);
  const env = {QA_REAL_MEMBER_READER_SECRET: readerSecret, QA_SIGIL_PACKAGE_READ_ENABLED: "true",
    QA_REAL_MEMBER_LINK: JSON.stringify({qaSubject, recordSubject, memberId}),
    AIRTABLE_API_KEY: "test-only", AIRTABLE_BASE_ID: "app_test", AIRTABLE_TABLE_MEMBERS: "Members",
    AIRTABLE_MEMBERS_LINE_USER_ID_FIELD: "line_id", AIRTABLE_TABLE_MEMBER_PACKAGES: "member_packages",
    AIRTABLE_MEMBER_PACKAGES_MEMBER_ID_FIELD: "member_id"};
  let packages;
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    if (url.pathname.endsWith("/Members")) return Response.json({records:[{fields:{member_id:memberId}}]});
    assert.ok(url.pathname.endsWith("/member_packages"));
    return Response.json({records:packages});
  });
  const read = (subject = qaSubject) => worker.fetch(new Request("https://auth.internal/__internal/qa-sigil-profile", {method:"POST",
    headers:{"content-type":"application/json","x-mmd-qa-reader-secret":readerSecret},
    body:JSON.stringify({lineSubject:subject})}), env);
  packages = [];
  let response = await read();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {world:{state:"none",tier:null,expiresAt:null}, memberId});
  const fixtureEnd = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  env.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = fixtureEnd;
  assert.deepEqual(await (await read()).json(), {world:{state:"active",tier:"Premium",expiresAt:fixtureEnd}, memberId, simulated:true});
  assert.equal((await read(recordSubject)).status, 403);
  env.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = "2000-01-01";
  assert.equal((await (await read()).json()).world.state, "none");
  env.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = fixtureEnd;
  packages = [{fields:{package_code:"premium",status:"active",end_date:"2099-01-31"}}];
  response = await read();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {world:{state:"active",tier:"Premium",expiresAt:"2099-01-31"}, memberId});
  packages = [{fields:{package_code:"premium",status:"cancelled",end_date:"2099-01-31"}}];
  assert.equal((await read()).status, 403);
});
