import {handleLiffMemberShell as render} from './src/liff-member-shell.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const home='intent=status&view=home', updates=home+'&section=updates';
const nested=q=>'liff.state='+encodeURIComponent('/?'+q);
const cases=[[home,false],[updates,true],[nested(updates),true],
  [updates+'&'+nested(updates),true],[updates+'&'+nested('view=jobs'),false],
  [updates+'&section=updates',false],[updates+'&'+nested('section=other'),false],
  ['intent=status&view=jobs&section=updates',false],
  ...['next','return_to','campaign','ref','promo_code','booking_scope'].flatMap(k=>
    [[updates+'&'+k+'=x',false],[updates+'&'+nested(k+'=x'),false]])];
for(const [query,expected] of cases) test('news entry '+query,async()=>{
  const html=await render(new Request('https://example.test/member/liff?'+query)).text();
  const CONFIG=JSON.parse(html.match(/const CONFIG = (.*);/)[1]);
  assert.equal(CONFIG.focusUpdates,expected);
  assert.match(html,/id="digital-news-title"/);
  const fn=html.match(/function focusUpdatesOnce\(\) \{[\s\S]*?\n  \}/)[0];
  let count=0, active=true;
  const timers=[],win=new EventTarget();
  const title={getClientRects:()=>[{}],scrollIntoView(options){
    assert.equal(options.block,'center'); count++;
  }};
  const ctx=vm.createContext({CONFIG,updatesFocused:false,profileReady:false,appEntered:false,
    profileGeneration:1,AbortController,window:win,digitalHomeReady:Promise.resolve(),
    requestAnimationFrame:fn=>fn(),setTimeout:fn=>timers.push(fn),
    document:{getElementById:id=>id==='home'?{getAttribute:()=>String(active)}:
      id==='digital-news-title'?title:{open:true}}});
  vm.runInContext(fn+';focusUpdatesOnce();profileReady=true;focusUpdatesOnce()',ctx);
  assert.equal(count,0);
  vm.runInContext('appEntered=true;focusUpdatesOnce();focusUpdatesOnce()',ctx);
  assert.equal(count,Number(expected));
  win.dispatchEvent(new Event('touchstart'));
  for(const fn of timers) fn();
  await Promise.resolve();
  assert.equal(count,Number(expected));
});
