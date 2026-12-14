import test from "node:test";
import assert from "node:assert/strict";
import { createJobRecord } from "../src/public-job-board-v2.js";
import { validateBriefAmendment } from "../src/job-board-brief-edit.js";
import { handleBroadcastOwnerBridge } from "../src/broadcast-owner-store.js";

const jobId = "JOB-20261214-4B0C9E512589";
const owner = "a".repeat(64);
const key = "public-job-board/v2/jobs/" + jobId + ".json";
const safe = (value, max) => String(value).trim().slice(0,max).replace(/https?:\/\/\S+/gi,"").replace(/\b\d{8,}\b/g,"").trim();
function inputJob() {
  const job = createJobRecord({id:jobId,brief:"ต้นฉบับของงาน",status:"published",title:"งานเดิม",world:"public",listing_kind:"job",
    application_entry_mode:"my_model",date:"18 ธ.ค. 2569",time:"20:00",area:"สาทร",compensation:"3,500",
    media_requirements:{count:8},owner_note:"โน้ตภายใน"},new Date("2026-12-14T12:00:00Z"));
  job.short_code="4B0C9E512589";
  return job;
}
class Bucket {
  rows=new Map(); serial=0; failOnce=false;
  async get(k) {
    const r=this.rows.get(k);return r?{etag:r.etag,httpMetadata:{contentType:"application/json"},customMetadata:{schema:"mmd_public_job_board_v2.job"},
      text:async()=>r.body}:null;
  }
  async put(k,v,opt={}) {
    const previous=this.rows.get(k);
    if(this.failOnce){this.failOnce=false;return null}
    if(opt.onlyIf?.etagMatches && previous?.etag!==opt.onlyIf.etagMatches)return null;
    if(opt.onlyIf?.etagDoesNotMatch==="*"&&previous)return null;
    const etag="etag-"+(++this.serial);this.rows.set(k,{etag,body:String(v)});return{etag};
  }
  read(){return JSON.parse(this.rows.get(key).body)}
}
async function fixture(){
  const b=new Bucket();await b.put(key,JSON.stringify(inputJob()));
  const env={PUBLIC_ACCESS_EVIDENCE:b};
  const api={jobKey:id=>"public-job-board/v2/jobs/"+id+".json",sanitizePublicText:safe,
    ownerJobView:job=>({...structuredClone(job),broadcast_url:"https://mmdbkk.com/j/4B0C9E512589"}),
    applyOwnerConfirmedJobCorrections:job=>job};
  const update=(expected_updated_at,fields,other={})=>handleBroadcastOwnerBridge(new Request(
    "https://public-job-board.internal/__internal/job-board/jobs/"+jobId+"/brief",{
      method:"POST",headers:{"content-type":"application/json","x-mmd-owner-scope":owner},
      body:JSON.stringify({expected_updated_at,reviewed_public_copy:true,fields,...other}),
    }),env,api);
  return{b,update};
}
test("owner can revise the same job brief repeatedly without changing the source, URL, identity or entry path",async()=>{
  const f=await fixture(),original=f.b.read();
  const first=await f.update(original.updated_at,{title:"งานปรับครั้งที่ 1",listing_description:"รายละเอียดใหม่",date:"ศุกร์ 18 ธ.ค. 2569",compensation:"4,000"});
  assert.equal(first.status,200);const one=await first.json();assert.equal(one.job.public.title,"งานปรับครั้งที่ 1");
  assert.equal(one.job.public.brief_revision,2);
  assert.equal(one.job.broadcast_url,"https://mmdbkk.com/j/4B0C9E512589");
  assert.equal(one.job.public.application_entry_mode,"my_model");
  assert.equal(one.job.protected.source_brief,original.protected.source_brief);
  const second=await f.update(one.job.updated_at,{area:"บางรัก",venue_name:"แจ้งภายหลัง",media_count:6,customer_count:3,owner_note:"บรีฟภายในฉบับปรับ"});
  assert.equal(second.status,200);const two=await second.json();
  assert.equal(two.job.public.media_requirements.count,6);
  assert.equal(two.job.protected.owner_note,"บรีฟภายในฉบับปรับ");
  assert.equal(two.job.public.brief_revision,3);
  assert.deepEqual(two.job.protected.brief_history.map(r=>r.changed_fields),[
    ["title","listing_description","date","compensation"],["area","venue_name","media_count","customer_count","owner_note"]]);
  for(const field of ["id","short_code","status","broadcast_operation","controls"])
    assert.deepEqual(f.b.read()[field],original[field]);
  assert.equal(f.b.read().public.world,original.public.world);
  assert.equal(f.b.read().public.confidentiality,original.public.confidentiality);
});
test("stale two-tab changes fail, unchanged replay cannot overwrite the newest job",async()=>{
  const f=await fixture(),prior=f.b.read();
  const first=await f.update(prior.updated_at,{title:"เปลี่ยนเวอร์ชันแรก"});assert.equal(first.status,200);
  const stale=await f.update(prior.updated_at,{title:"คนละแท็บ"});assert.equal(stale.status,409);
  assert.equal((await stale.json()).error,"job_brief_conflict");
  const replay=await f.update(prior.updated_at,{title:"เปลี่ยนเวอร์ชันแรก"});assert.equal(replay.status,200);
  assert.equal((await replay.json()).unchanged,true);
  assert.equal(f.b.read().public.title,"เปลี่ยนเวอร์ชันแรก");
  assert.equal(f.b.read().protected.brief_history.length,1);
});
test("unreviewed, arbitrary fields, private contact and identity changes are rejected",async()=>{
  const f=await fixture(),job=f.b.read();
  for(const fields of [{world:"private"},{status:"closed"},{application_entry_mode:"direct"},{confidentiality:true},
    {listing_description:"โทร 0812345678"},{safe_customer_description:"https://example.com/contact"},{customer_count:0},
    {media_count:12},{title:""},{owner_note:"x".repeat(1201)}]){
    const res=await f.update(job.updated_at,fields);assert.equal(res.status,400,JSON.stringify(fields));}
  const unreviewed=await f.update(job.updated_at,{title:"changed"},{reviewed_public_copy:false});
  assert.equal(unreviewed.status,400);
  assert.deepEqual(f.b.read(),job);
});
test("real R2 etag collision cannot lose the winner",async()=>{
  const f=await fixture(),old=f.b.read();
  f.b.failOnce=true;
  const collision=await f.update(old.updated_at,{title:"พยายามเขียน"});
  assert.equal(collision.status,409);
  assert.equal(f.b.read().public.title,old.public.title);
  const next=await f.update(old.updated_at,{title:"เขียนใหม่"});
  assert.equal(next.status,200);
  assert.equal(f.b.read().public.title,"เขียนใหม่");
});
