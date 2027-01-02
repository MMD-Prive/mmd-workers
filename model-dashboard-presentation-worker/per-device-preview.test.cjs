const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

test('preview selects files locally, enforces lane limits and discards previews',async t=>{
  const {MODEL_MEDIA_UPLOAD_JS}=await import('./src/model-media-upload-presentation.js');
  const dom=new JSDOM('<main id="screen-photos"></main>',{url:'https://example.invalid/sigil/model/dashboard/photos',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window, requests=[], revoked=[];
  w.fetch=async url=>{
    requests.push(url);
    return Response.json({ok:true,media:[],lanes:[],device_preview:true});
  };
  w.XMLHttpRequest=class {constructor(){assert.fail('unexpected upload')}};
  w.URL.createObjectURL=file=>'blob:'+file.name;
  w.URL.revokeObjectURL=url=>revoked.push(url);
  await w.eval(MODEL_MEDIA_UPLOAD_JS.split('\n(() => {')[0]);
  const panels=[...w.document.querySelectorAll('#mmd-media-upload-v1 > section')];
  assert.deepEqual(panels.map(p=>p.querySelector('h2').textContent),['Public','Private']);
  w.confirm=()=>true;
  for(const [i,panel] of panels.entries()){
    const input=panel.querySelector('input');
    const pick=n=>{
      const files=Array.from({length:n},(_,k)=>new w.File(['test'],k+'.jpg',{type:'image/jpeg'}));
      Object.defineProperty(input,'files',{value:files,configurable:true});
      input.onchange();
    };
    const limit=i===0?8:2;
    pick(limit+1);
    assert.equal(panel.querySelectorAll('img').length,0);
    pick(limit);
    assert.equal(panel.querySelectorAll('img').length,limit);
    if(!i)panel.querySelector('button').click();
  }
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal(revoked.length,10);
  assert.equal(w.document.querySelectorAll('img').length,0);
  assert.deepEqual(requests,['/v1/model/media']);
  assert.equal(w.sessionStorage.length,0);
});


test('each preview adds video without losing photos or changing the other preview',async t=>{
  const {MODEL_MEDIA_UPLOAD_JS}=await import('./src/model-media-upload-presentation.js');
  const dom=new JSDOM('<main id="screen-photos"></main>',{url:'https://example.invalid/sigil/model/dashboard/photos',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window, requests=[], revoked=[];
  w.fetch=async url=>{
    requests.push(url);
    return Response.json({ok:true,media:[],lanes:[],device_preview:true});
  };
  w.XMLHttpRequest=class {constructor(){assert.fail('unexpected upload')}};
  w.URL.createObjectURL=file=>'blob:'+file.name;
  w.URL.revokeObjectURL=url=>revoked.push(url);
  await w.eval(MODEL_MEDIA_UPLOAD_JS.split('\n(() => {')[0]);
  const panels=[...w.document.querySelectorAll('#mmd-media-upload-v1 > section')];
  assert.deepEqual(panels.map(p=>p.querySelector('h2').textContent),['Public','Private']);
  const [pub,priv]=panels;
  w.confirm=()=>true;
  const photos=Array.from({length:8},(_,i)=>new w.File(['img'],i+'.jpg',{type:'image/jpeg'}));
  const clip=new w.File(['video'],'test.mov',{type:'video/quicktime'});
  function select(panel,files){
    const input=panel.querySelector('input');
    Object.defineProperty(input,'files',{value:files,configurable:true});
    input.dispatchEvent(new w.Event('change'));
  }
  select(priv,photos.slice(0,2));
  const original=[...priv.querySelectorAll('img')];
  assert.equal(original.length,2);
  function verify(){
    assert.equal(pub.querySelectorAll('img').length,8);
    assert.equal(pub.querySelectorAll('video[controls]').length,1);
    assert.match(pub.textContent,/ตัวอย่าง 9 ไฟล์ · 8 รูป · 1 คลิป/);
    assert.equal(pub.querySelector('video').src,'blob:test.mov');
    assert.equal(priv.querySelectorAll('img').length,2);
    original.forEach((el,i)=>assert.equal(priv.querySelectorAll('img')[i],el));
  }
  select(pub,photos);
  select(pub,[clip]);
  verify();
  pub.querySelector('button').click();
  select(pub,[clip]);
  select(pub,photos);
  verify();
  for(const files of [[...photos,clip],[clip,...photos]]){
    pub.querySelector('button').click();
    select(pub,files);
    verify();
  }
  select(pub,[...photos,new w.File(['x'],'nine.jpg',{type:'image/jpeg'})]);
  assert.match(pub.textContent,/สูงสุด 8 รูป/);
  assert.equal(pub.querySelectorAll('img').length,8);
  select(pub,[clip,new w.File(['v'],'extra.mp4',{type:'video/mp4'})]);
  assert.match(pub.textContent,/สูงสุด 1 คลิป/);
  select(pub,[]);
  select(pub,[clip]);
  verify();
  const publicNodes=[...pub.querySelectorAll('img,video')];
  const mp4=new w.File(['video'],'private.mp4',{type:'video/mp4'});
  select(priv,[mp4]);
  function verifyPrivate(){
    assert.deepEqual([...priv.querySelectorAll('img,video')].map(el=>el.src),
      ['blob:0.jpg','blob:1.jpg','blob:private.mp4']);
    assert.equal(pub.querySelectorAll('img,video').length,9);
    publicNodes.forEach((el,i)=>assert.equal(pub.querySelectorAll('img,video')[i],el));
    assert.match(pub.textContent,/ตัวอย่าง 9 ไฟล์ · 8 รูป · 1 คลิป/);
  }
  verifyPrivate();
  assert.match(priv.textContent,/ตัวอย่าง 3 ไฟล์ · 2 รูป · 1 คลิป/);
  select(priv,[clip]);
  assert.match(priv.textContent,/Private รองรับ.*MP4/);
  verifyPrivate();
  const before=revoked.length;
  let prompt;
  w.confirm=message=>{prompt=message;return false};
  pub.querySelector('button').click();
  verifyPrivate();
  assert.equal(revoked.length,before);
  assert.match(prompt,/Public.*9 ไฟล์/);
  priv.querySelector('input').dispatchEvent(new w.Event('cancel'));
  verifyPrivate();
  w.confirm=()=>true;
  select(priv,photos.slice(0,3));
  assert.match(priv.textContent,/สูงสุด 2 รูป/);
  verifyPrivate();
  select(priv,photos.slice(2,4));
  assert.match(priv.querySelector('[role=status]').textContent,/ตัวอย่าง 3 ไฟล์ · 2 รูป · 1 คลิป/);
  assert.deepEqual([...priv.querySelectorAll('img,video')].map(el=>el.src),
    ['blob:2.jpg','blob:3.jpg','blob:private.mp4']);
  assert.deepEqual([...pub.querySelectorAll('img,video')],publicNodes);
  select(priv,photos.slice(0,2));
  select(priv,[mp4,new w.File(['v'],'extra.mp4',{type:'video/mp4'})]);
  assert.match(priv.textContent,/สูงสุด 1 คลิป/);
  verifyPrivate();
  priv.querySelector('button').click();
  select(priv,[mp4]);
  assert.equal(priv.querySelectorAll('img').length,0);
  select(priv,photos.slice(0,2));
  verifyPrivate();
  assert.match(priv.textContent,/ตัวอย่าง 3 ไฟล์ · 2 รูป · 1 คลิป/);
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal(w.document.querySelectorAll('img,video').length,0);
  assert.deepEqual(requests,['/v1/model/media']);
});
