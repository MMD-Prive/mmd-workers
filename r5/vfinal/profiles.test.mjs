import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lab,sampleViewer} from '../flush/lab.mjs';
import {memberPage} from '../flush/member-page.mjs';
import {seed,deposit} from '../qa/seed.mjs';
import {thumbBytes} from '../profile/thumbnails.mjs';
const get=(a,path,client='reader',options={})=>memberPage(a,client,new Request('https://mock.invalid/my-mmd/'+path,options));
const read=(a,client='reader')=>get(a,'?model_profile='+a.id,client);
const media=(a,k,mode='media',client='reader')=>get(a,'profiles/media?id='+a.id+'&item='+k+'&mode='+mode,client);
const action=(a,k,client='reader')=>get(a,'profiles/action?id='+a.id+'&op='+k,client,{method:'POST',headers:{'x-profile-preview':'1'}});
async function setup(side){
 const a=await lab(side);seed(a);
 assert.equal((await read(a)).status,404);
 a.approve(a.owner);
 assert.equal((await read(a)).status,404);
 assert.equal(await a.release(a.owner),200);
 return a;
}
async function deny(res){
 const result=await res;
 assert.equal(result.status,404);assert.equal((await result.arrayBuffer()).byteLength,0);
 assert.match(result.headers.get('cache-control'),/no-store/);
}
for(const side of ['public','sigil']){
 test(side+' · V Final selects the approved r5 main, keeps folder ID, excludes the main from gallery',async()=>{
   const a=await setup(side);
   for(const role of ['opening','ask','dash']){
     assert.equal((await a.save('demo_'+role,['premium'])).status,303);
     const page=await (await read(a)).text();
     assert.ok(page.includes(side==='public'?'NOVA PV':'RAY PN'));
     assert.equal((page.match(/data-curated-flush-photo=/g)||[]).length,1);
     assert(!page.includes('data-item="demo_'+role+'"'));
     assert(!/memberRef|private_original_key|paymentBooking|earnedTotal|file:|\/api\/|customer_discovery/.test(page));
     for(const k of ['demo_ask','demo_dash','demo_opening']){
       if(k===a.entry.main){await deny(media(a,k));continue}
       const thumb=await media(a,k,'thumbnail');
       assert.equal(thumb.status,200);
       const p=a.profiles.get(a.id).approvals.get(k);
       assert.deepEqual(Buffer.from(await thumb.arrayBuffer()),thumbBytes(p.sha256,side));
       assert.equal((await media(a,k)).status,200);
     }
   }
   const row=a.book.details.get(a.id);
   row.scope=side==='public'?'private':'public';
   await deny(read(a));await deny(media(a,'demo_ask'));
 });
 test(side+' · wrong member, model, booking, environment, pending or missing deposit cannot get private media',async()=>{
   const a=await setup(side);
   for(const [k,bad] of [['verified',false],['model_id','wrong'],['memberRef','wrong'],['paymentBooking','other'],['side','other'],['status','pending'],['booking',null]]){
     const b=deposit(a);b[k]=bad;
     assert.doesNotMatch(await(await read(a)).text(),/data-protected=/);
     for(const k of ['portrait','film'])await deny(action(a,k));
   }
   deposit(a);
   await deny(media(a,'portrait','private'));await deny(media(a,'film'));
   await deny(get(a,'profiles/action?id='+a.id+'&op=portrait'));
   await deny(get(a,'profiles/action?id='+a.id+'&op=film','reader',{method:'POST'}));
   assert.equal((await action(a,'portrait')).status,200);
   const results=await Promise.all([action(a,'film'),action(a,'film')]);
   assert.deepEqual(results.map(r=>r.status).sort(),[200,404]);
   assert.match(await(await read(a)).text(),/data-protected="film" disabled/);
   await deny(action(a,'film'));
 });
 test(side+' · all direct media, cart and profile reads revalidate viewer, approval and per-model visibility',async()=>{
   const a=await setup(side);deposit(a);
   const row=a.book.details.get(a.id);
   for(const [target,k,v] of [[a.member,'hiddenModels',[a.id]],[a.member,'verifiedMember',false],[a.member,'earnedTotal',120],
      [a.asset,'review_status','rejected'],[a.member,'active',false],[row,'model_id','wrong']]){
     const old=target[k];target[k]=v;
     await deny(read(a));await deny(action(a,'list'));await deny(media(a,'intro'));await deny(media(a,'demo_ask','thumbnail'));
     await deny(media(a,'demo_ask'));await deny(action(a,'portrait'));await deny(action(a,'film'));
     target[k]=old;
   }
   for(const val of [null,'deposit_only','unknown']){
     row.assets.get('demo_ask').profile_media_audience=val;await deny(media(a,'demo_ask'));
   }
   row.assets.get('film').profile_media_audience='members_only';
   await deny(action(a,'film'));await deny(media(a,'film'));
   row.assets.get('intro').approved=false;await deny(media(a,'intro'));
   row.assets.get('portrait').model_id='other';await deny(action(a,'portrait'));
   await deny(get(a,'?model_profile='+a.id+'&model_profile='+a.id));
   await deny(get(a,'profiles/media?id='+a.id+'&item=demo_opening&mode=thumbnail&side=public'));
   await deny(get(a,'profiles/assets/deposit-demo.mp4'));
 });
 test(side+' · saved preferences are local to the member and hidden profiles never appear in the cart',async()=>{
   const a=await setup(side);
   const other=a.slots.get(side==='public'?'extreme':'standard');
   a.approve(a.owner,other);assert.equal(await a.release(a.owner,other),200);
   const x=a.addMember('different',{...sampleViewer(side),eligibleModels:[a.id],memberRef:'b'.repeat(64)});
   assert.ok(x);
   assert.equal((await(await action(a,'fav')).json()).fav,true);
   assert.equal((await(await action(a,'cart')).json()).cart.length,1);
   assert.deepEqual(await(await action(a,'list','different')).json(),{cart:[],fav:false});
   a.member.hiddenModels=[a.id];
   const result=await a.book.action('reader',other.model_id,'list');
   assert.deepEqual((await result.json()).cart,[]);
 });
 test(side+' · gallery suppresses unapproved r5 bytes and revocation while fetching',async()=>{
   const a=await setup(side);
   const proof=a.profiles.get(a.id).approvals.get('demo_ask');
   proof.customerApproved=false;await deny(media(a,'demo_ask'));
   proof.customerApproved=true;
   const bucket=a.env.QA_CURATED_FLUSH_MEDIA,read=bucket.get;
   bucket.get=async key=>{const value=await read(key);if(key===proof.object.key)a.member.hiddenModels=[a.id];return value};
   await deny(media(a,'demo_ask'));
 });
}
for(const side of ['public','sigil']){
 test(side+' · only aggregate ratings on authorized profiles, no invented zero or reviewer details',async()=>{
   const a=await setup(side);
   const row=a.book.details.get(a.id);
   const valid=row.reviews;
   const html=async()=> (await read(a)).text();
   const initial=await html();
   assert.ok(initial.includes(valid.summary.th));
   assert.ok(initial.includes(valid.count+' รีวิว'));
   assert.ok(initial.includes('รีวิวจำลอง'));
   assert.doesNotMatch(initial,/<details class="reviews/);
   const other=a.slots.get(side==='public'?'extreme':'standard');
   a.approve(a.owner,other);
   assert.equal(await a.release(a.owner,other),200);
   assert.match(await (await get(a,'?model_profile='+other.model_id)).text(),/ยังไม่มีรีวิวจากลูกค้า/);
   for(const reviews of [null,{...valid,count:0},{...valid,count:-1},{...valid,average:0},{...valid,average:5.1}]){
     row.reviews=reviews;
     const empty=await html();
     assert.match(empty,/ยังไม่มีรีวิวจากลูกค้า/);
     assert.doesNotMatch(empty,/class="stars"|class="rating-line"/);
   }
   row.reviews={...valid,reviewer:'TEST-CUSTOMER',summary:{th:'<strong>test</strong>'}};
   const safe=await html();
   assert.match(safe,/&lt;strong&gt;test/);assert.doesNotMatch(safe,/TEST-CUSTOMER/);
   a.member.hiddenModels=[a.id];
   await deny(read(a));
 });
}
