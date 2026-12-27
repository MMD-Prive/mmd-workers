import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {draft,draftLogin} from './per-draft-v21.mjs';
import {compose} from './compose.mjs';

const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/kenji/draft-v21';
const cookie='__Host-mmd-qa=fixture';
const env={QA_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB'};
const fixture='qa-private-line-fixture';
const account={subject:'test',fixtureId:fixture};
const primary={fixture,id:'QA-C',account:'primary'};
const call=({u=url,method='GET',token=cookie,config=env,verify=()=>account,who=primary}={})=>
  draft(new Request(u,{method,headers:{cookie:token}}),config,verify,(_,s)=>s==='test'?who:null);
for(const [name,status,options] of [
  ['wrong host',404,{u:url.replace('staging','other')}],['query',404,{u:url+'?user=primary'}],
  ['disabled',404,{config:{...env,QA_ENABLED:'false'}}],['bad liff',404,{config:{...env,QA_LIFF_ID:'other'}}],
  ['missing',401,{token:''}],['duplicate',401,{token:cookie+'; '+cookie}],['expired',401,{verify:()=>null}],
  ['storage failure',503,{verify:()=>{throw Error()}}],['secondary',403,{who:{id:'QA-A',account:'secondary',fixture}}],
  ['unknown',403,{who:null}],['fixture mismatch',403,{verify:()=>({...account,fixtureId:'other'})}],
  ['write',405,{method:'POST'}],['secondary head',403,{method:'HEAD',who:null}]
]) test(name,async()=>{const r=await call(options);assert.equal(r.status,status);assert.doesNotMatch(await r.text(),/690|Draft V2/);assert.equal(r.headers.get('X-Kenji-Draft'),null)});
test('wrong baseline',()=>assert.throws(()=>compose('unreviewed')));
const html=await (await call()).text();
test('primary read only',async()=>{
  const r=await call({method:'HEAD'});assert.equal(r.status,200);assert.equal(await r.text(),'');
  assert.equal(r.headers.get('X-Kenji-Draft'),'2.1');
  assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.doesNotMatch(html,/innerHTML|localStorage|sessionStorage|console\.|href=|https:\/\/api\./);
});
function setup(){
  const ui={};const messages=[];let valid=true;
  const element=id=>ui[id]??={value:'',focus(){},append(el){messages.push(el)},replaceChildren(){messages.length=0}};
  element('text');const document={getElementById:element,createElement:()=>({})};
  vm.runInNewContext(html.split(/<script nonce="[^"]+">/)[1].split('</script>')[0],{
    document,window:{addEventListener(){}},location:{pathname:'/member/kenji/draft-v21'},
    fetch:(path,o)=>{assert.equal(path,'/member/kenji/draft-v21');assert.equal(o.method,'HEAD');assert.equal(o.body,undefined);return call({method:o.method,who:valid?primary:null})}
  });
  return {ui,messages,expire(){valid=false},async say(text,mode){
    if(mode){ui.mode.value=mode;ui.mode.onchange()}
    ui.text.value=text;await ui.form.onsubmit({preventDefault(){}});
    return messages.at(-1).textContent;
  }};
}
for(const [input,match,mode='new'] of [
  ['สวัสดีครับ',/สวัสดี/],['มีบริการอะไรบ้าง',/690.*แยก.*\nสมัครผ่าน LINE/],
  ['อยากสมัคร',/signup22/],['มีตัวอย่างไหม',/\/profiles/],['สมัครแล้วใช้ได้เลยไหม',/ยืนยัน/],
  ['690 รวมค่าตัวไหม',/แยก/],['ทำไมต้องสมัคร',/ความเป็นส่วนตัว/],['เลือกไม่ถูก',/ช่วยดู/],
  ['ออกงานได้ไหม',/งานแบบไหน/],['เปลี่ยนใจ',/คุยเก่ง/],['ดารามีใครบ้าง',/ส่วนตัว/],
  ['แพ็กเกจอื่น',/กลุ่มไหน/],['ขอคิดดูก่อน',/ค่อยทัก/],['สลิปแล้ว',/ไม่ต้องจ่ายซ้ำ/],
  ['my status',/ไม่มีข้อมูล/],['check points',/งดตอบ/],['Checkpts',/งดตอบ/],
  ['สมัคร',/งดตอบ/,'owner'],['สมัคร',/รอตรวจ/,'pending'],['สมัคร',/ยังยืนยัน/,'unknown'],
  ['สมัคร',/ในใจ/,'member'],['สวัสดีครับ',/ดีคร้าบ/,'svip'],['รูปน้องคนนี้',/เช็กสิทธิ์/]
])test(input+' '+mode,async()=>assert.match(await setup().say(input,mode),match));
test('continuity, single CTA, mode reset',async()=>{
  const {say,ui}=setup();
  assert.match(await say('ขอดูตัวอย่าง'),/profiles/);ui.days.onclick();
  assert.match(await say('คนนี้ครับ ทานข้าววันเสาร์'),/signup22/);ui.days.onclick();
  assert.doesNotMatch(await say('690 ใช่ไหม'),/signup22/);ui.days.onclick();
  ui.advance.onclick();assert.match(await say('สมัครแล้ว'),/กี่โมง/);
  assert.match(await say('สองทุ่ม'),/ยังไม่ได้ยืนยัน/);
  assert.doesNotMatch(await say('สมัครแล้ว','member'),/เสาร์/);
});
test('no repeat unless requested',async()=>{const {say}=setup();await say('สมัคร');assert.doesNotMatch(await say('สมัคร'),/signup22/);assert.match(await say('กดตรงไหน'),/signup22/)});
test('expired session clears history',async()=>{const s=setup();await s.say('สมัคร');s.expire();assert.match(await s.say('สมัคร'),/ตรวจสิทธิ์/);assert.equal(s.messages.length,1)});
const login = new URL('/member/liff?intent=status&return_to='+encodeURIComponent(new URL(url).pathname),url);
test('401 opens QA verification in same tab',async()=>{
  const page=await (await call({token:''})).text();
  assert.match(page,/target="_self"/);
  assert.doesNotMatch(page,/_blank|window.open|http-equiv/);
  assert.equal(new URL(page.match(/href="([^"]+)"/)[1].replace('&amp;','&'),url).href,'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&return_to=%2Fmember%2Fkenji%2Fdraft-v21');
});
for (const suffix of ['', '&code=mock&state=mock']) test('fixed return '+suffix,async()=>{
  const r=draftLogin(new Request(login.href+suffix),env,(req,config,to)=>{
    assert.equal(config.LINE_LIFF_ID,env.QA_LIFF_ID);
    return new URL(to,req.url).href;
  });
  assert.equal(r,url);
  assert.equal((await call({u:r})).status,200);
  assert.equal((await call({u:r,who:null})).status,403);
  assert.equal((await call({u:r,verify:()=>null})).status,401);
});
test('unrelated login paths stay untouched',()=>{
  for (const u of [url,new URL('/member/liff',url),login.href.replace('draft-v21','other'),login.href.replace('staging','else')])
    assert.equal(draftLogin(new Request(u),env),null);
});
test('deny ambiguous flows and non-QA config',()=>{
  for(const suffix of ['&return_to=https://example.org','&intent=status','&next=/','&vfinal_parity=1','&switch_account=1'])
    assert.equal(draftLogin(new Request(login.href+suffix),env).status,400);
  assert.equal(draftLogin(new Request(login),{}).status,400);
  assert.equal(draftLogin(new Request(login,{method:'POST'}),env).status,400);
});
const state = '/'+login.search;
const primaryUrl = value => new URL('/member/liff?liff.state='+encodeURIComponent(value),url);
for(const source of [primaryUrl(state),primaryUrl(login.search),primaryUrl(state).href.replace('liff.state','liff_state'),login.href.replace('/liff?', '/liff/?')]){
  test('direct QA LIFF '+source, async()=>{
    const request=new Request(source);
    const target=draftLogin(request,env,(r,config,to)=>{
      assert.equal(r.url,request.url);
      assert.equal(config.LINE_LIFF_ID,'2012247942-w3oDpgpB');
      return to;
    });
    assert.equal(target,'/member/kenji/draft-v21');
    assert.equal((await call({u:new URL(target,url),who:null})).status,403);
    assert.equal((await call({u:new URL(target,url)})).status,200);
  });
}
test('non-draft LIFF requests remain with existing handler',()=>{
  for(const other of ['/?intent=status','/?return_to=/my-mmd/entry','/?intent=signup&view=signup22'])
    assert.equal(draftLogin(new Request(primaryUrl(other)),env),null);
});
test('reject nested conflicts, external paths and repeated state',()=>{
  for(const input of [primaryUrl('/other'+login.search),primaryUrl('https://example.org/'+login.search),
    primaryUrl(state+'&next=/'),primaryUrl(state+'&return_to=/other'),primaryUrl(state)+'&liff_state=x',
    primaryUrl(state)+'&intent=signup',primaryUrl(state)+'&return_to=/other'])
    assert.equal(draftLogin(new Request(input),env).status,400);
});
