import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {photoButton,renderCuratedFlushGrid,curatedFlushGalleryScript,memberFlushItemUrls,words,style} from './member-flush-gallery.mjs';
import {renderModelProfile} from '../r5/vfinal/presentation.mjs';

// Synthetic cards; hashes captured from the unchanged #3526 renderer at ef949e6b.
// They guard the existing QA presentation, not production identity or approval.
const baseline={"item":{"id":"rec12345678901234","name":"ALPHA AB"},"full":{"id":"rec12345678901234","name":"ALPHA AB","public_profile":{"customer_lane":"both","work_capabilities":["pn","vip"],"nationality":"thai","province":"bangkok"},"height_cm":181,"weight_kg":74,"body_type":"athletic","skin_tone":"warm","nickname":"Alex","tier":"Premium","reviews":{"average":4.8,"count":3,"summary":{"th":"ตัวอย่าง <safe>","en":"Example <safe>","zh":"示例 <safe>"}},"media":[{"k":"photo_one","kind":"photo"},{"k":"clip_one","kind":"clip"}],"hasPrivate":true,"paidHere":true,"privateMedia":[{"k":"portrait","kind":"photo"},{"k":"film","kind":"clip","used":true}],"fav":true,"inCart":true,"cartCount":2},"minimal":{"id":"rec12345678901234","name":"ALPHA AB","public_profile":{"work_capabilities":[]},"media":[],"privateMedia":[],"hasPrivate":false},"hashes":{"words":"f4407419a76707d891fc42df3e4e9e1f164271c2aae672f603e567ddc615d1e2","style":"787486fc4b945dd6a09c630e3d556926fe6ee77f12702642656472c8e1418c80","profiles":{"full:th:public":"68d7fd83acfd3aa85fa9a3a4b2b7048af48815137b18a087d6ae72c149135611","minimal:th:public":"d34bcdec01fea9b287e14ac2d6df635973bca43e869f2f94bd59f585ffb2bf70","full:th:sigil":"bd4c198b42c55dcb6c7f877e0935d008c606b04ef4ce80bb17039e0fa4c11ec3","minimal:th:sigil":"d2dc876b252fd5564f473bf4d010f815157ad6de15b9d16cbaf471cde9d6daff","full:en:public":"2d95d9e29cb120e05072130c261de7e777dd5b0856b07e16943528d9b4d63e3c","minimal:en:public":"38c7ab51dc6e73417255028f9ba4e0acd35bb55466c12071d133f9f4d60fe6ea","full:en:sigil":"dd7b8a51a6a59762dce42ff5c058d99fbd9b9f1f339d8cd71c7eba98e80ccb76","minimal:en:sigil":"d40ff22d8b7b6c4c91ca0f9fb7aede8ca4a811e5742c9a08a96d6cb9738160c6","full:zh:public":"d1bc168752cd844d6e08c8279fbec33d5ef591f8970bff576c209465a20e36c5","minimal:zh:public":"2b784c78aadd546b51d2af8a364a44f67706c61831bfc32fc211b059da8953ff","full:zh:sigil":"50a9ca5f14b9f973cc1ce2f2a6f5c9458fd8b6344d33f0362dfb03ae3e4e585e","minimal:zh:sigil":"c6c8ddf4c44f5dedef18e09f4e4179a1cdc0e62b6ce92a7e7307bc68c1ce5ef1"},"grid":{"th":"01a8077760530f556470b2fcef7b222d1ded5b88902d50f17dc429857c17a2ce","en":"90839864f9511607b67072fb591822862cb9edae747276924909e81c5bca0c83","zh":"1b9626dcb58e45251595252129d6ca3f1e2fc8e68c3f1fdce0b22c9dcfa5dc46"},"photo":"dec07bff0871e11176af1f04889847518e40d172a4ab47f2cc480300e78b6c33"}};

const hash=value=>createHash('sha256').update(value).digest('hex');
const liveItem=(scope='public')=>({...baseline.item,
  image_url:'/member/api/liff/flush-profiles/'+baseline.item.id+'/photo?scope='+scope,
  profile_url:'/my-mmd/profiles/'+baseline.item.id+'?scope='+scope});
const liveCard=(scope='public')=>({...baseline.minimal,...liveItem(scope),height_cm:181,weight_kg:74});

test('extraction preserves original words, styles, legacy thumbnail/grid and 12 profile outputs',()=>{
  assert.equal(hash(JSON.stringify(words)),baseline.hashes.words);
  assert.equal(hash(style),baseline.hashes.style);
  assert.equal(hash(photoButton(baseline.item,'View full screen')),baseline.hashes.photo);
  for(const lang of ['th','en','zh']){
    assert.equal(hash(renderCuratedFlushGrid([baseline.item],lang,'View full screen','View profile')),baseline.hashes.grid[lang]);
    for(const side of ['public','sigil'])for(const name of ['full','minimal']){
      assert.equal(hash(renderModelProfile(baseline[name],lang,side)),baseline.hashes.profiles[`${name}:${lang}:${side}`]);
    }
  }
});

test('live cards keep the exact same canonical model and scope in photo and profile links',()=>{
  for(const scope of ['public','private']){
    const item=liveItem(scope),urls=memberFlushItemUrls(item);
    assert.deepEqual(urls,{image_url:item.image_url,profile_url:item.profile_url,scope});
    const html=renderCuratedFlushGrid([item],'en','View full screen','View profile');
    assert.ok(html.includes('src="'+item.image_url+'"'));
    assert.ok(html.includes('data-curated-flush-url="'+item.image_url+'"'));
    assert.ok(html.includes('href="'+item.profile_url+'&amp;lang=en"'));
    assert.doesNotMatch(html,/new_model_photo|model_profile=|variant=thumbnail/);
  }
  const html=renderCuratedFlushGrid([{...liveItem(),name:'<img onerror="bad">'}],'th','View','Profile');
  assert.doesNotMatch(html,/<img onerror/);
  assert.match(html,/&#60;img onerror=/);
});

test('invalid or partial live URLs never fall back to QA media or a different model',()=>{
  const valid=liveItem(),other='recABCDEFGHIJKLMN';
  const bad=[
    {...valid,image_url:valid.image_url.replace(valid.id,other)},
    {...valid,profile_url:valid.profile_url.replace(valid.id,other)},
    {...valid,profile_url:valid.profile_url.replace('public','private')},
    {...valid,image_url:'https://evil.invalid'+valid.image_url},
    {...valid,profile_url:'//evil.invalid'+valid.profile_url},
    {...valid,image_url:valid.image_url+'&scope=public'},
    {...valid,profile_url:valid.profile_url+'&next=https://evil.invalid'},
    {...valid,image_url:valid.image_url+'#x'},
    {...valid,image_url:valid.image_url.replace('/photo','/../photo')},
    {...valid,image_url:valid.image_url.replace(valid.id,encodeURIComponent(valid.id.slice(0,3))+'%31'+valid.id.slice(4))},
    {...valid,profile_url:'javascript:alert(1)'},
    {...baseline.item,image_url:valid.image_url},
    {...baseline.item,profile_url:valid.profile_url},
    {...valid,id:other},
    {...valid,image_url:''},
    {...valid,profile_url:undefined},
  ];
  for(const item of bad){
    assert.equal(memberFlushItemUrls(item),null);
    assert.equal(photoButton(item,'View'),'');
    assert.equal(renderCuratedFlushGrid([item],'th','View','Profile'),'');
  }
});

test('live profile reuses hero/facts/CSS and canonical back path, with no mock actions or invented nickname',()=>{
  for(const scope of ['public','private'])for(const lang of ['th','en','zh']){
    const card=liveCard(scope),side=scope==='private'?'sigil':'public';
    const html=renderModelProfile(card,lang,side,{live:true,scope});
    assert.match(html,/data-mmd-app="2027"/);
    assert.ok(html.includes('href="/my-mmd/profiles?scope='+scope+'&amp;lang='+lang+'"'));
    assert.ok(html.includes('href="'+card.profile_url+'&amp;lang=en"'));
    assert.ok(html.includes('src="'+card.image_url+'"'));
    assert.match(html,/181/);assert.match(html,/74/);
    assert.match(html,/href="\/my-mmd\/profiles\/model-profile\.css"/);
    assert.match(html,/href="\/my-mmd\/profiles\/layout\.css"/);
    assert.match(html,/href="\/member\/kenji"/);
    assert.doesNotMatch(html,/LOCAL PREVIEW|Mock data|ข้อมูลจำลอง|模拟数据|class="reviews"|class="nickname"|data-open-cart|id="fav"|id="add-cart"|data-protected|private-panel|public-media|model-profile\.js|id="basket"|data-item=/);
  }
  const injected={...baseline.full,...liveItem()};
  const html=renderModelProfile(injected,'en','public',{live:true,scope:'public'});
  assert.doesNotMatch(html,/Sample reviews|rating-line|data-open-cart|data-protected|id="add-cart"|LOCAL PREVIEW|Preview only|model-profile\.js/);
});

test('live profile refuses model/scope/side/language mismatch instead of producing an alternate route',()=>{
  const card=liveCard();
  assert.equal(renderModelProfile({...card,profile_url:card.profile_url.replace(card.id,'recABCDEFGHIJKLMN')},'en','public',{live:true,scope:'public'}),'');
  assert.equal(renderModelProfile(card,'en','sigil',{live:true,scope:'public'}),'');
  assert.equal(renderModelProfile(card,'en','public',{live:true,scope:'private'}),'');
  assert.equal(renderModelProfile(card,'en','public',{live:true,scope:'other'}),'');
  assert.equal(renderModelProfile(card,'xx','public',{live:true,scope:'public'}),'');
});

function viewer({supplied=null,id=baseline.item.id,contentType='image/png',ok=true}={}){
  const clicks=new Map(),windowEvents=new Map(),calls=[],shown=[],revoked=[];
  const status={dataset:{loading:'Opening',unavailable:'Unavailable'},textContent:''};
  const button={dataset:{curatedFlushPhoto:id},getAttribute(name){return name==='data-curated-flush-url'?supplied:'View';},
    addEventListener(type,listener){clicks.set(type,listener);},classList:{add(){}},focus(){}};
  const dialog={open:false,image:null,
    querySelector(selector){return selector==='[role="status"]'?status:selector==='button'?{focus(){}}:this.image;},
    addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},prepend(image){this.image=image;shown.push(image);}};
  class TestURL extends URL {static createObjectURL(){return 'blob:https://member.invalid/photo';}static revokeObjectURL(value){revoked.push(value);}}
  class TestImage {async decode(){} remove(){dialog.image=null;}}
  const context={
    document:{querySelector(){return dialog;},querySelectorAll(){return [button];}},
    window:{addEventListener(type,listener){windowEvents.set(type,listener);},removeEventListener(type){windowEvents.delete(type);}},
    history:{state:null,pushState(value){this.state=value;},replaceState(value){this.state=value;},back(){}},
    location:{origin:'https://member.invalid'},URL:TestURL,Image:TestImage,AbortController,
    fetch:async(url,options)=>{calls.push({url:String(url),options});return new Response(new Uint8Array([1,2,3]),{status:ok?200:404,headers:{'content-type':contentType}});}
  };
  vm.runInNewContext('('+curatedFlushGalleryScript.toString()+')();',context);
  return {open:()=>clicks.get('click')(),pagehide:()=>windowEvents.get('pagehide')(),calls,shown,status,dialog,revoked};
}

test('serialized gallery opens JPEG/PNG/WebP through the same-origin protected URL',async()=>{
  for(const contentType of ['image/jpeg','image/png','image/webp','image/jpeg; charset=binary']){
    const item=liveItem('private'),test=viewer({supplied:item.image_url,contentType});
    await test.open();
    assert.equal(test.calls.length,1);assert.equal(test.shown.length,1);assert.equal(test.status.textContent,'');
    assert.equal(test.calls[0].url,'https://member.invalid'+item.image_url);
    assert.equal(test.calls[0].options.credentials,'same-origin');
    assert.equal(test.calls[0].options.redirect,'error');assert.equal(test.calls[0].options.cache,'no-store');
    test.pagehide();assert.equal(test.dialog.open,false);assert.equal(test.revoked.length,1);
    assert.equal(test.calls[0].options.signal.aborted,true);
  }
});

test('serialized gallery rejects SVG/non-image responses and malformed or cross-model URLs',async()=>{
  for(const contentType of ['image/svg+xml','text/html','application/octet-stream']){
    const test=viewer({supplied:liveItem().image_url,contentType});await test.open();
    assert.equal(test.shown.length,0);assert.equal(test.status.textContent,'Unavailable');
  }
  const url=liveItem().image_url;
  for(const supplied of ['',url+'&scope=private',url+'#x','https://evil.invalid'+url,url.replace(baseline.item.id,'recABCDEFGHIJKLMN')]){
    const test=viewer({supplied});await test.open();
    assert.equal(test.calls.length,0);assert.equal(test.shown.length,0);assert.equal(test.status.textContent,'Unavailable');
  }
});

test('serialized gallery keeps the original QA photo request when no live URL is present',async()=>{
  const test=viewer();await test.open();
  assert.equal(test.calls[0].url,'https://member.invalid/my-mmd/home?view=discovery&new_model_photo='+baseline.item.id);
  assert.equal(test.shown.length,1);
});
