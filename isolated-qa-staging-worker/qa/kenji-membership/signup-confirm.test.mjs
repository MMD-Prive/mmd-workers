import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const hash=b=>createHash('sha256').update(b).digest('hex');
const resolver = new URL('../../../auth-worker/src/member-entitlement-resolver.js',import.meta.url).href;
const template=readFileSync(new URL('./signup-confirm.mjs',import.meta.url),'utf8').replace(/import .*?;/,"import {resolveMemberEntitlements} from '"+resolver+"';");
for(const [index,tier] of ['mmd_member','mmd_member','standard','standard','premium','premium'].entries()){
 test('isolated QA confirm + concurrent repeat '+index,async()=>{
  const ref='QA-'+crypto.randomUUID(),image=Buffer.from('fixture'+index),entries=new Map();
  const src=template.replace(/'([a-f0-9]{64})','([a-f0-9]{64})'/g,(()=>{let n=0;return m=>n++===index?"'"+hash(ref)+"','"+hash(image)+"'":m})());
  const {qaGrant}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
  const plan={package_code:tier,ref,amount_thb:[690,1199,2999][index>>1],total_years:index>=4?2:1,bonus_days:tier==='standard'?180:0,proof_pending:true};
  const account={accountKey:'test-owner',storage:{get:async key=>key==='image'?{size:image.length,arrayBuffer:async()=>image}:entries.get(key),put:async(k,v,o)=>{assert.equal(o.onlyIf.etagDoesNotMatch,'*');if(entries.has(k))return null;entries.set(k,{json:()=>JSON.parse(v)});return true}}};
  const read=()=>qaGrant(account,plan,'image'),confirm=()=>qaGrant(account,plan,'image',true);
  assert.equal((await read()).count,0);
  assert.equal(await qaGrant(account,{...plan,amount_thb:5000},'image',true),null);
  await assert.rejects(qaGrant(account,plan,'missing',true));assert.equal(entries.size,0);
  const results=await Promise.all([confirm(),confirm(),confirm()]);
  assert.equal(results.filter(g=>g.created).length,1);
  const saved=await read();assert.equal(saved.count,1);assert.equal(saved.id,'TERM-'+ref);
  const end=new Date(saved.start);
  end.setUTCFullYear(end.getUTCFullYear()+(tier==='premium'?2:1));
  if(tier==='standard')end.setUTCDate(end.getUTCDate()+180);
  assert.equal(saved.end,end.toISOString());
  assert.equal(saved.capability,['public_member','private_standard','private_premium'][index>>1]);
  assert.deepEqual(await confirm(),saved);assert.equal(entries.size,1);
  assert.equal((await qaGrant({...account,accountKey:'other'},plan,'image')).count,0);
 });
}
