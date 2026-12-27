import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedMediaLanes,mediaVisible} from './src/model-media-access.mjs';
const env={AIRTABLE_BASE_ID:'mock',AIRTABLE_API_KEY:'mock'};
const id='rec00000000000000';
const row=(type,links=[id],status='approved')=>({fields:{
  fld3KMefCywUTNIoQ:type,fldBPLNmVfbfjsNeN:links,fldInXMklAz53CiCq:'accepted',
  fldHk2h9Rf6g5UlZw:status,public_job_preference:true
}});
for(const lanes of [[],['public_model'],['private_model'],['public_model','private_model']]){
  test('approved canonical links '+JSON.stringify(lanes),async()=>{
    const got=await approvedMediaLanes(env,id,async url=>{
      const page=new URL(url).searchParams.get('offset');
      return Response.json(page?{records:lanes.map(l=>row(l))}:{records:[
        row('private_model',[id,'other']),row('public_model',['other']),row('private_model',[id],'pending'),
        row('unknown')],offset:'second'});
    });
    assert.deepEqual(got,lanes);
    assert.equal(mediaVisible({media_type:'private_gallery'},got,{self_managed:false}),lanes.includes('private_model'));
    assert.equal(mediaVisible({media_type:'public_gallery'},got,{self_managed:true}),lanes.includes('public_model'));
    assert.equal(mediaVisible({media_type:'unknown'},got,{self_managed:false}),false);
  });
}
test('never grant on review failure',async()=>{
  await assert.rejects(approvedMediaLanes(env,id,async()=>new Response(null,{status:503})));
});
