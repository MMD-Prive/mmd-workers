import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { projectJobs, handleAdminDashboardJobsRequest } from './src/admin-dashboard-jobs.js';
import { adminModelSchedulePanel } from './src/admin-model-schedule-panel.js';

const model = 'rec12345678901234';
const records = [
  {id:'recJobFixture001',fields:{session_id:'sess_fixture1',job_id:'JOB-ONE',model_name:'Fixture Model',job_date:'2026-12-20',start_time:'2026-12-20T12:30:00Z',end_time:'2026-12-20T14:30:00Z'}},
  {id:'recJobFixture002',fields:{session_id:'sess_fixture2',job_id:'JOB-TWO',model_name:'Fixture Model',job_date:'2026-12-21',start_time:'2026-12-21T08:00:00Z',end_time:'2026-12-21T10:00:00Z'}},
];
test('Admin sees separate jobs with same canonical cover and distinct start and end times', async()=>{
  const now=new Date('2026-12-19T18:00:00Z');
  let extra=Object.fromEntries(records.map(x=>[x.id,{fldrXQAyOMPCvbOaY:[model]}]));
  const rows=projectJobs(records,now,extra);
  assert.deepEqual(rows.map(x=>[x.job_id,x.time_only,x.end_time_only,x.model_cover_href]),[
    ['JOB-ONE','19:30','21:30','/v1/admin/booking-models/'+model+'/drive-cover'],
    ['JOB-TWO','15:00','17:00','/v1/admin/booking-models/'+model+'/drive-cover'],
  ]);
  assert.equal(projectJobs(records,now,{}).every(x=>x.model_cover_href===null),true);
  extra[records[0].id].fldrXQAyOMPCvbOaY=[model,'rec11111111111111'];
  assert.equal(projectJobs(records,now,extra)[0].model_cover_href,null);
  const denied=await handleAdminDashboardJobsRequest(new Request('https://mmdbkk.com/v1/admin/dashboard?view=jobs'),{},null);
  assert.equal(denied.status,401);
});

test('Admin panel uses authenticated jobs read and only permits its same-origin Admin cover path',()=>{
  const html=adminModelSchedulePanel();
  const js=html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(()=>new vm.Script(js));
  const cover=js.match(/function coverPath\(value\)\{[^\n]+\}/)[0];
  const accepts=vm.runInNewContext('('+cover+')');
  let link='/v1/admin/booking-models/'+model+'/drive-cover';
  assert.equal(accepts(link),link);
  assert.equal(accepts('https://evil.example'+link),'');
  assert.equal(accepts(link+'?outside=true'),'');
  assert.match(js,/credentials:'same-origin',cache:'no-store'/);
  assert.match(js,/pic.referrerPolicy='no-referrer'/);
});
