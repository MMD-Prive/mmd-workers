import test from 'node:test';
import assert from 'node:assert/strict';
import {getMmdRichMenuActionMap, getMmdRichMenuDestinationMap} from '../member-dashboard-chat-worker/src/mmd-rich-menu-scheduled-runtime.mjs';
import {resolveRichMenuNavigation} from '../member-dashboard-chat-worker/src/rich-menu-navigation-reply.mjs';

const tap = (button=4) => ({type:'postback',postback:{data:getMmdRichMenuActionMap().private[button].data}});
const qaRequest = new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/my-mmd/entry');
test('Next LV news uses only the approved QA LIFF via the isolated menu',async()=>{
  const reply = await resolveRichMenuNavigation(tap(),{qaRequest});
  assert.equal(reply.cta_route,'https://liff.line.me/2012247942-w3oDpgpB/?intent=status&view=home&section=updates');
  assert.ok(reply.text.endsWith(reply.cta_route));
  const url = new URL(reply.cta_route);
  assert.deepEqual([...url.searchParams], [['intent','status'],['view','home'],['section','updates']]);
  const home = await resolveRichMenuNavigation(tap(3),{qaRequest});
  assert.equal(home.cta_route,getMmdRichMenuDestinationMap().private[3].uri);
});
test('customer link stays unchanged and postbacks cannot opt into QA',async()=>{
  for(const req of [undefined,new Request('https://mmdbkk.com/?section=updates'),new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev.example.org/')]){
    const reply = await resolveRichMenuNavigation(tap(),{qaRequest:req});
    assert.equal(reply.cta_route,'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&view=home');
  }
  for(const suffix of ['&section=updates','&button=4','&qaRequest=1','&return_to=external']){
    const event=tap();event.postback.data+=suffix;
    assert.equal(await resolveRichMenuNavigation(event,{qaRequest}),null);
  }
});
