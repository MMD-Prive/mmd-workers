import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const src = readFileSync(new URL('./mmd-home-2027-header.js',import.meta.url),'utf8');
const paths = ["/services/companion","/public/access","/promotion/6-years-care-back","/promotion/double-moment","/apply/public-model","/partner/apply","/partner/working-guide","/rules","/rules/customer","/privacy-policy","/terms","/journal","/behind-the-story","/per","/hello","/tmib/hito","/tmib/hiro","/tmib/hima","/tmib/hiei","/profiles","/booking","/pay/membership","/hall","/trustme","/tmib","/tmib/stories"];
function setup(path,host='www.mmdbkk.com') {
  const dom = new JSDOM('<body><div class="bk-lang"><button>TH</button></div><div id="mmd-request"></div></body>',
    {runScripts:'outside-only',url:'https://'+host+path});
  const {document:d} = dom.window;
  dom.window.eval(src);
  dom.window.eval(src);
  d.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  return {dom,d,bar:d.querySelector('[data-mmd-home-bar]')?.shadowRoot};
}
test('Home 2027 only on the approved public paths, with a single menu after repeated delivery',()=>{
  assert.equal(paths.length,26);
  for(const p of paths) {
    const {dom,d,bar} = setup(p+'/?lang=th');
    try {
      assert.equal(d.querySelectorAll('[data-mmd-home-bar]').length,1,p);
      assert.equal(bar.querySelectorAll('a[href="https://mmdbkk.com/my-mmd/"]').length,2);
      const button=bar.querySelector('button'),menu=bar.querySelector('.hpfh-mobile-menu');
      button.click();
      assert.equal(menu.hidden,false);
      button.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,composed:true}));
      assert.equal(menu.hidden,true);
      assert.equal(bar.activeElement,button);
      if(p==='/profiles') assert.match(bar.querySelector('[data-request]').href,/booking\?from=profiles$/);
      if(p==='/booking') assert.equal(bar.querySelector('[data-request]').hash,'#mmd-request');
    } finally {dom.window.close();}
  }
});
test('existing language handlers still receive clicks from the menu',()=>{
  const {dom,d,bar}=setup('/booking','mmdbkk.com');
  try {
    let n=0;
    d.querySelector('.bk-lang button').onclick=()=>n++;
    bar.querySelector('button').click();
    bar.querySelector('.languages button').click();
    assert.equal(n,1);
  } finally {dom.window.close();}
});
test('do not change the main site Home, apps, private, reader, confirmation or unrelated paths',()=>{
  for(const p of ['/','/per/extra','/sigil','/my-mmd/entry','/member/liff','/internal/admin','/tmib/act-001','/confirm/payment','/pay/checkout','/male-massage/home']){
    const {dom,bar}=setup(p);
    try {assert.equal(bar,undefined,p);} finally {dom.window.close();}
  }
  const {dom,bar}=setup('/booking','other.example');
  try {assert.equal(bar,undefined);} finally {dom.window.close();}
});
