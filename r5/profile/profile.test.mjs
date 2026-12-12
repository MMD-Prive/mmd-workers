import {sampleThumbnail} from './thumbnails.mjs';
import {fixture,root} from '../fixture.mjs';
import {makePreview,path} from './mock.mjs';
import {customerGroup,customerCard,groups} from './policy.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const setup=(tier='premium',approve=true)=>fixture('sigil',{approve,previewFactory:data=>makePreview(data,tier)});
const save=(f,body,headers={})=>f.call(path+'?lang=th',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...headers},body});
const client=(tier,earnedTotal,completedServices)=>({verifiedMember:true,tier,earnedTotal,completedServices,baseAccess:true,hidden:false,modelId:'model_B'});

test('service history and lifetime points use inclusive ceilings 20 and 50',()=>{
 for (const [count,total,expected] of [[0,0,'first'],[0,20,'first'],[0,20.01,null],[0,50,null],[1,0,'returning'],[2,50,'returning'],[1,50.01,null],[undefined,5,null],[-1,5,null]]){
   assert.equal(customerGroup({...client('member',total,count),spendablePoints:900}),expected);
 }
});
test('50 Premium, 120 VIP alone, 250 inclusive and exclusive Blackcard independently verified',()=>{
 for(const [tier,total,value] of [['premium',49,null],['premium',50,'premium'],['premium',119.99,'premium'],['premium',120,null],
      ['vip',119,null],['vip',120,'vip'],['vip',250,'vip'],['vip',251,null],['unknown',120,null]]){
    assert.equal(customerGroup(client(tier,total,1)),value);
 }
 for(const t of [undefined,-1,120,'vip',NaN]){
   assert.equal(customerGroup(client('blackcard',t)),null);
   assert.equal(customerGroup({...client('blackcard',t),exclusive:true}),'blackcard');
 }
 for(const bad of [null,undefined,-1,'120',NaN,Infinity]){
   assert.equal(customerGroup({...client('vip',bad),balance:120}),null);
 }
});
test('verified owner required even with no job, missing queue or remapped identity stops the view and save',async()=>{
 const pending=await setup('premium',false);
 assert.equal((await pending.call(path)).status,403);
 assert.equal((await save(pending,'main=demo_ask&revision=0&group=first')).status,403);
 assert.deepEqual(pending.counts,{public:0,private:0,tables:0});
 const f=await setup();
 delete f.env.VERIFY_FOLD_QA_IDENTITY;
 assert.equal((await f.call(path)).status,503);
 const h=await setup();
 assert.equal((await h.call(path,{headers:{Cookie:'bad'}})).status,401);
 h.identity.modelId='other';
 assert.equal((await save(h,'main=demo_ask&revision=0&group=vip')).status,403);
 assert.equal(h.preview.entry.revision,0);
 const base=await fixture('public');
 assert.equal((await base.call(path)).status,404);
 assert.equal((await save(base,'main=demo_opening')).status,404);
 const empty=await fixture('public',{previewFactory:makePreview});
 empty.db.jobs=[];
 assert.match(await (await empty.call(root)).text(),/fold\/profile/);
 assert.equal((await empty.call(path)).status,200);
});
for(const tier of ['premium','gws','ems']){
 test(tier+' selects multiple customer groups, one approved photo, and preserves selection on reload',async()=>{
   const f=await setup(tier);
   const res=await save(f,'revision=0&main=demo_ask&group=first&group=vip');
   assert.equal(res.status,303);
   const html=await (await f.call(res.headers.get('Location'))).text();
   assert.equal((html.match(/name="main" value="[^"]+" checked/g)||[]).length,1);
   assert.equal((html.match(/name="group" value="[^"]+" checked/g)||[]).length,2);
   const example=html.match(/data-customer-card><img src="([^"]+)"/)?.[1];
   assert.ok(example && example===sampleThumbnail('ask','sigil'));
   const model=f.preview.entry;
   assert.deepEqual(customerCard(model,client('member',20,0)),{photo:'demo_ask'});
   assert.deepEqual(customerCard(model,client('vip',120)),{photo:'demo_ask'});
   assert.equal(customerCard(model,client('member',20,1)),null);
   assert.equal(customerCard(model,client('premium',75)),null);
   assert.equal((await save(f,'revision=0&main=demo_dash&group=first')).status,409);
   assert.equal(model.main,'demo_ask');
   assert.equal((await save(f,'revision=1&main=demo_dash&'+groups.map(x=>'group='+x).join('&'))).status,303);
   assert.deepEqual(customerCard(model,{...client('blackcard'),exclusive:true}),{photo:'demo_dash'});
   assert.equal(customerCard(model,client('blackcard',200)),null);
 });
}
test('Standard can change main only, even with previous service',async()=>{
 const f=await setup('standard');f.preview.entry.completedServices=8;
 assert.doesNotMatch(await (await f.call(path+'?tier=premium')).text(),/name="group"|data-audience/);
 assert.equal((await save(f,'revision=0&main=demo_ask&group=vip')).status,403);
 assert.equal((await save(f,'revision=0&main=demo_opening')).status,303);
 assert.equal(f.preview.entry.main,'demo_opening');
 assert.equal(customerCard(f.preview.entry,{...client('member',15,1),baseAccess:false}),null);
});
test('hidden, suspended, ineligible or wrong customer never receives a photo, no automatic replacement',async()=>{
 const f=await setup(),entry=f.preview.entry;
 for(const bad of [{verifiedMember:false},{baseAccess:false},{hidden:true},{hidden:undefined},{modelId:'other'}])
   assert.equal(customerCard(entry,{...client('vip',120),...bad}),null);
 assert.equal(customerCard({...entry,active:false},client('vip',120)),null);
 entry.media[0].review_status='rejected';
 assert.equal(customerCard(entry,client('vip',120)),null);
});
test('reject non-owner, private, duplicate, missing, unreviewed and ambiguous selections atomically',async()=>{
 const f=await setup(),entry=f.preview.entry;
 const post=body=>save(f,'revision=0&group=vip&'+body);
 for(const change of [{model_id:'other'},{review_status:'pending'},{kind:'clip'},{scope:'private'},{media_type:'private_photo'},{self_managed:false},{can_request_main:false}]){
   const other={...entry.media[1],media_id:'bad',...change};
   entry.media.push(other);
   assert.equal((await post('main=bad')).status,422);
   entry.media.pop();
 }
 entry.media.push(entry.media[1]);
 for(const s of ['','main=demo_opening','main=demo_ask&main=demo_dash','main=demo_ask&group=vip','main=demo_ask&group=any']){
   assert.equal((await post(s)).status,422);
 }
 assert.equal((await save(f,'revision=0&main=demo_ask')).status,422);
 assert.equal((await post('main=demo_ask&earnedTotal=0')).status,400);
 assert.equal((await save(f,'revision=0&main=demo_ask&group=vip',{Origin:'https://not-local.invalid'})).status,403);
 assert.equal(entry.main,'demo_dash');assert.equal(entry.revision,0);
});
