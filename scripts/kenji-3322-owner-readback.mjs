import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {createKillSwitchReadback} from './kenji-3322-upload-evidence.mjs';

const pins=JSON.parse(readFileSync(new URL('./kenji-3322-upload-manifest.json',import.meta.url)));
const categories=new Map([
  ['missing kill switch row','row_missing'],
  ['ambiguous latest kill switch row','row_ambiguous'],
  ['invalid kill switch row','row_invalid'],
]);
export async function diagnose(token,request=fetch){
  if(!token?.trim()) return {result:'credential_missing'};
  let status;
  try{
    const read=createKillSwitchReadback(token,async(...args)=>{
      const r=await request(...args);status=r.status;return r;
    });
    const row=await read();
    return {result:row.enabled===false&&row.version===5?'inactive_v5':'state_or_version_mismatch',
      enabled:row.enabled,version:row.version};
  }catch(e){
    return {result:status===401||status===403?'credential_rejected':categories.get(e.message)??'source_unavailable'};
  }
}
async function main(){
  const e=process.env;
  if(e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.GITHUB_REF!=='refs/heads/main'||
    e.GITHUB_ACTOR!=='mmdprive'||e.GITHUB_RUN_ATTEMPT!=='1'||! /^[a-f0-9]{40}$/.test(e.GITHUB_SHA??''))
    throw Error('reviewed dispatch required');
  const result=await diagnose(e.AIRTABLE_API_KEY);
  // Version IDs identify expected pins only; this probe does not read Cloudflare.
  const receipt={...result,checked_at:new Date().toISOString(),workflow_sha:e.GITHUB_SHA,
    expected_kenji_version:pins.baseline_version,expected_admin_version:pins.kill_switch_readback.admin_version};
  writeFileSync(join(e.RUNNER_TEMP,'kenji-3322-owner-readback.json'),JSON.stringify(receipt,null,2),{mode:0o600});
  console.log(result.result);
  if(result.result!=='inactive_v5')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Owner readback stopped');process.exitCode=1;});
