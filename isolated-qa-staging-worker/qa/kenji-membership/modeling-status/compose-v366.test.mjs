import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { checkpoint, compose } from './compose-v366.mjs';

test('refuse unreviewed exports', () => {
  assert.throws(() => compose({}), /Missing QA module/);
  assert.throws(() => compose({'staging-access.mjs':'unknown'}), /Unexpected QA source/);
});

const ids = {
  "tblxfag3R3ZXbLaco": {
    "qa_client": "fldK5m0nZ03RNVlXw",
    "qa_member_record": "fldszqfewYesxVuDQ",
    "tier": "fldo4jgZPEeaz2WJx",
    "environment": "fldAbvwB4RywHh9pM"
  },
  "tblC12ahgnwC0nmhv": {
    "idempotency_key": "fldeEczcfa8dVgCXn",
    "qa_client": "fld3F47Wo0h2oSrUs",
    "qa_member_record": "fldJz0XmESF8ZDvfd",
    "environment": "fldgOuyU22IF7mJLI",
    "source": "fldjui2dJjnCXV9WU",
    "transaction_status": "fldF2SYKl7wvWruNm",
    "points": "fld2Oug88Ahcs1Th1",
    "pending_points": "fldWWyvkMvYcIHadB",
    "expired_points": "fldUe19TeQPb5BhyY",
    "remainder_after_thb": "fldoVjU6l8KATIcRh"
  }
};
const links = [['a','qa-private-line-fixture'], ['b','qa-private-line-second-fixture']];
for (const standard of [true,false]) for (const byId of [true,false]) {
  const tier = standard ? 'Standard' : 'Premium';
  for (const scenario of ['ok','wrong member','wrong client','duplicate','redirect','mismatch',
    'wrong owner','missing','tier','pending','expired','source','carry','conflict','wrong base','offset']) {
    test([tier,byId?'ids':'names',scenario].join(' '), async () => {
      const [subject, alias] = links[standard ? 0 : 1];
      const access = {subject,standard,qaDirectoryRecord:'rec00000000000000',
        qaPayment:{accountKey:subject,stage:'membership'},accountKey:subject};
      const summary = {confirmedBalance:standard?133:26,pendingBalance:standard?30:0,
        expiredBalance:standard?15:0,carryThb:standard?4:50};
      const fields = {qa_member_record:access.qaDirectoryRecord,qa_client:alias,environment:'staging',
        tier,transaction_status:'checkpoint',source:'qa_journal_v359',idempotency_key:'qa-opening-v1:'+alias,
        points:summary.confirmedBalance,pending_points:summary.pendingBalance,
        expired_points:summary.expiredBalance,remainder_after_thb:summary.carryThb};
      if (scenario==='wrong member') fields.qa_member_record='other';
      if (scenario==='wrong client') fields.qa_client='other';
      if (scenario==='wrong owner') access.qaPayment.accountKey='other';
      if (scenario==='missing') delete fields.points;
      if (scenario==='tier') fields.tier='wrong';
      if (scenario==='source') fields.source='other';
      if (scenario==='mismatch') fields.points++;
      if (scenario==='pending') fields.pending_points++;
      if (scenario==='expired') fields.expired_points++;
      if (scenario==='carry') fields.remainder_after_thb++;
      const calls = [];
      const fetch = async (url, options) => {
        assert.equal(url.origin,'https://api.airtable.com');
        assert.ok(url.pathname.startsWith('/v0/appTHAbI1W34FPxUg/'));
        assert.equal(options.method,'GET');
        assert.equal(options.redirect,'manual');
        assert.equal(url.searchParams.get('filterByFormula'),"{qa_client}='"+alias+"'");
        assert.equal(url.searchParams.get('returnFieldsByFieldId'),'true');
        const table = url.pathname.split('/').pop();
        calls.push(table);
        const row = Object.fromEntries(Object.entries(ids[table]).map(([k,id])=>[byId?id:k,fields[k]]));
        if (scenario==='conflict') row[byId?'qa_client':ids[table].qa_client]='other';
        const records = [{fields:row}];
        if (scenario==='duplicate') records.push({fields:row});
        return {ok:scenario!=='redirect',status:scenario==='redirect'?302:200,
          json:async()=>({records,offset:scenario==='offset'?'more':undefined})};
      };
      const read = runInNewContext(checkpoint+'\nreconciledPoints', {
        URL,fetch,qaCustomerLinks:()=>links,points:async()=>({summary}),
        valid:condition=>assert.ok(condition)
      });
      const run = () => read(scenario==='wrong base'?{AIRTABLE_BASE_ID:'other'}:{},access);
      if (scenario==='ok') assert.equal((await run()).summary,summary);
      else if (scenario==='redirect') await assert.rejects(run,/QA_HTTP_302/);
      else await assert.rejects(run);
      assert.deepEqual(calls,['wrong base','wrong owner'].includes(scenario)?[]:Object.keys(ids));
    });
  }
}
