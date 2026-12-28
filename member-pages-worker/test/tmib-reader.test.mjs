import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleTmibReader as handle, isTmibReaderPath, galleryPath, galleryKey} from '../src/tmib-reader.mjs';
import {setShown, readRows, listEpisodes} from '../../shared/tmib-comments.mjs';
import {resolveMemberEntitlements} from '../../auth-worker/src/member-entitlement-resolver.js';
const web='https://www.mmdbkk.com', account='https://mmdbkk.com', now=Date.now();
const EP05='/member/api/liff/tmib/comments/ep05', EP01='/member/api/liff/tmib/comments/ep01', key='tmib/comments/ep05.json';
const active=(capability='public_member',extra={})=>({capability,member_status:'active',...extra});
const snap=(r=[active()])=>({...resolveMemberEntitlements(r,{now}),source_status:'verified'});
export function bucket(conflicts=0){const m=new Map();let n=0;return {m,
  async get(k){const v=m.get(k);return v?{body:v.b,size:v.b.length,etag:v.e,text:async()=>v.b}:null},
  async list({prefix}){return {objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(k=>({key:k})),truncated:false}},
  async put(k,b,o){const v=m.get(k);if(conflicts-->0)return null;
    if(o?.onlyIf?.etagMatches&&v?.e!==o.onlyIf.etagMatches)return null;if(o?.onlyIf?.etagDoesNotMatch==='*'&&v)return null;
    m.set(k,{b,e:'e'+ ++n});return {etag:'e'+n}}}}
const member=id=>({lineUserId:'l'+id,memberId:'m'+id,memberExists:true});
const run=(b,{path=galleryPath,method='GET',body,user=member(1),data=snap(),origin=web,type='application/json'}={})=>{
  const headers={origin};if(body!==undefined)headers['content-type']=type;
  return handle(new Request(account+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),{PRIVATE_MODEL_MEDIA:b},async()=>user,async()=>({memberId:user?.memberId,entitlementSnapshot:data}))};
const good={name:'ปลา',text:'ยิ้มจนเก็บอาการไม่อยู่เลยหมา',consent:true};
const post=(b,o={})=>run(b,{path:EP05,method:'POST',body:good,...o});
const publicItems=async(b,path=EP05)=>(await (await run(b,{path,user:null})).json()).items;
const rows=b=>JSON.parse(b.m.get(key).b);
const showAll=async b=>{for(const r of rows(b))await setShown(b,'ep05',r.id,true,r)};

for(const cap of ['public_member','elite','red_card','private_standard','private_premium','vip','svip','black_card'])test('gallery opens for '+cap,async()=>{
  const b=bucket();b.m.set(galleryKey,{b:'<!doctype html>',e:'x'});const r=await run(b,{data:snap([active(cap)])});assert.equal(r.status,200);assert.equal(r.headers.get('x-tmib-gallery'),'hima-after-05-v2')});
for(const [n,o,s] of [['no login',{user:null},401],['read grace only',{user:{...member(1),readGraceOnly:true}},401],['unlinked',{user:{lineUserId:'l'}},403],['guest pass',{data:snap([active('guest_pass')])},403],['expired',{data:snap([active('vip',{expire_at:'2025-01-01'})])},403],['no snapshot',{data:null},503]]){
  test('gallery refused: '+n,async()=>assert.equal((await run(bucket(),o)).status,s));
  test('comment refused: '+n,async()=>{const b=bucket();assert.equal((await post(b,o)).status,s);assert.equal(b.m.size,0)})}

test('a new comment waits for the owner',async()=>{const b=bucket();const r=await post(b);assert.equal(r.status,201);assert.deepEqual(await r.json(),{ok:true,shown:false});assert.deepEqual(await publicItems(b),[])});
test('a chosen comment is public without member data',async()=>{const b=bucket();await post(b);await showAll(b);const items=await publicItems(b);
  assert.deepEqual(items.map(({id,...x})=>x),[{name:good.name,text:good.text}]);assert.doesNotMatch(b.m.get(key).b,/"m1"/)});
test('no more than three are ever shown',async()=>{const b=bucket();for(let i=1;i<=5;i++)await post(b,{user:member(i)});
  const list=rows(b);for(const r of list.slice(0,3))assert.equal((await setShown(b,'ep05',r.id,true,r)).error,undefined);
  assert.equal((await setShown(b,'ep05',list[3].id,true,list[3])).error,'SHOWN_LIMIT');
  assert.equal((await setShown(b,'ep05',list[0].id,true,list[0])).error,undefined);
  await setShown(b,'ep05',list[0].id,false);assert.equal((await setShown(b,'ep05',list[3].id,true,list[3])).error,undefined);assert.equal((await publicItems(b)).length,3);
  b.m.set(key,{b:JSON.stringify(rows(b).map(r=>({...r,show:true}))),e:'z'});assert.equal((await publicItems(b)).length,3)});
test('episodes are separate',async()=>{const b=bucket();await post(b);await post(b,{path:EP01});await showAll(b);
  assert.equal((await publicItems(b)).length,1);assert.equal((await publicItems(b,EP01)).length,0);assert.deepEqual(await listEpisodes(b),['ep01','ep05']);
  assert.notEqual(rows(b)[0].by,JSON.parse(b.m.get('tmib/comments/ep01.json').b)[0].by)});
test('edited wording leaves the page until read again; the same wording stays',async()=>{const b=bucket();await post(b);await showAll(b);
  assert.equal((await (await post(b)).json()).shown,true);const before=rows(b)[0];
  await post(b,{body:{...good,text:'ใหม่'}});assert.equal(rows(b).length,1);assert.deepEqual(await publicItems(b),[]);
  assert.equal((await setShown(b,'ep05',before.id,true,before)).error,'CHANGED')});
test('write conflicts retry, then give up',async()=>{assert.equal((await post(bucket(2))).status,201);assert.equal((await post(bucket(9))).status,503)});
test('old waiting comments make room, shown ones are kept',async()=>{const b=bucket();
  const full=Array.from({length:1000},(_,i)=>({id:'i'+i,by:'b'+i,name:'n',text:'t',at:'',show:i===999}));b.m.set(key,{b:JSON.stringify(full),e:'q'});await post(b);
  const {rows:next}=await readRows(b,'ep05');assert.equal(next.length,1000);assert.equal(next.at(-1).id,'i999');assert.equal(next[0].text,good.text)});
for(const [n,x] of [['link',{text:'ดู www.x.com'}],['phone',{text:'โทร 081-234-5678'}],['thai digits',{text:'๐๘๑๒๓๔๕๖๗๘'}],['line id',{text:'line id: abc'}],['handle',{name:'@abc'}],['email',{text:'a@b.co'}],['long',{text:'ก'.repeat(351)}],['blank',{text:'  \n '}],['long name',{name:'ก'.repeat(33)}],['no consent',{consent:false}],['oversized body',{text:'ก'.repeat(5000)}]])
  test('refuses '+n,async()=>{const b=bucket();assert.equal((await post(b,{body:{...good,...x}})).status,422);assert.equal(b.m.size,0)});
for(const t of ['ขำตอนขนมสองห่อมาก 555','ดู 3 รอบแล้ว อายุ 40 ยังเขิน','ตอนที่ 5.5 ก็ได้นะ','Online อยู่ปะ big fan','ก'.repeat(350)])test('accepts '+t.slice(0,30),async()=>assert.equal((await post(bucket(),{body:{...good,text:t}})).status,201));
test('other origins and content types cannot write',async()=>{assert.equal((await post(bucket(),{origin:account})).status,403);assert.equal((await post(bucket(),{origin:'https://x.invalid'})).status,403);assert.equal((await post(bucket(),{type:'text/plain'})).status,403)});
test('preflight',async()=>{const r=await run(bucket(),{path:EP05,method:'OPTIONS'});assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),web)});
test('an unreadable store is never overwritten',async()=>{const b=bucket();b.m.set(key,{b:'{oops',e:'q'});assert.equal((await post(b)).status,503);assert.equal(b.m.get(key).b,'{oops')});
test('unknown paths, methods and queries',async()=>{
  for(const p of ['ep00','ep5','ep100','EP05','../x',''])assert.equal((await run(bucket(),{path:'/member/api/liff/tmib/comments/'+p})).status,404);
  assert.equal((await run(bucket(),{method:'POST',body:{}})).status,405);assert.equal((await run(bucket(),{path:galleryPath+'?a=1'})).status,404);
  assert.equal(isTmibReaderPath('/member/api/liff/profile'),false);assert.equal(isTmibReaderPath(EP05),true)});

for (const value of ['LINE ID demo_fixture', 'ไลน์ demo_fixture', 'LineID user.01', 'แอดไลน์ไอดี user-02', 'ID LINE demo', 'ＬＩＮＥ　ＩＤ　demo', 'ทัก LINE\ndemo_01']) {
  test('rejects LINE contact without colon: ' + value, async () => {
    for (const field of ['name', 'text']) {
      const b = bucket();
      const r = await post(b, {body:{...good, [field]:value}});
      assert.equal(r.status, 422);
      assert.equal((await r.json()).error, 'NO_CONTACT_OR_LINKS');
      assert.equal(b.m.size, 0);
    }
  });
}
for (const text of ['ดูผ่าน LINE สนุกมาก', 'ชอบไลน์เรื่องนี้', 'Online demo', 'ชอบ LINE!']) {
  test('ordinary comment: ' + text, async () => {
    assert.equal((await post(bucket(), {body:{...good, text}})).status, 201);
  });
}
