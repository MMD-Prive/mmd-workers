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
