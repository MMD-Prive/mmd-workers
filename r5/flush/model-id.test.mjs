import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lab} from './lab.mjs';
import {path} from '../profile/mock.mjs';
import {memberPage} from './member-page.mjs';
import {thumbBytes} from '../profile/thumbnails.mjs';
const get=(a,q)=>memberPage(a,'reader',new Request('https://local.invalid/my-mmd/home?'+q));
async function setup(side){
  const a=await lab(side);
  assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  const receipt=await a.receipt();
  const row=a.rows.get('new-model-production/v1/runs/'+receipt.run_id+'.json');
  const run=JSON.parse(row.text);
  const folder=a.record.fields.drive_folder_id;
  const write=()=>{row.text=JSON.stringify(run)};
  return {a,run,folder,write};
}
for(const side of ['public','sigil']){
 test(side+' · exact folder display ID in both profiles and grid, independent of tier, caption, query and language',async()=>{
   const {a,run,folder,write}=await setup(side);
   const display='TarT  QA-05 · ทดสอบ 伍';
   run.main_photo_folder_names[folder]=display;write();
   a.record.fields.working_name='Ignore caption';
   for(const lang of ['th','en','zh']){
     const extra='&lang='+lang+'&model_id=CLIENT&folderName=CLIENT';
     const card=await a.profile();
     assert.equal(card.name,display);
     assert.equal((await a.list())[0].name,display);
     const list=await (await get(a,'view=discovery'+extra)).text();
     const page=await (await get(a,'view=profile&model='+a.id+extra)).text();
     const editor=await (await a.f.call(path+'?lang='+lang)).text();
     for(const html of [list,page,editor]){
       assert.ok(html.includes('>'+display+'<'));
       assert.ok(!html.includes(folder) && !html.includes('Ignore caption') && !html.includes('CLIENT'));
     }
   }
   assert.equal((await a.save('demo_ask',['premium'])).status,303);
   assert.equal((await a.profile()).name,display);
 });
 test(side+' · no label fallback if folder metadata is absent or belongs to another record',async()=>{
   const {a,run,folder,write}=await setup(side);
   for(const names of [null,{}, {[folder]:'   '}, {other:'other model'}, {[folder]:123}]){
     run.main_photo_folder_names=names;write();
     assert.equal((await a.list()).length,0);
     assert.equal(await a.profile(),null);
     assert.equal((await a.image('reader',a.id,'thumbnail')).status,404);
     assert.equal((await a.image()).status,404);
   }
 });
 test(side+' · special characters in names displayed as text, no abbreviation or injected tags',async()=>{
   const {a,run,folder,write}=await setup(side);
   const value='Q'.repeat(240)+' & <img onerror=invalid> "EF"';
   run.main_photo_folder_names[folder]=value;write();
   assert.equal((await a.profile()).name,value);
   for(const request of [get(a,'view=discovery'),get(a,'view=profile&model='+a.id),a.f.call(path)]){
     const html=await (await request).text();
     assert.ok(!html.includes('<img onerror=invalid>'));
     assert.ok(html.includes('Q'.repeat(240))&&html.includes('EF'));
   }
 });
 test(side+' · query cannot switch thumbnail policy and revocation is enforced for either size',async()=>{
   const {a}=await setup(side);
   const q='view=discovery&new_model_photo='+a.id+'&variant=thumbnail&skin=public&side=public&private=0&blur=false';
   const b=await get(a,q);
   const digest=a.profiles.get(a.id).approvals.get(a.entry.main).sha256;
   assert.deepEqual(Buffer.from(await b.arrayBuffer()),thumbBytes(digest,side));
   a.member.hiddenModels=[a.id];
   for(const query of [q,'view=discovery&new_model_photo='+a.id]){
     const denied=await get(a,query);
     assert.equal(denied.status,404);
     assert.equal((await denied.arrayBuffer()).byteLength,0);
   }
 });
}
