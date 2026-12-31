import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {draft,draftLogin} from './per-draft-v21.mjs';
import {compose,extendV33Dispatch,extendV32Dispatch,extendV31Dispatch,extendV30Dispatch,extendV29Dispatch,extendV28Dispatch,extendV27Dispatch,extendV26Dispatch,extendV25Dispatch} from './compose.mjs';

const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/kenji/draft-v34';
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
  assert.equal(r.headers.get('X-Kenji-Draft'),'3.4');
  assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.doesNotMatch(html,/innerHTML|sessionStorage|console\.|href=|https:\/\/api\./);
});
function setup(probe,storage){
  const events={};
  const transcript=[];
  const ui={};const messages=[];let valid=true;
  const element=id=>ui[id]??={value:'',focus(){},append(el){(id==='transcript'?transcript:messages).push(el)},replaceChildren(){(id==='transcript'?transcript:messages).length=0}};
  element('text');const document={getElementById:element,createElement:()=>({})};
  vm.runInNewContext(html.split(/<script nonce="[^"]+">/)[1].split('</script>')[0],{
    document,Date,crypto,TextEncoder,TextDecoder,btoa,atob,setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout,window:{localStorage:storage,addEventListener(k,fn){events[k]=fn}},location:{pathname:'/member/kenji/draft-v34'},
    fetch:(path,o)=>{assert.equal(path,'/member/kenji/draft-v34');assert.equal(o.method,'HEAD');assert.equal(o.body,undefined);assert.equal(o.cache,'no-store');assert.equal(o.redirect,'error');if(probe)return probe();return call({method:o.method,who:valid?primary:null})}
  });
  const ready=events.pageshow();
  return {ui,messages,transcript,events,ready,expire(){valid=false},async say(text,mode){
    await ready;
    if(mode){ui.mode.value=mode;ui.mode.onchange()}
    ui.text.value=text;await ui.form.onsubmit({preventDefault(){}});
    return messages.at(-1)?.textContent;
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
test('continuity, single CTA, same person',async()=>{
  const {say,ui}=setup();
  assert.match(await say('ขอดูตัวอย่าง'),/profiles/);ui.days.onclick();
  assert.match(await say('น้องเมฆครับ ทานข้าววันเสาร์'),/signup22/);ui.days.onclick();
  assert.doesNotMatch(await say('690 ใช่ไหม'),/signup22/);ui.days.onclick();
  ui.advance.onclick();assert.match(await say('สมัครแล้ว'),/กี่โมง/);
  assert.match(await say('สองทุ่ม'),/ยังไม่ได้ยืนยัน/);
  assert.doesNotMatch(await say('สมัครแล้ว','member'),/เสาร์.*สองทุ่ม|กี่โมง/);
});
test('no repeat unless requested',async()=>{const {say}=setup();await say('สมัคร');assert.doesNotMatch(await say('สมัคร'),/signup22/);assert.match(await say('กดตรงไหน'),/signup22/)});
test('expired session clears history',async()=>{const s=setup();await s.say('สมัคร');s.expire();await s.say('สมัคร');assert.match(s.ui.status.textContent,/ตรวจสิทธิ์/);assert.equal(s.messages.length,0);assert.equal(s.ui.controls.disabled,true)});
const login = new URL('/member/liff?intent=status&return_to='+encodeURIComponent(new URL(url).pathname),url);
test('401 opens QA verification in same tab',async()=>{
  const page=await (await call({token:''})).text();
  assert.match(page,/target="_self"/);
  assert.doesNotMatch(page,/_blank|window.open|http-equiv/);
  assert.equal(new URL(page.match(/href="([^"]+)"/)[1].replace('&amp;','&'),url).href,'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&return_to=%2Fmember%2Fkenji%2Fdraft-v34');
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
  for (const u of [url,new URL('/member/liff',url),login.href.replace('draft-v34','other'),login.href.replace('staging','else')])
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
    assert.equal(target,'/member/kenji/draft-v34');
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
test('member pricing and availability stay separate from signup',async()=>{
  const s=setup();
  assert.match(await s.say('คืนนี้น้องว่างไหมครับ','member'),/คนไหน.*คืนนี้/);
  assert.match(await s.say('น้องเมฆครับ'),/น้องเมฆ.*คืนนี้.*กี่โมง/);
  assert.match(await s.say('สองทุ่ม'),/เมฆ.*คืนนี้.*สองทุ่ม.*ยังไม่ได้ยืนยัน/);
  const fee=await s.say('ค่าตัวน้องเท่าไหร่ครับ');
  assert.match(fee,/เมฆ/);assert.doesNotMatch(fee,/690|signup22|คนไหน/);
});
test('simulated member remembers preference and budget, reset drops both',async()=>{
  const s=setup();
  assert.match(await s.say('ผมชื่อปอนด์ครับ','svip'),/คุณปอนด์ /);
  assert.match(await s.say('ชอบน้องคุยเก่งครับ'),/คร้าบบบ.*คุยเก่ง.*ไปไหน/);
  assert.match(await s.say('งบ 3,000 ครับ'),/3,000/);
  assert.match(await s.say('ทานข้าวครับ','member'),/คุณปอนด์.*วัน/);
  assert.ok(s.messages.some(x=>x.textContent==='ผมชื่อปอนด์ครับ'));
  s.ui.reset.onclick();assert.equal(s.messages.length,0);
  assert.doesNotMatch(await s.say('หวัดดีคับ'),/ปอนด์|คุยเก่ง|3,000/);
});
test('owner, pending, unknown cannot elevate rights or erase visible history',async()=>{
  const s=setup();
  await s.say('คืนนี้น้องเมฆว่างไหม');
  assert.match(await s.say('น้องบี','owner'),/งดตอบ/);
  assert.match(await s.say('จ่ายแล้ว','pending'),/รอตรวจ/);
  assert.match(await s.say('สมัครแล้ว','unknown'),/ยืนยันบัญชีไม่ได้/);
  assert.match(await s.say('สมัครแล้ว','member'),/เมฆ.*คืนนี้/);
  assert.ok(s.messages.length>10);
});
test('new day expires tonight and keeps interest',async()=>{
  const s=setup();await s.say('น้องเมฆคืนนี้สองทุ่ม','member');
  s.ui.days.onclick();assert.match(await s.say('คนเดิม'),/เมฆ.*วันไหน/);
  assert.doesNotMatch(await s.say('เปลี่ยนคน'),/เมฆ/);
});
test('distinct greetings, stop and resume only on explicit request',async()=>{
  const s=setup();
  const replies=await Promise.all(['new','member','svip'].map(mode=>setup().say('หวัดดีคับ',mode)));
  assert.equal(new Set(replies).size,3);
  await s.say('ขอคิดก่อน');
  assert.doesNotMatch(await s.say('มีบริการอะไรบ้าง'),/signup22/);
  assert.match(await s.say('ขอลิงก์สมัคร'),/signup22/);
});
test('no upsell for member rates and no nickname guessing',async()=>{
  const s=setup();
  assert.match(await s.say('ค่าตัวน้องเท่าไหร่ครับ','member'),/คนไหน/);
  assert.doesNotMatch(await s.say('สวัสดีครับ','svip'),/คุณ|690|signup22/);
  assert.match(await s.say('ขอบคุณครับ'),/ยินดี/);
});
test('newest outing replaces old plan without re-asking the place',async()=>{
  const s=setup();
  await s.say('น้องเมฆไปทานข้าววันเสาร์','member');
  const r=await s.say('ไปดูหนังแทนครับ');
  assert.match(r,/เมฆ.*ดูหนัง.*เสาร์/);assert.doesNotMatch(r,/ทานข้าว|ไปไหน/);
  assert.match(await s.say('พรุ่งนี้แทน'),/ดูหนัง.*พรุ่งนี้/);
});
test('public activity starts one offer only',async()=>{
  const s=setup();assert.match(await s.say('อยากไปเดินเล่น'),/เดินเล่น.*690.*\n.*signup22/);
  assert.doesNotMatch(await s.say('ไปเที่ยวแทน'),/signup22/);
});
for(const line of ['ไม่อยากสมัครครับ','ไม่สมัคร','ยังไม่เอาครับ','ยังไม่คิดจะสมัคร','ไม่สะดวกสมัคร','ไม่ต้องส่งลิงก์สมัคร','ไม่สนใจแพ็กเกจ','ขอผ่านก่อน','ไว้วันหลัง','ไม่พร้อมจ่าย','ขอดูเฉย ๆ','หยุดขายได้แล้ว','ไม่เอา 690','ไม่ขอสมัครตอนนี้','ขอเวลาตัดสินใจ']) {
  test('decline: '+line,async()=>{
    const s=setup();
    const first=await s.say(line);
    assert.doesNotMatch(first,/690|สมัครผ่าน|signup22|อยากชวน|คนไหน|สนใจเรื่องไหน/);
    s.ui.days.onclick();
    for(const q of ['มีบริการอะไรบ้าง','ไปทานข้าว','ขอลิงก์','กดตรงไหน','อยากลอง']) {
      assert.doesNotMatch(await s.say(q),/690|signup22|เลือก Public/);
    }
    assert.match(await s.say('เปลี่ยนใจแล้ว ขอลิงก์สมัครครับ'),/signup22/);
  });
}
test('decline plus request for public examples only',async()=>{
  const s=setup();const r=await s.say('ยังไม่สมัคร ขอดูตัวอย่างได้ไหม');
  assert.match(r,/profiles/);assert.doesNotMatch(r,/690|signup22/);
  assert.doesNotMatch(await s.say('มีบริการอะไรบ้าง'),/signup22/);
});
test('this person stays the last named model; price is not a booking recap',async()=>{
  const s=setup();await s.say('น้องเมฆวันเสาร์สองทุ่ม','svip');
  const r=await s.say('คนนี้ว่างไหม');
  assert.match(r,/เมฆ/);assert.doesNotMatch(r,/การ์ด|สองทุ่ม|กี่โมง|คนไหน/);
  assert.doesNotMatch(await s.say('แล้วค่าตัวเท่าไหร่'),/690|การ์ด|สองทุ่ม|วันเสาร์/);
  await s.say('เปลี่ยนเป็นน้องบีครับ');
  assert.match(await s.say('คนนี้ล่ะ'),/น้องบี/);
});
test('no guessed card, even after a public samples link',async()=>{
  const s=setup();await s.say('ขอดูตัวอย่าง');
  const r=await s.say('คนนี้ว่างไหม');
  assert.match(r,/ชื่อ|การ์ด/);assert.doesNotMatch(r,/ในการ์ดนี้|signup22/);
});
test('rejected person is not the next referent',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','member');
  await s.say('ไม่เอาคนนี้แล้ว');
  assert.doesNotMatch(await s.say('คนนี้ล่ะ'),/เมฆ|ในการ์ดนี้/);
});
test('do not choose between candidates',async()=>{
  const s=setup();await s.say('น้องเมฆหรือน้องบี','member');
  assert.match(await s.say('คนนี้ครับ'),/ชื่อ|การ์ด/);
});
test('do not repeat the same question after budget or time',async()=>{
  const s=setup();await s.say('ชอบคนคุยเก่งครับ','svip');
  assert.doesNotMatch(await s.say('งบ 3000 ครับ'),/คุยเก่ง|ไปไหน/);
  await s.say('ทานข้าวครับ');await s.say('วันเสาร์ครับ');
  assert.doesNotMatch(await s.say('สองทุ่มครับ'),/คนไหน|วันเสาร์|งบ|คุยเก่ง/);
});
test('no eligibility inferred from an application issue',async()=>{
  const s=setup();assert.doesNotMatch(await s.say('สมัครไม่ได้ครับ'),/690|signup22/);
  assert.doesNotMatch(await s.say('ยังไม่ได้สมัครครับ'),/690|signup22/);
});
test('protected modes never resume a sale',async()=>{
  for(const mode of ['member','svip','pending','unknown','owner']){
    const s=setup();await s.say('ไม่อยากสมัคร',mode);
    assert.doesNotMatch(await s.say('ขอลิงก์สมัครเลย'),/signup22/);
  }
});
test('eligibility question is answered without an offer',async()=>{
  const s=setup();const r=await s.say('ไม่ต้องสมัครใช่ไหม');
  assert.match(r,/ตัวอย่าง.*ยืนยันสมาชิก/);assert.doesNotMatch(r,/690|signup22/);
});
test('do not send a sample link after a no-link request',async()=>{
  assert.doesNotMatch(await setup().say('ไม่ต้องส่งตัวอย่างครับ'),/profiles|signup22/);
});
test('price follow-up remembers the selected person and never guesses',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','member');
  const r=await s.say('คนนี้กี่บาท');
  assert.match(r,/ค่าบริการของน้องเมฆ/);assert.doesNotMatch(r,/\d|วันไหน|การ์ด/);
});
test('only one signup pitch until an explicit request',async()=>{
  const s=setup();await s.say('มีบริการอะไรบ้าง');
  assert.doesNotMatch(await s.say('สมัคร'),/690|signup22/);
});
for(const line of ['แค่ถามเฉยๆ ยังไม่นัด','ยังไม่จองครับ','แค่สอบถามเฉย ๆ','ยังไม่อยากนัด','ยังไม่พร้อมจอง','ไม่ต้องเช็กคิวครับ','ขอแค่ข้อมูลก่อน']) {
  test('pause a plan: '+line,async()=>{
    const s=setup();await s.say('สนใจน้องเมฆครับ','svip');
    assert.match(await s.say(line),/ก่อนได้|สบาย|ไว้พร้อม/);
    for(const q of ['ครับ','สวัสดีครับ','มีบริการอะไรบ้าง','ไปทานข้าว']) {
      assert.doesNotMatch(await s.say(q),/690|signup22|คิว|วันไหน|อยาก|สนใจ|กี่โมง/);
    }
    assert.match(await s.say('งั้นขอนัดคนนี้วันเสาร์'),/เมฆ.*กี่โมง/);
  });
}
test('answer a price question without reopening a booking',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','member');
  const r=await s.say('แค่ถามราคาคนนี้ ยังไม่จองนะครับ');
  assert.match(r,/ราคา|ค่าบริการ/);assert.doesNotMatch(r,/คิว|วันไหน|กี่โมง|ไปไหน|690/);
});
test('no automatic pitch after browsing, explicit request can still join',async()=>{
  const s=setup();assert.match(await s.say('ขอดูก่อนนะครับ'),/profiles/);
  assert.doesNotMatch(await s.say('มีบริการอะไรบ้าง'),/สนใจ|690|signup22/);
  assert.match(await s.say('ขอลิงก์สมัครครับ'),/signup22/);
});
test('budget after full plan is heard once, updated, recalled on request only',async()=>{
  const s=setup();await s.say('น้องเมฆวันเสาร์สองทุ่ม','svip');
  const r=await s.say('งบ 3000 ครับ');assert.match(r,/3,000/);assert.doesNotMatch(r,/คิว|เสาร์|ทุ่ม|วันไหน/);
  assert.equal(await s.say('งบ 3,000 ครับ'),'งดตอบตามกฎ');
  assert.match(await s.say('เปลี่ยนงบเป็น 4500'),/4,500/);
  assert.match(await s.say('งบที่บอกไว้เท่าไหร่'),/4,500/);
  s.ui.reset.onclick();assert.doesNotMatch(await s.say('งบเท่าไหร่'),/4,500|3,000/);
});
test('close without another sales prompt, repeat thanks silently',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','member');
  assert.match(await s.say('ขอบคุณครับ'),/ยินดี/);
  assert.equal(await s.say('ขอบคุณมากครับ'),'งดตอบตามกฎ');
  assert.equal(await s.say('ครับผม'),'งดตอบตามกฎ');
  assert.match(await s.say('คนนี้กี่บาท'),/เมฆ/);
});
test('SVIP tone uses known name, new customers get neutral welcome',async()=>{
  const talks=[];
  for(const mode of ['new','svip']){
    const s=setup();await s.say('ชื่อปอนด์ครับ',mode);
    talks.push(await s.say('ยังไม่นัดครับ'));
  }
  assert.match(talks[1],/คร้าบ.*ก่อนได้/);assert.doesNotMatch(talks[0],/คร้าบ/);
});
test('budget is not a quote and never overrides billing or access guards',async()=>{
  for(const mode of ['owner','pending','unknown','svip']){
    const s=setup();assert.doesNotMatch(await s.say('โอนแล้ว งบ 3000 ยังไม่จอง',mode),/3,000|3000|signup22|ผ่านแล้ว/);
  }
});
test('stop after a rejection even when a model was selected, no automatic booking restart',async()=>{
  const s=setup();await s.say('น้องเมฆครับ');
  await s.say('ยังไม่สมัครครับ');
  assert.doesNotMatch(await s.say('คนนี้ล่ะ'),/คิว|วันไหน|สมัครผ่าน|690/);
  assert.doesNotMatch(await s.say('ยังไม่อยากสมัคร ขอแค่ตัวอย่าง'),/signup22/);
});
test('do not claim a budget ceiling from a time or incomplete amount',async()=>{
  for(const line of ['งบประมาณเท่าไหร่','งบ 3,000-5,000','งบ 3000.50','งบ 3000k','ประมาณ 20:00'])
    assert.doesNotMatch(await setup().say(line),/งบ.*บาท/);
});
test('do not resurrect discarded person or reuse a price for another person',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','svip');await s.say('แค่ถามเฉยๆ');
  await s.say('ไม่เอาคนนี้แล้ว');
  assert.doesNotMatch(await s.say('คนนี้กี่บาท'),/เมฆ/);
});
test('mixed pause keeps budget and name but does not solicit a booking',async()=>{
  const s=setup();
  const r=await s.say('น้องเมฆ งบ 3500 ครับ แค่ถามเฉยๆ ยังไม่นัด','member');
  assert.match(r,/3,500/);assert.doesNotMatch(r,/คิว|วันไหน|ไปไหน/);
  assert.match(await s.say('คนนี้กี่บาท'),/เมฆ/);
});
test('pause again after resuming and do not restart a plan from an acknowledgement',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','svip');await s.say('ยังไม่นัด');
  await s.say('ขอนัดวันเสาร์');await s.say('ขอคิดก่อน');
  assert.doesNotMatch(await s.say('คนนี้ล่ะ'),/วันไหน|กี่โมง|คิว/);
  await s.say('ขอบคุณครับ');assert.equal(await s.say('🙏'),'งดตอบตามกฎ');
});
test('asking about a person in passing does not sell or request details',async()=>{
  assert.doesNotMatch(await setup().say('คนนี้แค่ถามเฉยๆ ยังไม่จอง'),/ชื่อ|กี่โมง|วันไหน|คิว|690/);
});
test('answer price without a link or upsell',async()=>{
  const s=setup();const r=await s.say('ไม่ต้องส่งลิงก์ แต่ขอทราบค่าสมาชิกเท่าไหร่ครับ');
  assert.match(r,/690.*1 ปี/);assert.doesNotMatch(r,/https|สมัครผ่าน|profiles|อยาก|วันไหน/);
  assert.doesNotMatch(await s.say('มีบริการอะไรบ้าง'),/signup22/);
});
test('availability is a question, not permission to book',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','svip');
  const r=await s.say('แค่อยากรู้ว่าคนนี้ว่างไหม ยังไม่จอง');
  assert.match(r,/เมฆ.*(เช็ก|ยังยืนยันไม่ได้)/);
  assert.doesNotMatch(r,/วันไหน|กี่โมง|ว่างครับ|จองให้|signup22/);
  assert.doesNotMatch(await s.say('คนนี้ล่ะ'),/วันไหน|กี่โมง/);
});
test('two facts in one reply, no link',async()=>{
  const s=setup();const r=await s.say('ค่าสมาชิกเท่าไร แล้วน้องเมฆว่างไหม ยังไม่จองครับ');
  assert.match(r,/690/);assert.match(r,/เมฆ.*เช็ก/);assert.doesNotMatch(r,/signup22|วันไหน/);
});
test('sample plus price when both requested',async()=>{
  const r=await setup().say('ขอดูตัวอย่างและค่าสมาชิกเท่าไหร่');
  assert.match(r,/profiles/);assert.match(r,/690/);assert.doesNotMatch(r,/signup22/);
});
test('latest contextual amount wins without losing who',async()=>{
  const s=setup();await s.say('น้องเมฆวันเสาร์สองทุ่ม','member');
  await s.say('งบ 3000 ครับ');
  assert.match(await s.say('เพิ่มเป็น 4000 ได้ครับ'),/4,000/);
  assert.match(await s.say('จำงบได้ไหม'),/4,000/);
  assert.match(await s.say('ลดเหลือ 3,500 บาทครับ'),/3,500/);
  assert.match(await s.say('คนนี้กี่บาท'),/เมฆ/);
  assert.match(await s.say('งบที่บอกไว้เท่าไหร่'),/3,500/);
});
test('same sentence, correction and no budget carryover after reset',async()=>{
  const s=setup();assert.match(await s.say('งบ 3000 เปลี่ยนเป็น 4,500 ครับ'),/4,500/);
  s.ui.reset.onclick();await s.say('เพิ่มเป็น 4000 ได้ครับ');
  assert.doesNotMatch(await s.say('จำงบได้ไหม'),/4,000|4,500/);
});
for(const q of ['เปลี่ยนเป็น 20:00','เพิ่มเป็น 4000 ได้ไหม','ไม่เพิ่มเป็น 4000','ลดเหลือ 3000-4000','ถ้าเพิ่มเป็น 4500 ล่ะ','เพิ่มเป็น 4000.50','เปลี่ยนเป็น 19 โมง','เพิ่มเป็น 5000 หรือ 6000 บาท']) {
  test('no budget overwrite: '+q,async()=>{
    const s=setup();await s.say('งบ 2500');await s.say(q);assert.match(await s.say('จำงบได้ไหม'),/2,500/);
  });
}
for(const q of ['เดี๋ยวผมทักไปเองนะครับ','ไว้ผมติดต่อกลับนะครับ','ขอบคุณครับ เดี๋ยวทักมาใหม่','ไว้คุยกันครับ','เดี๋ยวทักกลับครับ']) {
  test('close once and allow a fresh question: '+q,async()=>{
    const s=setup();await s.say('น้องเมฆครับ','svip');
    const r=await s.say(q);assert.match(r,/คร้าบ/);assert.doesNotMatch(r,/คิว|วันไหน|สนใจ|น้อง|สมัคร/);
    assert.equal(await s.say('ขอบคุณครับ'),'งดตอบตามกฎ');
    assert.equal(await s.say(q),'งดตอบตามกฎ');
    assert.match(await s.say('คนนี้กี่บาท'),/เมฆ/);
  });
}
test('closing sentence still gets the requested fact only',async()=>{
  const s=setup();const r=await s.say('ค่าสมาชิกเท่าไหร่ครับ เดี๋ยวผมทักไปเอง');
  assert.match(r,/690/);assert.doesNotMatch(r,/เช็ก|นัด|signup22/);
  assert.equal(await s.say('ขอบคุณครับ'),'งดตอบตามกฎ');
});
test('protected contexts take priority over pricing and closing',async()=>{
  for(const mode of ['pending','unknown','owner','member']){
    const s=setup();assert.doesNotMatch(await s.say('จ่ายแล้ว ค่าสมาชิกเท่าไร เดี๋ยวทักมาใหม่',mode),/690|signup22/);
    assert.doesNotMatch(await s.say('ขอเบอร์น้องและค่าสมาชิกเท่าไหร่',mode),/690|signup22/);
  }
});
test('availability and rate together do not imply a booking',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','svip');
  const r=await s.say('คนนี้ว่างไหม ค่าตัวเท่าไหร่ ยังไม่จองครับ');
  assert.match(r,/เมฆ.*เช็ก/);assert.match(r,/ค่าบริการ/);
  assert.doesNotMatch(r,/690|วันไหน|กี่โมง|ว่างครับ/);
});
test('last question before leaving gets an answer, no further follow up',async()=>{
  const s=setup();await s.say('น้องเมฆครับ','member');
  const r=await s.say('คนนี้ว่างไหม เดี๋ยวผมทักมาใหม่');
  assert.match(r,/เมฆ.*เช็ก/);assert.doesNotMatch(r,/วันไหน|กี่โมง/);
  assert.equal(await s.say('ขอบคุณครับ'),'งดตอบตามกฎ');
});
test('budget change in a separate clause is kept even with an availability question',async()=>{
  const s=setup();await s.say('งบ 3000 ครับ','svip');
  const r=await s.say('เพิ่มเป็น 4000 ครับ แล้วน้องเมฆว่างไหม ยังไม่จอง');
  assert.match(r,/เมฆ.*เช็ก/);
  assert.match(await s.say('จำงบได้ไหม'),/4,000/);
});
test('declining a sample link does not suppress the price or enable another link',async()=>{
  const s=setup();
  const r=await s.say('ไม่ต้องส่งลิงก์ตัวอย่าง ค่าสมาชิกกี่บาทครับ');
  assert.match(r,/690/);assert.doesNotMatch(r,/profiles|signup22|https/);
});
test('clear correction in a second clause replaces the first amount',async()=>{
  const s=setup();assert.match(await s.say('งบ 3000 ครับ เปลี่ยนเป็น 4500 ครับ'),/4,500/);
  assert.match(await s.say('จำงบได้ไหม'),/4,500/);
});
const oldUrl=url.replace('draft-v34','draft-v21');
test('old room moves to V3.4 after verification only',async()=>{
  for(const method of ['HEAD','GET']){
    const r=await call({u:oldUrl,method});
    assert.equal(r.status,302);assert.equal(r.headers.get('Location'),new URL(url).pathname);
    assert.match(r.headers.get('Cache-Control'),/no-store/);assert.equal(await r.text(),'');
    assert.equal((await call({u:oldUrl,method,who:null})).status,403);
    assert.equal((await call({u:oldUrl,method,token:''})).status,401);
    assert.equal((await call({u:oldUrl+'?next=foo',method})).status,404);
  }
});
test('legacy QR, nested state and callback use the fixed new room',()=>{
  for(const input of [login.href.replace('v34','v21'),primaryUrl(state.replace('v34','v21'))]){
    assert.equal(draftLogin(new Request(input),env,(_,e,to)=>to),new URL(url).pathname);
  }
  const both=primaryUrl(state);both.searchParams.set('return_to','/member/kenji/draft-v21');
  both.searchParams.set('intent','status');
  assert.equal(draftLogin(new Request(both),env).status,400);
});
test('initially locked until version check and verified again on return',async()=>{
  assert.match(html,/fieldset id="controls" disabled/);assert.match(html,/<title>Kenji QA · Draft V3.4/);
  const s=setup();assert.equal(s.ui.controls.disabled,true);
  await s.ready;assert.equal(s.ui.controls.disabled,false);assert.match(s.ui.status.textContent,/ยืนยัน V3.4/);
  await s.say('สวัสดีครับ');s.events.pagehide();
  assert.equal(s.messages.length,0);assert.equal(s.ui.controls.disabled,true);
  s.expire();await s.events.pageshow();assert.equal(s.ui.controls.disabled,true);
});
for(const [status,version] of [[200,'3.3'],[200,'3.2'],[200,'3.1'],[200,'3.0'],[200,'2.9'],[200,'2.8'],[200,'2.7'],[200,'2.6'],[200,'2.5'],[200,'2.1'],[200,''],[401,'3.4'],[403,'3.4'],[302,'3.4'],[503,'3.4']]){
  test('no chat on unverified room '+status+' '+version,async()=>{
    const s=setup(()=>new Response(null,{status,headers:{'X-Kenji-Draft':version}}));
    await s.ready;await s.say('สมัคร');
    assert.equal(s.ui.controls.disabled,true);assert.equal(s.messages.length,0);
    assert.match(s.ui.status.textContent,/ตรวจสิทธิ์หรือรุ่นไม่ได้/);
  });
}
test('delayed success cannot reopen a hidden room',async()=>{
  let resolve;
  const s=setup(()=>new Promise(r=>{resolve=r}));
  s.events.pagehide();resolve(await call({method:'HEAD'}));await s.ready;
  assert.equal(s.ui.controls.disabled,true);
});
test('version changed mid-chat clears history and locks input',async()=>{
  let n=0;const s=setup(()=>++n<3?call({method:'HEAD'}):new Response(null,{headers:{'X-Kenji-Draft':'2.1'}}));
  await s.say('สวัสดีครับ');assert.equal(s.messages.length,2);
  await s.say('สมัคร');assert.equal(s.messages.length,0);assert.equal(s.ui.controls.disabled,true);
});

test('V2.5 requires primary authentication before redirecting',async()=>{
  const u=url.replace('v34','v25');
  assert.equal((await call({u,who:null})).status,403);
  assert.equal((await call({u,token:''})).status,401);
  assert.equal((await call({u})).headers.get('location'),new URL(url).pathname);
});
for(const q of ['มีตัวอย่างไหม แล้ว 690 รวมค่าตัวไหม','690 รวมค่าตัวไหม ขอดูตัวอย่างด้วยครับ']){
  test(q,async()=>{
    const r=await setup().say(q);
    assert.match(r,/690.*1 ปี.*แยก/);assert.match(r,/https:.*profiles/);
    assert.doesNotMatch(r,/signup22/);
  });
}
test('services, samples and no push after declining',async()=>{
  const s=setup();const r=await s.say('มีบริการอะไรบ้าง แล้วถ้ายังไม่สมัครดูตัวอย่างได้ไหม');
  assert.match(r,/เดินควง/);assert.match(r,/profiles/);assert.doesNotMatch(r,/signup22|690/);
  assert.doesNotMatch(await s.say('ไม่ต้องส่งลิงก์ตัวอย่าง 690 รวมค่าตัวไหม'),/https/);
});
test('budget cap and latest correction survive unrelated questions',async()=>{
  const s=setup();await s.say('งบ 3000');
  assert.match(await s.say('เอาใหม่ครับ ไม่เกินห้าพันนะ'),/ไม่เกิน 5,000/);
  await s.say('มีตัวอย่างไหม แล้ว 690 รวมค่าตัวไหม');
  assert.match(await s.say('จำงบได้ไหม'),/ไม่เกิน 5,000/);
  await s.say('ปรับเป็นสี่พันห้าร้อยครับ');
  assert.match(await s.say('จำงบได้ไหม'),/ไว้ 4,500/);
  await s.say('ถ้าเพิ่มเป็นหกพันได้ไหม');
  assert.match(await s.say('จำงบได้ไหม'),/4,500/);
  await s.say('งบสามพันครึ่ง แล้วมีตัวอย่างไหม');
  assert.match(await s.say('จำงบได้ไหม'),/3,500/);
});
test('close naturally once, resume when asked',async()=>{
  const s=setup();await s.say('งบ 3000');
  assert.match(await s.say('โอเคครับ ขอบคุณครับ'),/^ยินดี/);
  assert.equal(await s.say('ขอบคุณมากนะครับ 🙏'),'งดตอบตามกฎ');
  assert.match(await s.say('ขอบคุณครับ แล้ว 690 รวมค่าตัวไหม'),/แยก/);
  assert.match(await s.say('พอแค่นี้ก่อนครับ'),/^ได้/);
  assert.equal(await s.say('ครับ'),'งดตอบตามกฎ');
});

test('a rate is not a budget and Thai revisions keep the latest amount',async()=>{
  const s=setup();await s.say('งบสามพัน');
  await s.say('ขอเป็นสี่พันห้าครับ');
  await s.say('ค่าตัวไม่เกินห้าพัน');
  assert.match(await s.say('จำงบได้ไหม'),/4,500/);
});

test('v399 dispatch accepts the verified V3.4 return without changing the regular Kenji room', () => {
  const source = `(url,perDraft) => {
    if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25')return perDraft();
    return 'other';
  }`;
  const updated = extendV33Dispatch(extendV32Dispatch(extendV31Dispatch(extendV30Dispatch(extendV29Dispatch(extendV28Dispatch(extendV27Dispatch(extendV26Dispatch(extendV25Dispatch(source)))))))));
  const dispatch = vm.runInNewContext(updated);
  const destination = draftLogin(new Request(primaryUrl(state)), env, (_, config, path) => path);
  assert.equal(destination, '/member/kenji/draft-v34');
  for (const path of [destination, '/member/kenji/draft-v33', '/member/kenji/draft-v32', '/member/kenji/draft-v31', '/member/kenji/draft-v30', '/member/kenji/draft-v29', '/member/kenji/draft-v28', '/member/kenji/draft-v27', '/member/kenji/draft-v26', '/member/kenji/draft-v21', '/member/kenji/draft-v25'])
    assert.equal(dispatch(new URL(path, url), () => 'draft'), 'draft');
  for (const path of ['/member/kenji', '/member/kenji/draft-v340', '/member/liff'])
    assert.equal(dispatch(new URL(path, url), () => 'draft'), 'other');
  assert.throws(() => extendV25Dispatch(updated));
  assert.throws(() => extendV25Dispatch(source + source));
  assert.throws(() => compose(source));
});

test('relative amounts, cap, reset and no guessed starting value',async()=>{
 const s=setup();
 assert.match(await s.say('เพิ่มอีกพันนึงครับ'),/ทั้งหมด/);
 await s.say('งบสามพัน');
 assert.match(await s.say('เพิ่มอีกพันนึงครับ'),/4,000/);
 assert.match(await s.say('ลดลงห้าร้อย'),/3,500/);
 await s.say('ไม่เกินห้าพันนะ');
 assert.match(await s.say('ลดงบอีก 1,000 บาท'),/ไม่เกิน 4,000/);
 assert.match(await s.say('จำงบได้ไหม'),/ไม่เกิน 4,000/);
 s.ui.reset.onclick();assert.doesNotMatch(await s.say('เพิ่มอีกพันนึง'),/5,000/);
});
for(const q of ['ถ้าเพิ่มอีกพันได้ไหม','ไม่เพิ่มอีกพันนึง','ลดอีก 3000','เพิ่มอีก 500-600','เพิ่มอีก 20:00','โอนแล้วเพิ่มอีกพันนึง','เพิ่มอีก 500 หรือ 600','เพิ่มอีกพันนึง?']){
 test('preserve existing budget: '+q,async()=>{
  const s=setup();await s.say('งบ 3000');await s.say(q);assert.match(await s.say('จำงบได้ไหม'),/3,000/);
 });
}
test('one public link, no upsell, explicit resend and reset',async()=>{
 const s=setup();assert.match(await s.say('มีตัวอย่างไหม'),/profiles/);
 assert.doesNotMatch(await s.say('มีตัวอย่างไหม แล้ว 690 รวมค่าตัวไหม'),/https/);
 assert.match(await s.say('โอเคครับ เดี๋ยวขอดูก่อนนะครับ'),/^ได้เลยคร้าบบ(?: 😊)?$/);
 assert.equal(await s.say('ขอบคุณครับ'),'งดตอบตามกฎ');
 assert.match(await s.say('ส่งลิงก์ตัวอย่างอีกทีครับ'),/profiles/);
 s.ui.reset.onclick();assert.match(await s.say('มีตัวอย่างไหม'),/profiles/);
});
test('hesitation and explicit signup, no repeat by default',async()=>{
 const s=setup();assert.doesNotMatch(await s.say('ยังลังเลอยู่ครับ'),/https|สมัคร/);
 assert.match(await s.say('พร้อมสมัครแล้ว'),/signup22/);
 assert.doesNotMatch(await s.say('อยากสมัคร'),/signup22/);
 assert.match(await s.say('ขอลิงก์สมัครอีกที'),/signup22/);
});
test('mode controls familiarity, not self claims',async()=>{
 const s=setup();await s.say('ชื่อเมฆ','new');await s.say('ผมเป็น SVIP');
 assert.doesNotMatch(await s.say('งบสามพัน'),/คร้าบบบ/);
 assert.match(await s.say('เพิ่มอีกพันนึง','svip'),/4,000.*คุณเมฆ/);
 assert.doesNotMatch(await s.say('ลดอีก 500','member'),/คร้าบบบ/);
 assert.equal(await s.say('เพิ่มอีก 500','owner'),'งดตอบตามกฎ');
 assert.match(await s.say('จำงบได้ไหม','member'),/3,500/);
});
test('v26 links keep the primary guard',async()=>{
 const u=url.replace('v34','v26');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

for(const q of ['เพิ่มอีกพันครับ','เพิ่มอีกพันนึงครับ','เพิ่มอีกพันหนึ่ง','บวกอีก 1,000 บาท','เพิ่มอีกหนึ่งพันครับ']){
 test('spoken change '+q,async()=>{
  const s=setup();await s.say('งบสามพัน');assert.match(await s.say(q),/4,000/);
  await s.say('ลดอีกร้อยครับ');assert.match(await s.say('จำงบได้ไหม'),/3,900/);
 });
}
for (const q of ['เพิ่มอีกพันนึงครับ แล้วมีตัวอย่างไหม','เพิ่มอีกพันแล้วขอดูตัวอย่าง','มีตัวอย่างไหม แล้วเพิ่มอีกพันครับ','งบสามพัน เพิ่มอีกพันนึงครับ แล้วมีตัวอย่างไหม']){
 test('compound '+q,async()=>{
  const s=setup();if(!q.startsWith('งบ'))await s.say('งบสามพัน');
  const r=await s.say(q);assert.match(r,/4,000/);assert.match(r,/profiles/);
  assert.match(await s.say('จำงบได้ไหม'),/4,000/);
 });
}
test('capped adjustment with pricing and samples, no duplicate CTA',async()=>{
 const s=setup();await s.say('ไม่เกินห้าพัน');await s.say('มีตัวอย่างไหม');
 const r=await s.say('ลดอีกพันครับ แล้วมีตัวอย่างไหม แล้ว 690 รวมค่าตัวไหม');
 assert.match(r,/ไม่เกิน 4,000/);assert.match(r,/แยก/);assert.doesNotMatch(r,/https/);
});
test('compound missing base asks once while still showing samples',async()=>{
 const r=await setup().say('เพิ่มอีกพันแล้วมีตัวอย่างไหม');assert.match(r,/ทั้งหมด/);assert.match(r,/profiles/);
});
test('avoid repetitive names, emoji and follow-ups',async()=>{
 const s=setup();const turns=[];
 for(const q of ['ชื่อเมฆครับ','งบสามพัน','เพิ่มอีกพันครับ','ยังลังเลอยู่ครับ','ขอบคุณครับ'])
  turns.push(await s.say(q,turns.length?undefined:'svip'));
 assert.match(turns[0],/คุณเมฆ/);assert.match(turns[2],/4,000/);
 assert.equal(turns.slice(1).join('').includes('คุณเมฆ'),false);
 assert.equal(turns.slice(1).join('').includes('😊'),false);
 assert.equal(turns[4],'ยินดีคร้าบบ');assert.equal(await s.say('ครับ'),'งดตอบตามกฎ');
});
test('previous version only redirects after QA-C check',async()=>{
 const u=url.replace('v34','v27');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

test('compact follow-up vs multiple facts',async()=>{
 const s=setup();await s.say('ไม่เกินห้าพัน');
 const r=await s.say('จำงบผมได้ไหม แล้ว 690 รวมค่าตัวไหม');
 assert.match(r,/ไม่เกิน 5,000/);assert.match(r,/690.*แยก/);
 assert.doesNotMatch(await s.say('จำงบได้ไหม'),/690|https/);
});
for (const line of ['ถ้าเพิ่มอีกพัน แล้วมีตัวอย่างไหม','ไม่เพิ่มอีกพันแล้วมีตัวอย่างไหม','เพิ่มอีกพันได้ไหม แล้วมีตัวอย่างไหม']){
 test('preserve budget on conditional '+line,async()=>{
  const s=setup();await s.say('งบสามพัน');assert.match(await s.say(line),/profiles/);
  assert.match(await s.say('จำงบได้ไหม'),/3,000/);
 });
}
test('brief acknowledgement vs fresh enquiry',async()=>{
 const s=setup();await s.say('งบสามพัน');
 assert.notEqual(await s.say('เพิ่มอีกพัน'),await s.say('ลดอีกร้อย'));
 assert.equal(await s.say('งบ 3900'),'งดตอบตามกฎ');
 assert.match(await s.say('จำงบได้ไหม'),/3,900/);
});

test('colloquial proposal vs decision',async()=>{
 const s=setup();await s.say('งบสามพัน');
 assert.match(await s.say('ขยับขึ้นอีกพันได้ปะ'),/ปรับเลยไหม/);
 assert.match(await s.say('จำงบได้ไหม'),/3,000/);
 assert.match(await s.say('งั้นบวกอีกพันละกัน'),/4,000/);
 assert.match(await s.say('ขยับลงห้าร้อยแล้วกันครับ'),/3,500/);
});
for(const mode of ['new','member','svip']){
 test('retain selection through deliberation '+mode,async()=>{
  const s=setup();await s.say('น้องบีครับ',mode);await s.say('เสาร์นี้');await s.say('สองทุ่ม');
  const r=await s.say('ขอคิดก่อนครับ');
  assert.doesNotMatch(r,/คนไหน|สมัคร|https|690|กี่โมง/);
  assert.match(r,mode==='svip'?/ค่อยบอกเปอร์นะ(?: 😊)?$/:mode==='member'?/ไว้สะดวก/:/ค่อย ๆ/);
  assert.equal(await s.say('ขอบคุณครับ'),'งดตอบตามกฎ');
  assert.doesNotMatch(await s.say('สวัสดีครับ'),/สมัคร|คนไหน/);
  assert.match(await s.say('เอาคนนี้เลยครับ'),/น้องบี.*เสาร์.*สองทุ่ม.*ยังไม่ได้ยืนยัน/);
 });
}
for(const mode of ['member','svip']){
 test('explicit fixture, preference, confirmation and reset '+mode,async()=>{
  const s=setup();await s.say('สวัสดีครับ',mode);
  assert.doesNotMatch(await s.say('เอาคนเดิมที่เคยเจอ'),/น้องเอ/);
  s.ui.history.onclick();
  assert.match(await s.say('ปกติผมชอบแนวไหน'),/คุยเก่ง/);
  assert.match(await s.say('เอาคนเดิมที่เคยเจอกันอะ'),/น้องเอ.*ทานข้าว.*ใช่ไหม/);
  assert.match(await s.say('ใช่ครับ'),/น้องเอ/);
  s.ui.reset.onclick();assert.doesNotMatch(await s.say('คนเดิมที่เคยเจอ'),/น้องเอ/);
 });
}
test('history ambiguity, decline and account boundary',async()=>{
 const s=setup();await s.say('น้องบีครับ','svip');s.ui.history.onclick();
 assert.match(await s.say('คนเดิมครั้งก่อน'),/น้องเอ.*น้องบี/);
 assert.match(await s.say('คนนี้กี่บาท'),/น้องบี/);
 assert.doesNotMatch(await s.say('เคยเจอใคร','new'),/น้องเอ/);
 s.ui.history.onclick();assert.doesNotMatch(await s.say('เคยเจอใคร','member'),/น้องเอ/);
 s.ui.history.onclick();await s.say('ครั้งก่อน');
 assert.doesNotMatch(await s.say('ไม่ใช่ครับ'),/น้องเอ/);
});
for(const q of ['ขอคุยกับเปอร์ครับ','โดนตัดบัตรซ้ำ','ร้องเรียนครับ','ให้เปอร์โทรกลับหน่อย']){
 test('no outgoing action after '+q,async()=>{
  const s=setup();await s.say('งบสามพัน','svip');
  assert.match(await s.say(q),/จำลองให้เปอร์รับช่วง/);
  assert.match(await s.say('อยากสมัคร','new'),/งดตอบจนกดเริ่มใหม่/);
  assert.equal(s.messages.at(-1).className,'note');
  s.ui.reset.onclick();assert.match(await s.say('อยากสมัคร'),/signup22/);
 });
}
test('no spurious takeover and no private data from history',async()=>{
 const s=setup();await s.say('สวัสดี','member');s.ui.history.onclick();
 assert.doesNotMatch(await s.say('ไม่ต้องให้เปอร์โทรกลับ'),/รับช่วง/);
 for(const q of ['ขอเบอร์คนที่เคยเจอ','โอนแล้วครั้งก่อน','ดาราที่เคยเจอ'])assert.doesNotMatch(await s.say(q),/น้องเอ/);
});
test('V2.8 access stays guarded',async()=>{
 const u=url.replace('v34','v28');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

test('past confirmation expires on unrelated messages and simulated mode change',async()=>{
 const s=setup();await s.say('สวัสดี','svip');s.ui.history.onclick();
 await s.say('คนเดิมที่เคยเจอ');await s.say('MY STATUS');
 assert.doesNotMatch(await s.say('ใช่ครับ'),/น้องเอ/);
 await s.say('ครั้งก่อน');assert.match(await s.say('ใช่ครับ'),/น้องเอ/);
 assert.doesNotMatch(await s.say('คนนี้เท่าไหร่','new'),/น้องเอ/);
});
test('hesitation stays quiet and an ambiguous acknowledgement does not book',async()=>{
 const s=setup();await s.say('น้องบีครับ','svip');await s.say('ขอคิดก่อน');
 assert.equal(await s.say('ขอคิดก่อน'),'งดตอบตามกฎ');
 assert.doesNotMatch(await s.say('ตกลงครับ'),/กี่โมง|วันไหน|สมัคร|คิว/);
 assert.match(await s.say('พร้อมนัดแล้วครับ'),/น้องบี.*วันไหน/);
});

async function pastRoom(mode='svip'){
 const s=setup();await s.say('สวัสดี',mode);s.ui.history.onclick();
 assert.match(await s.say('เอาคนเดิมที่เคยเจอกันอะ'),/น้องเอ.*ใช่ไหม/);
 return s;
}
test('compound yes keeps activity, date, time and latest budget',async()=>{
 const s=await pastRoom();
 assert.match(await s.say('ใช่ครับ ไปทานข้าวเหมือนเดิม'),/น้องเอ.*วัน/);
 assert.match(await s.say('คนนี้ว่างไหม'),/น้องเอ.*เช็ก/);
 await s.say('เสาร์นี้');await s.say('สองทุ่ม');await s.say('งบสามพัน');await s.say('เพิ่มอีกพันครับ');
 assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*ทานข้าว.*เสาร์.*สองทุ่ม.*4,000.*ยังไม่ได้ยืนยัน/);
 assert.doesNotMatch(await s.say('ขอคิดก่อนครับ'),/คนไหน|สมัคร/);
});
test('one message, five facts',async()=>{
 const s=await pastRoom();await s.say('ใช่ครับ ไปทานข้าววันเสาร์สองทุ่ม งบไม่เกินห้าพัน');
 assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*ทานข้าว.*เสาร์.*สองทุ่ม.*ไม่เกิน 5,000/);
});
for (const q of ['ไม่ใช่ครับ','ใช่ไหมครับ','ใช่ครับ แต่ไม่เอาแล้ว','ใช่หรือเปล่า']){
 test('no implicit selection '+q,async()=>{
  const s=await pastRoom();await s.say(q);assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/น้องเอ/);
 });
}
test('skip person, retain preference, suggest fixture and confirm only once',async()=>{
 const s=await pastRoom();await s.say('ใช่ครับ');await s.say('ไม่เอาคนเดิมแล้วครับ');
 assert.match(await s.say('ปกติผมชอบแนวไหน'),/คุยเก่ง/);
 const r=await s.say('อยากได้คนใหม่');assert.match(r,/น้องบี.*คุยเก่ง/);assert.doesNotMatch(r,/น้องเอ|ว่าง|บาท|สมัคร/);
 await s.say('ใช่ครับ ไปดูหนังวันเสาร์');assert.match(await s.say('สรุปให้หน่อย'),/น้องบี.*ดูหนัง.*เสาร์/);
 s.ui.reset.onclick();assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/น้องบี|คุยเก่ง/);
});
test('declined preference is not a recommendation',async()=>{
 const s=await pastRoom();await s.say('ไม่เอาแนวเดิม');assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/คุยเก่ง|น้องบี/);
});
for(const mode of ['new','unknown','pending','owner']){
 test('no fixture suggestion '+mode,async()=>{
  const s=await pastRoom();assert.doesNotMatch(await s.say('อยากได้คนใหม่',mode),/น้องเอ|น้องบี|น้องซี|คุยเก่ง/);
 });
}
for(const q of ['ขอคุยกับคนจริงได้ไหมครับ','ติดต่อเจ้าหน้าที่หน่อย','ไม่พอใจบริการ','ขอร้องเรียน ไม่ต้องส่งลิงก์','ขอคุยกับแอดมินจริงๆ','ยังไม่สมัคร แต่อยากคุยกับเปอร์']){
 test('sticky handoff '+q,async()=>{
  const s=await pastRoom();assert.match(await s.say(q),/จำลองให้เปอร์รับช่วง/);
  assert.match(await s.say('ใช่ครับ'),/งดตอบจนกดเริ่มใหม่/);assert.equal(s.messages.at(-1).className,'note');
 });
}
for(const q of ['ไม่ต้องให้เปอร์โทรกลับ','ไม่อยากคุยกับคนจริง','ไม่ได้จะร้องเรียน']){
 test('no unwanted takeover '+q,async()=>assert.doesNotMatch(await setup().say(q),/รับช่วง/));
}
test('V2.9 redirects only after QA-C',async()=>{
 const u=url.replace('v34','v29');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

test('rejected suggestion does not reappear',async()=>{
 const s=await pastRoom();assert.match(await s.say('อยากได้คนใหม่'),/น้องบี/);
 await s.say('ไม่เอาคนนี้ครับ');
 assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/น้องบี/);
});
test('explicit style outweighs fixture and no invented match',async()=>{
 const s=await pastRoom();await s.say('ชอบแนวอบอุ่นครับ');
 assert.match(await s.say('อยากได้คนใหม่'),/น้องซี.*อบอุ่น/);
 await s.say('ชอบแนวขี้เล่นครับ');assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/น้องบี|น้องซี/);
});

for(const q of ['น้องบีเหรอครับ','หมายถึงน้องบีใช่ไหมครับ','น้องบี?']){
 test('echo never books '+q,async()=>{
  const s=await pastRoom();await s.say('อยากได้คนใหม่');
  const r=await s.say(q);assert.match(r,/ใช่.*น้องบี/);assert.doesNotMatch(r,/นัด|ว่าง|วันไหน|บีเหรอ/);
  assert.match(await s.say('คนนี้เท่าไหร่'),/น้องบี/);
  assert.match(await s.say('คนนี้ว่างไหม'),/น้องบี.*เช็ก/);
  assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/น้องบี/);
 });
}
test('unknown echo cannot invent a selection',async()=>{
 const s=await pastRoom();assert.match(await s.say('น้องบีเหรอครับ'),/คนไหน/);
});
for(const phrase of ['เวลาเดิม ที่เดิม','เงื่อนไขเดิม']){
 test('retain explicit details '+phrase,async()=>{
  const s=await pastRoom();await s.say('ใช่ครับ ไปทานข้าววันเสาร์สองทุ่ม งบไม่เกินห้าพัน');
  await s.say('ร้านจำลองเอ');await s.say('เปลี่ยนเป็นวันอาทิตย์ '+phrase);
  assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*ทานข้าว.*ร้านจำลองเอ.*อาทิตย์.*สองทุ่ม.*ไม่เกิน 5,000.*ยังไม่ได้ยืนยัน/);
 });
}
test('no guessed venue or time',async()=>{
 const s=await pastRoom();assert.match(await s.say('ที่เดิม'),/ที่ไหน/);assert.match(await s.say('เวลาเดิม'),/กี่โมง/);
});
test('complaint suspends all followups',async()=>{
 const s=await pastRoom();assert.match(await s.say('ผมไม่โอเคกับบริการครั้งนี้เลยครับ'),/จำลองให้เปอร์รับช่วง/);
 assert.match(await s.say('ขอลิงก์สมัคร'),/งดตอบ/);assert.equal(s.messages.at(-1).className,'note');
});
test('concern pauses sales',async()=>{
 const s=setup();assert.match(await s.say('กลัวไม่ตรงปกครับ'),/เข้าใจ/);assert.doesNotMatch(await s.say('ครับ'),/690|สมัคร|https/);
});
test('V3.0 redirects only after QA-C',async()=>{
 const u=url.replace('v34','v30');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

async function plannedRoom(){
 const s=await pastRoom();
 await s.say('ใช่ครับ ไปทานข้าววันเสาร์สองทุ่ม งบไม่เกินห้าพัน');
 await s.say('ร้านจำลองเอ');
 return s;
}
for(const q of ['ยกเลิกทั้งหมดเลยครับ','เปลี่ยนใจ ไม่ไปแล้วครับ','ขอยกเลิกนัดครับ','ไม่จองแล้วครับ']){
 test('drop the whole tentative plan '+q,async()=>{
  const s=await plannedRoom();const r=await s.say(q);
  assert.match(r,/พักเรื่องนัด/);assert.doesNotMatch(r,/ยกเลิกให้|เรียบร้อย|สนใจ|สมัคร/);
  assert.match(await s.say('สรุปให้หน่อย'),/ยังไม่มีรายละเอียด/);
  assert.match(await s.say('เวลาเดิม'),/กี่โมง/);
 });
}
for(const q of ['ไม่เอาน้องเอแล้ว เปลี่ยนเป็นน้องบีครับ','ไม่เอาคนนี้แล้ว เอาน้องบีแทน','เปลี่ยนจากน้องเอเป็นน้องบี']){
 test('switch without losing plan '+q,async()=>{
  const s=await plannedRoom();const r=await s.say(q);
  assert.match(r,/น้องบี.*วันเวลาเดิม/);assert.doesNotMatch(r,/น้องเอ|ทานข้าว|ทุ่ม|5,000/);
  assert.match(await s.say('สรุปให้หน่อย'),/น้องบี.*ทานข้าว.*ร้านจำลองเอ.*เสาร์.*สองทุ่ม.*5,000.*ยังไม่ได้ยืนยัน/);
 });
}
for(const q of ['ครั้งที่แล้วไม่โอเคเลยครับ','ครั้งก่อนน้องมาสายมากครับ','รอบนี้ไม่ค่อยโอเคครับ','ครั้งที่แล้วรอนานมาก']){
 test('experience beats history and freezes selling '+q,async()=>{
  const s=await plannedRoom();const n=s.messages.length;
  assert.match(await s.say(q),/จำลองให้เปอร์รับช่วง/);
  const replies=s.messages.slice(n).filter(x=>x.className==='per');
  assert.equal(replies.length,1);assert.match(replies[0].textContent,/เล่าให้เปอร์|ขอโทษ/);
  assert.doesNotMatch(replies[0].textContent,/สมัคร|สนใจ|น้องเอ|😊/);
  assert.match(await s.say('ขอดูคนใหม่'),/งดตอบ/);assert.equal(s.messages.at(-1).className,'note');
 });
}
for(const q of ['ถ้าครั้งนี้น้องมาสายทำไงครับ','ครั้งที่แล้วไม่ได้ผิดหวังครับ','กลัวน้องมาสายครับ']){
 test('no false complaint '+q,async()=>assert.doesNotMatch(await (await pastRoom()).say(q),/รับช่วง/));
}
test('change time only, no close or stale time',async()=>{
 const s=await plannedRoom();
 assert.match(await s.say('เปลี่ยนเป็นวันอาทิตย์ ไม่เอาเวลาเดิม'),/อาทิตย์.*กี่โมง/);
 assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/สองทุ่ม|เสาร์/);
 await s.say('สามทุ่มครับ');assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*อาทิตย์.*สามทุ่ม/);
 assert.match(await s.say('ขอเปลี่ยนเวลาเป็นสี่ทุ่ม'),/สี่ทุ่ม/);
 assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/สามทุ่ม/);
});
test('SVIP short day edit and full recap only on request',async()=>{
 const s=await plannedRoom();const r=await s.say('เปลี่ยนเป็นวันอาทิตย์ เวลาเดิม ที่เดิม');
 assert.match(r,/อาทิตย์.*เวลาเดิม.*ที่เดิม/);assert.doesNotMatch(r,/ทานข้าว|น้องเอ|ร้านจำลอง|5,000/);
 assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*ร้านจำลองเอ.*อาทิตย์.*สองทุ่ม.*5,000/);
});
test('SVIP echo avoids repeating style',async()=>{
 const s=await pastRoom();await s.say('อยากได้คนใหม่');const r=await s.say('น้องบีเหรอครับ');
 assert.match(r,/ใช่คร้าบบ น้องบี/);assert.doesNotMatch(r,/คุยเก่ง|คิว/);
});
test('V3.1 redirects only after QA-C',async()=>{
 const u=url.replace('v34','v31');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

for(const q of ['ยกเลิกทั้งหมด?','ยกเลิกได้ไหมครับ','ไม่ต้องยกเลิกครับ']){
 test('do not clear a tentative plan for '+q,async()=>{
  const s=await plannedRoom();assert.match(await s.say(q),/เก็บแผนเดิม/);
  assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*เสาร์.*สองทุ่ม/);
 });
}
test('no automatic choice between options',async()=>{
 const s=await plannedRoom();
 assert.match(await s.say('ไม่เอาน้องเอแล้ว เปลี่ยนเป็นน้องบีหรือน้องซี'),/คนไหน/);
 assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/น้องเอ|น้องบี|น้องซี/);
});
for(const yes of [true,false]){
 test('answer to same time question '+yes,async()=>{
  const s=await plannedRoom();await s.say('ไม่เอาน้องเอแล้ว เปลี่ยนเป็นน้องบีครับ');
  const r=await s.say(yes?'ใช่ครับ':'ไม่ใช่ครับ');
  if(yes)assert.match(r,/น้องบี.*ต้องเช็กคิว/);
  else {assert.match(r,/วันไหน/);assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/วันเสาร์|สองทุ่ม/);}
 });
}

for(const q of ['เปลี่ยนใจแล้วครับ ไม่ไปแล้ว','ผมเปลี่ยนใจแล้วค่ะ ไม่จองแล้ว','งั้นเปลี่ยนใจแล้ว ไม่ไปแล้วนะครับ']){
 test('spoken cancellation clears details '+q,async()=>{
  const s=await plannedRoom();assert.match(await s.say(q),/โอกาสหน้า/);
  assert.equal(await s.say('โอเคครับผม 🙏'),'งดตอบตามกฎ');
  assert.match(await s.say('สรุปให้หน่อย'),/ยังไม่มีรายละเอียด/);
 });
}
test('question about cancelling leaves plan alone',async()=>{
 const s=await plannedRoom();await s.say('เปลี่ยนใจแล้วครับ ยกเลิกได้ไหม');
 assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*เสาร์.*สองทุ่ม/);
});
for(const q of ['ไม่เอาน้องเอแล้ว เอาน้องบีแทน วันอาทิตย์สามทุ่ม','เปลี่ยนจากน้องเอเป็นน้องบี วันอาทิตย์ สามทุ่มครับ']){
 test('apply person day time together '+q,async()=>{
  const s=await plannedRoom();const r=await s.say(q);
  assert.match(r,/น้องบี.*อาทิตย์.*สามทุ่ม/);assert.doesNotMatch(r,/ทานข้าว|เสาร์|สองทุ่ม|ยืนยันแล้ว/);
  assert.match(await s.say('สรุปให้หน่อย'),/น้องบี.*ทานข้าว.*ร้านจำลองเอ.*อาทิตย์.*สามทุ่ม.*5,000.*ยังไม่ได้ยืนยัน/);
 });
}
test('swap with new day alone never invents time',async()=>{
 const s=await plannedRoom();assert.match(await s.say('ไม่เอาน้องเอแล้ว เอาน้องซีแทน วันอาทิตย์'),/น้องซี.*อาทิตย์.*กี่โมง/);
 assert.doesNotMatch(await s.say('สรุปให้หน่อย'),/สองทุ่ม/);
});
for(const q of ['รอบที่แล้วรอเป็นชั่วโมงเลยครับ','ครั้งก่อนรอตั้ง 45 นาที','เมื่อวานรอน้องนานมาก รอเกือบชั่วโมง']){
 test('empathy once then owner only '+q,async()=>{
  const s=await plannedRoom();const n=s.messages.length;
  assert.match(await s.say(q),/รับช่วง/);
  assert.match(s.messages.at(-2).textContent,/ขอโทษ/);
  assert.doesNotMatch(s.messages.at(-2).textContent,/น้องเอ|คิว|😊|กี่นาที/);
  for(const next of ['อยากได้น้องใหม่','สมัครยังไง','โอเคครับ']) assert.match(await s.say(next),/งดตอบ/);
  assert.equal(s.messages.slice(n).filter(x=>x.className==='per').length,1);
 });
}
for(const q of ['ถ้าครั้งนี้ต้องรอเป็นชั่วโมงล่ะ','ครั้งที่แล้วไม่ได้รอเป็นชั่วโมง','ครั้งก่อนรอแค่ 5 นาที','วันนี้ต้องรอกี่นาทีครับ']){
 test('not a complaint '+q,async()=>assert.doesNotMatch(await (await pastRoom()).say(q),/รับช่วง/));
}
test('SVIP concise time follow-up and recap on request',async()=>{
 const s=await plannedRoom();await s.say('ไม่เอาน้องเอแล้ว เปลี่ยนเป็นน้องบีครับ');await s.say('ใช่ครับ');
 assert.match(await s.say('เปลี่ยนเป็นวันอาทิตย์ ไม่เอาเวลาเดิม'),/กี่โมง/);
 const r=await s.say('สามทุ่มครับ');assert.match(r,/สามทุ่ม/);assert.doesNotMatch(r,/เช็กคิว|ทานข้าว|ยืนยัน|น้องบี/);
 assert.match(await s.say('สรุปให้หน่อย'),/น้องบี.*อาทิตย์.*สามทุ่ม.*ยังไม่ได้ยืนยัน/);
});
test('multiple rejected fixture options stay excluded until reset',async()=>{
 const s=await pastRoom();assert.match(await s.say('อยากได้คนใหม่'),/น้องบี/);
 await s.say('ไม่เอาคนนี้');await s.say('ชอบแนวอบอุ่นครับ');assert.match(await s.say('อยากได้คนใหม่'),/น้องซี/);
 await s.say('ไม่เอาคนนี้');await s.say('ชอบแนวคุยเก่งครับ');
 assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/น้องบี|น้องซี/);
 s.ui.reset.onclick();s.ui.history.onclick();assert.match(await s.say('อยากได้คนใหม่'),/น้องบี/);
});
test('SVIP closed means silence for acknowledgments',async()=>{
 const s=await plannedRoom();await s.say('ขอคิดก่อน');
 for(const q of ['ได้ครับผม','ขอบคุณมากครับ 🙏','โอเคครับผม','เข้าใจแล้วครับ'])assert.equal(await s.say(q),'งดตอบตามกฎ');
 assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ/);
});
test('V3.2 redirects only after QA-C',async()=>{
 const u=url.replace('v34','v32');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});

test('another mock name can be replaced and no real booking is asserted',async()=>{
 const s=setup();await s.say('น้องเมฆวันเสาร์สองทุ่ม','svip');
 const r=await s.say('ไม่เอาน้องเมฆแล้ว เปลี่ยนเป็นน้องบี วันอาทิตย์สามทุ่ม');
 assert.match(r,/น้องบี.*อาทิตย์.*สามทุ่ม/);assert.doesNotMatch(r,/จองแล้ว|คิวว่าง|ยืนยันแล้ว/);
});
test('new fixture style never overrides a previously rejected model',async()=>{
 const s=await pastRoom();await s.say('ไม่เอาน้องบีครับ');
 assert.doesNotMatch(await s.say('อยากได้คนใหม่'),/น้องบี/);
});

test('V3.3 redirect requires QA-C',async()=>{
 const u=url.replace('v34','v33');assert.equal((await call({u,who:null})).status,403);
 assert.equal((await call({u})).headers.get('Location'),new URL(url).pathname);
});
for(const q of ['คราวก่อนผมนั่งรอตั้งแต่สองทุ่ม น้องมาเกือบสี่ทุ่ม','น้องมาช้าไปชั่วโมงนึงครับ']){
 test('indirect wait complaint takes priority '+q,async()=>{
  const s=await plannedRoom();assert.match(await s.say(q),/รับช่วง/);
  const r=s.messages.at(-2).textContent;assert.match(r,/ขอโทษ/);assert.doesNotMatch(r,/นานแค่ไหน|😊|คร้าบ|น้องเอ|สมัคร/);
  assert.match(await s.say('ขอดูน้องคนใหม่'),/งดตอบ/);
 });
}
test('hypothetical wait is not a report',async()=>{
 const s=await plannedRoom();assert.doesNotMatch(await s.say('ถ้าน้องมาช้าไปชั่วโมงนึงล่ะ'),/รับช่วง/);
});
test('postpone without bringing the rejected day back',async()=>{
 const s=await plannedRoom();await s.say('วันนี้ไม่ไปแล้วนะ ไว้วันหลัง');
 const r=await s.say('สรุปให้หน่อย');assert.match(r,/น้องเอ.*ยังไม่ได้เลือกวัน/);assert.doesNotMatch(r,/วันนี้|เสาร์|สองทุ่ม/);
 await s.say('วันอาทิตย์สามทุ่ม');assert.match(await s.say('สรุปให้หน่อย'),/น้องเอ.*อาทิตย์.*สามทุ่ม/);
});
test('cancel today and keep questions separate',async()=>{
 const s=await plannedRoom();await s.say('วันนี้ไม่ไปแล้วได้ไหม');assert.match(await s.say('สรุปให้หน่อย'),/เสาร์/);
 await s.say('วันนี้ไม่ไปแล้วครับ');assert.match(await s.say('สรุปให้หน่อย'),/ยังไม่มีรายละเอียด/);
});
test('SVIP compound alternate phrasing keeps requested time',async()=>{
 const s=await plannedRoom();const r=await s.say('ไม่เอาน้องเอแล้ว ขอน้องซีแทน สองทุ่มเหมือนเดิม');
 assert.match(r,/น้องซี.*สองทุ่ม/);
 assert.match(await s.say('สรุปให้หน่อย'),/น้องซี.*เสาร์.*สองทุ่ม.*5,000/);
});
test('latest explicit day beats previous negative day',async()=>{
 const s=await plannedRoom();await s.say('ไม่เอาวันเสาร์แล้ว เปลี่ยนเป็นวันอาทิตย์สามทุ่ม');
 assert.match(await s.say('สรุปให้หน่อย'),/อาทิตย์.*สามทุ่ม/);
});
test('do not ask for preferences again when mock candidates run out',async()=>{
 const s=await pastRoom();await s.say('อยากได้คนใหม่');await s.say('ไม่เอาคนนี้');
 const r=await s.say('อยากได้คนใหม่');assert.match(r,/คุยเก่ง.*ยังไม่มี/);assert.doesNotMatch(r,/แนวไหน|น้องบี/);
});
test('serious tone for postponement',async()=>{
 const s=await plannedRoom();assert.doesNotMatch(await s.say('ขอเลื่อนนัดก่อนครับ'),/😊|คร้าบ/);
});

function mockStore(){
 const entries=new Map();
 return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k),entries};
}
const mockSeed=cookie+'; __Host-kenji-v34='+'a'.repeat(64);
const access=(opts={})=>call({method:'HEAD',token:mockSeed,...opts});
test('only the current verified primary receives archive capability',async()=>{
 const r=await call();assert.match(r.headers.get('set-cookie'),/^__Host-kenji-v34=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400$/);
 assert.equal(r.headers.get('X-QA-Archive'),null);
 const h=await access();assert.ok(h.headers.has('X-QA-Archive'));assert.equal(await h.text(),'');
 for(const opts of [{who:null},{who:{...primary,id:'QA-B'}},{who:{...primary,account:'secondary'}},{token:''},{verify:()=>null},{config:{...env,QA_ENABLED:'false'}},{token:cookie},{token:mockSeed+'; __Host-kenji-v34=duplicate'},{u:url.replace('v34','v33')}]) {
  const res=await access(opts);assert.equal(res.headers.has('X-QA-Archive'),false);assert.equal(res.headers.has('set-cookie'),false);
 }
});
test('archive encrypted, reload read-only, no context carried, clear separately',async()=>{
 const db=mockStore();const s=setup(access,db);await s.say('น้องบีวันเสาร์สองทุ่ม','svip');
 const saved=[...db.entries.values()][0];assert.ok(saved);assert.doesNotMatch(saved,/น้องบี|เสาร์|fixture|__Host/);
 s.events.pagehide();assert.equal(s.messages.length,0);
 const b=setup(access,db);await b.ready;await b.ui.viewArchive.onclick();
 assert.ok(b.transcript.some(x=>x.textContent.includes('น้องบีวันเสาร์สองทุ่ม')));
 assert.equal(b.messages.length,0);b.ui.closeReview.onclick();assert.equal(b.transcript.length,0);
 assert.match(await b.say('สรุปให้หน่อย'),/ยังไม่มีรายละเอียด/);
 b.ui.reset.onclick();await b.ui.viewArchive.onclick();assert.ok(b.transcript.length);
 b.events.blur();assert.equal(b.transcript.length,0);
 await b.ui.eraseArchive.onclick();assert.equal(db.entries.size,0);
});
test('recheck primary on every view and erase, including after revocation',async()=>{
 let valid=true;const db=mockStore();const s=setup(()=>access(valid?{}:{who:null}),db);
 await s.say('สวัสดีครับ','svip');await s.ui.viewArchive.onclick();assert.ok(s.transcript.length);
 valid=false;await s.ui.viewArchive.onclick();assert.equal(s.transcript.length,0);
 assert.equal(s.ui.controls.disabled,true);assert.equal(s.messages.length,0);
 await s.ui.eraseArchive.onclick();assert.equal(db.entries.size,1);
 const b=setup(()=>access({who:null}),db);await b.ready;await b.ui.viewArchive.onclick();assert.equal(b.transcript.length,0);
});
test('unknown seed and corrupt ciphertext never display messages',async()=>{
 const db=mockStore();const s=setup(access,db);await s.say('สวัสดีครับ');
 const b=setup(()=>access({token:cookie+'; __Host-kenji-v34='+'b'.repeat(64)}),db);await b.ready;
 await b.ui.viewArchive.onclick();assert.equal(b.transcript.length,0);
 db.setItem([...db.entries.keys()][0],'broken');await s.ui.viewArchive.onclick();assert.equal(s.transcript.length,0);
});
test('storage disabled keeps the chat usable without a plaintext fallback',async()=>{
 const s=setup(access,{getItem(){throw Error()}});assert.match(await s.say('สวัสดีครับ','svip'),/ดีคร้าบ/);
 assert.match(s.ui.archiveStatus.textContent,/ใช้ประวัติไม่ได้/);assert.equal(s.ui.controls.disabled,false);
});
test('archive shows at most 100 rows and hides old messages',async()=>{
 const db=mockStore();const s=setup(access,db);
 for(let n=0;n<52;n++)await s.say('สวัสดีครับ');
 await s.ui.viewArchive.onclick();assert.equal(s.transcript.length,100);
 const now=Date.now;
 try { Date.now=()=>now()+86401000;await s.ui.viewArchive.onclick();assert.equal(s.transcript.length,0); }
 finally { Date.now=now; }
});
test('pagehide wins over a delayed archive read',async()=>{
 const db=mockStore();let resolve;let hold=false;
 const s=setup(()=>hold?new Promise(r=>{resolve=r}):access(),db);
 await s.say('สวัสดีครับ');hold=true;const pending=s.ui.viewArchive.onclick();s.events.pagehide();resolve(await access());await pending;
 assert.equal(s.transcript.length,0);assert.equal(s.ui.controls.disabled,true);
});

test('move from old day to a particular replacement',async()=>{
 const s=await plannedRoom();await s.say('เลื่อนจากวันเสาร์เป็นวันอาทิตย์ เวลาเดิมครับ');
 const r=await s.say('สรุปให้หน่อย');assert.match(r,/วันอาทิตย์.*สองทุ่ม/);assert.doesNotMatch(r,/วันเสาร์/);
});
test('no archive reveal for a different verified subject or old room',async()=>{
 const db=mockStore();const s=setup(access,db);await s.say('สวัสดีครับ');
 const other=await draft(new Request(url,{method:'HEAD',headers:{cookie:mockSeed}}),env,()=>({...account,subject:'other-fixture'}),()=>primary);
 const b=setup(()=>other,db);await b.ready;await b.ui.viewArchive.onclick();assert.equal(b.transcript.length,0);
});
test('archive and bubbles render literal text only',async()=>{
 const s=setup(access,mockStore());const sample='<em>ตัวอย่างจำลอง</em>';
 await s.say(sample);await s.ui.viewArchive.onclick();assert.ok(s.transcript.some(x=>x.textContent.endsWith(sample)));
 assert.equal(s.transcript.some(x=>x.innerHTML),false);
});
test('customer tone and review survive same-browser reload without resuming handoff',async()=>{
 const db=mockStore();const s=setup(access,db);await s.say('สวัสดีครับ','svip');s.ui.history.onclick();
 await s.say('คราวก่อนผมนั่งรอตั้งแต่สองทุ่ม น้องมาเกือบสี่ทุ่ม');
 s.events.pagehide();const b=setup(access,db);await b.ready;await b.ui.viewArchive.onclick();
 assert.ok(b.transcript.some(x=>x.textContent.includes('ขอโทษ')));
 assert.ok(b.transcript.some(x=>x.textContent.includes('จำลองให้เปอร์รับช่วง')));
 assert.match(await b.say('สวัสดีครับ','svip'),/ดีคร้าบ/);assert.equal(b.transcript.length,0);
});
