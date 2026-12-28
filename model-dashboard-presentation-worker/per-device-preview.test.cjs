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
