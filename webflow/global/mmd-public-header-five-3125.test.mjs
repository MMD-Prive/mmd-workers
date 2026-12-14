import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const file=readFileSync(new URL('./mmd-public-header-five-3125.js',import.meta.url),'utf8');
const base=readFileSync(new URL('./mmd-member-header-compact-v1.js',import.meta.url),'utf8');
test('PR #3125 is the shared compact header baseline and adapter parses',()=>{
 assert.match(base,/mmd-member-header-compact-v1/);
 assert.match(base,/mmdh-header/);
 assert.match(base,/mmdg-nav/);
 assert.doesNotThrow(()=>new Function(file));
});
test('only five public routes can install the adapter',()=>{
 const m=file.match(/const map=(\{[^\n]+\});/);
 assert.ok(m,'literal route whitelist must remain auditable');
 assert.deepEqual(Object.keys(JSON.parse(m[1])).sort(),['/','/profiles','/booking','/pay/membership','/hall'].sort());
 for(const path of ['/sigil/booking','/member/kenji','/internal/admin/kenji','/partner','/male-massage/home']){
  const doc={querySelector(){throw Error('cross-world selector reached')}};
  assert.doesNotThrow(()=>runInNewContext(file,{location:{pathname:path},document:doc,window:{}}),path);
 }
});
test('presentation never owns identity/payment or global Head',()=>{
 assert.doesNotMatch(file,/fetch\s*\(|XMLHttpRequest|document\.cookie|localStorage|sessionStorage|payment-intent|set_site_freeform_code/);
 assert.match(file,/mmd-public-header-five-3125/);
 assert.match(file,/dataset\.mmdPublicFive/);
 assert.match(file,/\/booking\?from=profiles/);
 assert.match(file,/#mmd-request/);
 assert.match(file,/mmd-2027-champagne-gold\.svg/);
 assert.match(file,/\.pmx-langs,\.bk-lang/);
});

// Small browser boundary fake: execute the complete adapter, not extracted helpers.
// Layout/CSS and the three native details menus are covered by real-browser QA.
function homeFixture(){
 const frames=[],microtasks=[],observers=[];
 let doc;
 class Events {
  listeners=new Map();
  addEventListener(type,fn){const list=this.listeners.get(type)||[];list.push(fn);this.listeners.set(type,list)}
  emit(type,event={}){
   event.target??=this;
   event.preventDefault??=()=>{event.defaultPrevented=true};
   for(const fn of this.listeners.get(type)||[])fn(event);
   this.parent?.emit(type,event);
   return event;
  }
 }
 class Element extends Events {
  constructor(tag){super();this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attrs=new Map();this.css=new Map();this.style={setProperty:(k,v)=>this.css.set(k,v)};this.rectHeight=58}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node)}}
  before(node){node.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this),0,node)}
  contains(node){return node===this||this.children.some(child=>child.contains(node))}
  setAttribute(name,value){
   this.attrs.set(name,String(value));
   for(const ob of observers){
    if(ob.target?.contains(this)&&ob.options.attributes&&(!ob.options.attributeFilter||ob.options.attributeFilter.includes(name))&&!ob.pending){
     ob.pending=true;microtasks.push(()=>{ob.pending=false;ob.fn()});
    }
   }
  }
  getAttribute(name){return this.attrs.get(name)??null}
  matches(selector){
   if(selector===':focus-visible')return doc.activeElement===this&&doc.keyboardMode;
   if(selector.startsWith('#'))return this.id===selector.slice(1);
   if(selector.startsWith('.'))return (this.className||'').split(' ').includes(selector.slice(1));
   const m=selector.match(/^([a-z][\w-]*)?(?:\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\])?$/i);
   return !!m&&(!m[1]||this.tagName===m[1].toUpperCase())&&(!m[2]||this.attrs.has(m[2])&&(m[3]===undefined||this.getAttribute(m[2])===m[3]));
  }
  querySelector(selector){
   const selectors=selector.split(',').map(s=>s.trim());
   for(const child of this.children){if(selectors.some(s=>child.matches(s)))return child;const found=child.querySelector(selector);if(found)return found}
   return null;
  }
  closest(selector){return this.matches(selector)?this:this.parent?.closest?.(selector)||null}
  getBoundingClientRect(){return {height:this.rectHeight}}
  focus(){doc.activeElement=this;this.emit('focusin')}
  click(){this.emit('click')}
 }
 doc=new Events();
 Object.assign(doc,{readyState:'complete',keyboardMode:false,activeElement:null});
 const root=new Element('html'),head=new Element('head'),body=new Element('body'),home=new Element('main'),bar=new Element('header'),button=new Element('button'),content=new Element('a');
 home.id='mmd-home-v4';bar.setAttribute('data-mmdh-header','');button.setAttribute('data-mmdh-menu-button','');button.setAttribute('aria-expanded','false');content.setAttribute('href','#content');
 root.append(head,body);body.append(home);home.append(bar,content);bar.append(button);root.parent=doc;root.scrollHeight=2600;
 Object.assign(doc,{documentElement:root,head,createElement:tag=>new Element(tag),querySelector:selector=>root.querySelector(selector),getElementById:id=>root.querySelector('#'+id)});
 const win=new Events();Object.assign(win,{scrollY:0,innerHeight:800,visualViewport:Object.assign(new Events(),{height:800})});
 class Observer {constructor(fn){this.fn=fn;observers.push(this)}observe(target,options){Object.assign(this,{target,options})}disconnect(){this.target=null}}
 const context={document:doc,window:win,location:{pathname:'/'},MutationObserver:Observer,requestAnimationFrame:fn=>frames.push(fn),setTimeout:()=>0};
 const flush=()=>{while(microtasks.length)microtasks.shift()();while(frames.length){frames.shift()();while(microtasks.length)microtasks.shift()()}};
 let nativeClicks=0;
 button.addEventListener('click',()=>{nativeClicks++;button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'))});
 const run=()=>{runInNewContext(file,context);flush()};run();
 return {doc,root,home,bar,button,content,win,run,flush,get nativeClicks(){return nativeClicks},scroll(y){win.scrollY=y;win.emit('scroll');flush()},clickMenu(){doc.keyboardMode=false;button.focus();button.click();flush()},hidden(){return bar.dataset.mmdHeaderHidden==='true'}};
}

test('LV3 reserves one flow slot and repeated script loading does not duplicate controllers',()=>{
 const h=homeFixture();h.run();
 assert.equal(h.home.children.filter(n=>n.className==='mmd5-spacer').length,1);
 assert.equal(h.home.children[0].className,'mmd5-spacer');
 assert.equal(h.root.css.get('--mmd5-header-height'),'58px');
 assert.equal(h.win.listeners.get('scroll').length,1);
 assert.equal(h.hidden(),false);
});

test('LV3 ignores scroll jitter, hides downward and reveals upward or near the top',()=>{
 const h=homeFixture();
 h.scroll(200);assert.equal(h.hidden(),true);
 h.scroll(197);assert.equal(h.hidden(),true,'tiny upward jitter must not flash the header');
 h.scroll(170);assert.equal(h.hidden(),false);
 h.scroll(173);assert.equal(h.hidden(),false,'tiny downward jitter must not hide the header');
 h.scroll(210);assert.equal(h.hidden(),true);
 h.scroll(0);assert.equal(h.hidden(),false);
});

test('LV3 clamps overscroll bounce rather than treating it as a real direction change',()=>{
 const h=homeFixture();
 h.scroll(1700);h.scroll(1900);assert.equal(h.hidden(),true);
 h.scroll(1850);assert.equal(h.hidden(),true,'returning within bottom bounce is not an upward page scroll');
 h.scroll(1800);assert.equal(h.hidden(),true);
 h.scroll(1770);assert.equal(h.hidden(),false);
 h.scroll(-80);h.scroll(0);assert.equal(h.hidden(),false);
});

test('native menu remains authoritative and pins LV3 only while open after pointer clicks',()=>{
 const h=homeFixture();h.scroll(300);assert.equal(h.hidden(),true);
 h.clickMenu();assert.equal(h.button.getAttribute('aria-expanded'),'true');assert.equal(h.hidden(),false);
 h.scroll(600);assert.equal(h.hidden(),false);
 h.clickMenu();assert.equal(h.button.getAttribute('aria-expanded'),'false');
 assert.equal(h.doc.activeElement,h.button,'pointer focus remains on the native trigger');
 h.scroll(640);assert.equal(h.hidden(),true,'pointer-focused closed trigger must not pin the header forever');
 assert.equal(h.nativeClicks,2);
});

test('keyboard focus reveals and pins LV3 until focus leaves the header',()=>{
 const h=homeFixture();h.scroll(300);assert.equal(h.hidden(),true);
 h.doc.keyboardMode=true;h.button.focus();h.flush();assert.equal(h.hidden(),false);
 h.scroll(600);assert.equal(h.hidden(),false);
 h.content.focus();h.scroll(640);assert.equal(h.hidden(),true);
});

test('Escape and outside pointer dismissal reuse the native toggle and restore focus when requested',()=>{
 const h=homeFixture();h.clickMenu();h.doc.keyboardMode=true;
 const escape=h.doc.emit('keydown',{key:'Escape'});h.flush();
 assert.equal(escape.defaultPrevented,true);assert.equal(h.button.getAttribute('aria-expanded'),'false');assert.equal(h.doc.activeElement,h.button);
 h.clickMenu();h.doc.emit('pointerdown',{target:h.content});h.flush();
 assert.equal(h.button.getAttribute('aria-expanded'),'false');assert.equal(h.nativeClicks,4);
});

test('viewport changes remeasure the compact slot and reveal the header',()=>{
 const h=homeFixture();h.scroll(300);h.bar.rectHeight=77;h.win.visualViewport.height=420;
 h.win.emit('resize');h.flush();
 assert.equal(h.root.css.get('--mmd5-header-height'),'77px');
 assert.equal(h.root.css.get('--mmd5-viewport-height'),'420px');
 assert.equal(h.hidden(),false);
});
