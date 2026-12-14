import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../../mmd-job-board-runtime-monitor/src/index.mjs';

test('runtime monitor aggregates only the four named producers and normalizes unknown fields',()=>{
 const fixture={scriptName:'public-access-worker',outcome:'ok',event:{request:{url:'https://example.invalid/?token=PRIVATE_TOKEN',headers:{authorization:'PRIVATE_HEADER'},body:'PRIVATE_BODY'},response:{status:200}},logs:[{level:'log',message:['PRIVATE_LOG']}],exceptions:[]};
 const rows=summarize([fixture,fixture,{...fixture,event:{request:fixture.event.request,response:{status:503}},exceptions:[{message:'PRIVATE_EXCEPTION',stack:'PRIVATE_STACK'}],logs:[{level:'error',message:['PRIVATE_ERROR']}]},{...fixture,scriptName:'admin-worker',outcome:'PRIVATE_UNKNOWN',event:{response:{status:'PRIVATE_STATUS'}}},{...fixture,scriptName:'unrelated-worker'}]);
 assert.equal(rows.length,3);
 assert.deepEqual(rows[0],{schema:'mmd_job_board_runtime_v1',producer:'public-access-worker',outcome:'ok',http_status:200,kind:'fetch',invocations:2,exceptions:0,error_logs:0,runtime_errors:0});
 assert.equal(rows[1].http_status,503);assert.equal(rows[1].exceptions,1);assert.equal(rows[1].error_logs,1);assert.equal(rows[1].runtime_errors,1);
 assert.equal(rows[2].outcome,'unknown');assert.equal(rows[2].http_status,null);
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_|https:|authorization|unrelated-worker/);
});
test('scheduled failures and HTTP client rejections stay distinct from server failures',()=>{
 const rows=summarize([{scriptName:'partner-shortlist-worker',outcome:'exception',event:{scheduledTime:1,cron:'* * * * *'}},{scriptName:'immigrate-worker',outcome:'ok',event:{request:{},response:{status:403}}}]);
 assert.equal(rows[0].kind,'scheduled');assert.equal(rows[0].runtime_errors,1);
 assert.equal(rows[1].http_status,403);assert.equal(rows[1].runtime_errors,0);
});
