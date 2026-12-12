import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {lab} from './lab.mjs';
import {memberPage} from './member-page.mjs';
import {thumbBytes} from '../profile/thumbnails.mjs';
const r5=JSON.parse(readFileSync(new URL('../r5-lock.json',import.meta.url))).r5;
const hash=b=>createHash('sha256').update(b).digest('hex');
const route=(a,q)=>memberPage(a,'reader',new Request('https://local.invalid/my-mmd/home?'+q));
const photo=a=>'view=discovery&new_model_photo='+a.id;
const tiny=a=>photo(a)+'&variant=thumbnail';
async function setup(side){
 const a=await lab(side);
 assert.equal(a.approve(a.owner),200);
 assert.equal(await a.release(a.owner),200);
 return a;
}
async function deny(response){
 assert.equal(response.status,404);
 assert.equal((await response.arrayBuffer()).byteLength,0);
}
for(const side of ['public','sigil']){
 test(side+' · all three selected mains have separate lane-specific thumbnails and unchanged full bytes',async()=>{
   const a=await setup(side),seen=new Set();
   for(const role of ['dash','ask','opening']){
     assert.equal((await a.save('demo_'+role,['premium'])).status,303);
     const digest=r5['tart-'+role+'-'+side+'-r5.png'];
     const small=await route(a,tiny(a));
     assert.equal(small.status,200);
     assert.match(small.headers.get('cache-control'),/private, no-store/);
     assert.equal(small.headers.get('content-type'),'image/png');
     const b=Buffer.from(await small.arrayBuffer());
     assert.deepEqual(b,thumbBytes(digest,side));
     const dimensions=side==='public' ? [360,450] : (role==='opening'?[64,80]:[96,64]);
     assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],dimensions);
     assert.equal(thumbBytes(digest,side==='public'?'sigil':'public'),null);
     assert.equal(thumbBytes(digest),null);
     assert.notEqual(hash(b),digest);
     seen.add(hash(b));
     assert.equal(hash(Buffer.from(await (await route(a,photo(a))).arrayBuffer())),digest);
   }
   assert.equal(seen.size,3);
   assert.equal(thumbBytes('0'.repeat(64),side),null);
 });
 test(side+' · only thumbnail URLs are embedded, no originals in the page or viewer markup',async()=>{
   const a=await setup(side);
   for(const q of ['view=discovery','view=profile&model='+a.id]){
     const html=await (await route(a,q)).text();
     const src=[...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map(m=>m[1]).filter(url=>!url.startsWith('/brand/'));
     assert.deepEqual(src,['/my-mmd/home?'+tiny(a).replaceAll('&','&amp;')]);
     const viewer=html.match(/<dialog[^>]*>(.*?)<\/dialog>/s)?.[1];
     assert.ok(viewer);
     assert.doesNotMatch(viewer,/img |brand|SĪGIL|MMD|<header|<a /);
   }
   for(const variant of ['','full','original','thumbnail&variant=full','thumbnail&variant=thumbnail']){
     await deny(await route(a,photo(a)+'&variant='+variant));
   }
 });
 test(side+' · revoked access during a thumbnail read also returns zero bytes',async()=>{
   const a=await setup(side);
   const key=a.profiles.get(a.id).approvals.get(a.entry.main).object.key;
   const bucket=a.env.QA_CURATED_FLUSH_MEDIA;
   const original=bucket.get;
   bucket.get=async k=>{
     const v=await original(k);
     if(k===key)a.member.hiddenModels=[a.id];
     return v;
   };
   await deny(await route(a,tiny(a)));
   await deny(await route(a,photo(a)));
   await deny(await route(a,'view=profile&model='+a.id));
   assert.equal((await a.list()).length,0);
 });
}
