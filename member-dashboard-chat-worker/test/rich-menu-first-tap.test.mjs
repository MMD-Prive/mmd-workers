import test from 'node:test';
import assert from 'node:assert/strict';
import {createLineSignature} from '../src/index.js';
import worker from '../src/mms-line-front-gate-runtime.js';
import {getMmdRichMenuActionMap} from '../src/mmd-rich-menu-scheduled-runtime.mjs';

const menus=getMmdRichMenuActionMap();
async function tap(data,opts={}) {
  const original=globalThis.fetch, calls=[], replies=[], start=performance.now();
  let sent, checks=0;
  async function wait(name){
    calls.push(name);
    if(opts.delay) await new Promise(r=>setTimeout(r,opts.delay));
  }
  globalThis.fetch=async (url,init={})=>{
    if(String(url)==='https://api.line.me/v2/bot/message/reply'){
      await wait('reply');sent=performance.now()-start;
      replies.push(JSON.parse(init.body).messages[0].text);
      return Response.json({}, {status:opts.failedReply?500:200});
    }
    const u=new URL(url);
    assert.equal(u.host,'api.airtable.com');
    const filter=u.searchParams.get('filterByFormula')||'';
    const fields=init.body?JSON.parse(init.body).fields:null;
    await wait(fields?'write':u.pathname.split('/').pop().slice(-4));
    if(fields) return Response.json({id:'recTest',fields:opts.wrongIdentity?{}:fields});
    if(opts.fail && filter.includes('inbox_id'))return Response.json({}, {status:503});
    const hit=opts.repeat&&filter.includes('inbox_id')||opts.owner&&filter.includes('processing');
    return Response.json({records:hit?[{id:'existing',fields:{status:'processing'}}]:[]});
  };
  try {
    const event={type:'postback',mode:'active',source:{type:'user',userId:'U'+'1'.repeat(32)},timestamp:Date.now(),replyToken:'test',webhookEventId:'test-tap',deliveryContext:{isRedelivery:!!opts.redelivery},postback:{data}};
    const body=JSON.stringify({events:[event]});
    const req=new Request('https://example.test/webhooks/line',{method:'POST',headers:{'x-line-signature':await createLineSignature(body,'secret')},body});
    const env={KENJI_LINE_CONVERSATION_SHADOW_ENABLED:'true',LINE_KENJI_KNOWLEDGE_ENABLED:'true',LINE_CHANNEL_SECRET:'secret',LINE_CHANNEL_ACCESS_TOKEN:'mock',LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',KENJI_LINE_BRAIN_V1_ENABLED:'true',KENJI_LINE_MESSAGE_AGGREGATION_ENABLED:'true',KENJI_LINE_CONTINUITY_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',AIRTABLE_API_KEY:'mock',AIRTABLE_BASE_ID:'test',INTERNAL_TOKEN:'mock',
      ADMIN_WORKER:{fetch:async()=>{await wait('switch');return Response.json({ok:true,controls:{line_oa_auto_reply:!!opts.stop&&++checks>=2,all_kenji_mutations:false}})}},
      MEMBER_PAGES_WORKER:{fetch:async()=>{await wait('rights');return Response.json({ok:true,authority:'my_mmd_entitlement_resolver_v1',identity_status:'resolved',membership:{level:'private_premium',lifecycle:'active',private_visibility_envelope:'premium'}})}}};
    const tasks=[]; await worker.fetch(req,env,{waitUntil:p=>tasks.push(p)}); while(tasks.length) await tasks.shift();
    if(opts.delay) console.log('first reply ms',Math.round(sent),calls.join(' '));
    return {replies,sent};
  }finally{globalThis.fetch=original}
}
for(const [menu,i] of [['guest',3],['public',0],['private',2]])test('first '+menu,async()=>{
  const {replies,sent}=await tap(menus[menu][i].data,{delay:200});
  assert.equal(replies.length,1);
  assert.ok(sent<=2000);
});
import {getMmdRichMenuDestinationMap} from '../src/mmd-rich-menu-scheduled-runtime.mjs';
for(const [menu,actions] of Object.entries(menus))for(const [i,action] of actions.entries()){
  if(action.type!=='postback')continue;
  test('real intake '+menu+' '+action.label,async()=>{
    const {replies}=await tap(action.data);
    assert.equal(replies.length,1);
    const uri=getMmdRichMenuDestinationMap()[menu][i].uri;
    if(uri) assert.ok(replies[0].endsWith(uri));
    else assert.match(replies[0],i===5?/MY STATUS/:/เปอร์/);
  });
}
for(const flag of ['repeat','fail','redelivery','owner','stop','wrongIdentity','failedReply'])test('gate '+flag,async()=>{
  const {replies}=await tap(menus.guest[3].data,{[flag]:true});
  assert.equal(replies.length,flag==='failedReply'?1:0);
});

test('KENJI AI stays a direct URL',()=>{
  const action=menus.private[0];
  assert.equal(action.type,'uri');
  assert.equal(action.uri,'https://www.mmdbkk.com/concierge/kenji?source=line&entry_route=rich_menu_private_kenji');
});
test('updates is distinct from MY MMD at 300ms per mock read',async()=>{
  const {replies,sent}=await tap(menus.private[4].data,{delay:300});
  assert.equal(replies.length,1);
  assert.match(replies[0],/ดูข่าวและอัปเดต/);
  assert.ok(replies[0].endsWith(getMmdRichMenuDestinationMap().private[3].uri+'&section=updates'));
  assert.ok(sent<=2000,'first reply ms '+sent);
});
for(const flag of ['repeat','redelivery','owner','stop','fail','wrongIdentity','failedReply']){
  test('all menu postbacks respect '+flag,async()=>{
    for(const actions of Object.values(menus))for(const action of actions){
      if(action.type!=='postback')continue;
      const {replies}=await tap(action.data,{[flag]:true});
      assert.equal(replies.length,flag==='failedReply'?1:0,action.data);
    }
  });
}

test('Private news link alone focuses the Member Pages news heading',async()=>{
  const {handleLiffMemberShell}=await import('../../member-pages-worker/src/liff-member-shell.js');
  for(const [menu,i,expected] of [['public',3,false],['private',3,false],['private',4,true]]){
    const {replies}=await tap(menus[menu][i].data);
    assert.equal(replies.length,1);
    const link=new URL(replies[0].split('\n').at(-1));
    assert.equal(link.origin,'https://miniapp.line.me');
    assert.equal(link.pathname,'/2010862595-yT4DCEMc/');
    for(const query of [link.search,'?liff.state='+encodeURIComponent('/'+link.search)]){
      const html=await handleLiffMemberShell(new Request('https://example.test/member/liff'+query)).text();
      assert.equal(JSON.parse(html.match(/const CONFIG = (.*);/)[1]).focusUpdates,expected);
    }
  }
});
