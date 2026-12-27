import {modelDigitalDashboardHtml} from './src/model-digital-dashboard.js';
import {MODEL_MEDIA_UPLOAD_JS} from './src/model-media-upload-presentation.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const html=modelDigitalDashboardHtml(new Request('https://localhost/sigil/model/dashboard/photos'));
const guideCode=html.slice(html.indexOf('function renderGuide()'),html.indexOf('function renderSession()'));
const upload=MODEL_MEDIA_UPLOAD_JS.split('\n(() => {')[0];
for (const lanes of [[],['public_model'],['private_model'],['public_model','private_model'],null]){
  test('controls '+JSON.stringify(lanes),async()=>{
    const root={innerHTML:'',setAttribute(){},removeAttribute(){},addEventListener(){},
      querySelector(id){return this.innerHTML.includes('id="'+id.slice(1)+'"')?this:null}};
    const context={location:{pathname:'/photos'},document:{getElementById(){},createElement(){return root},querySelector(){return {append(){}}}},
      fetch:async()=>Response.json({ok:true,lanes,media:[]})};
    await vm.runInNewContext(upload,context);
    assert.equal(!!root.querySelector('#mmu-private-files'),!!lanes?.includes('private_model'));
    assert.equal(!!root.querySelector('#mmu-files'),!!lanes?.includes('public_model'));
    if(!lanes?.includes('private_model'))assert.doesNotMatch(root.innerHTML,/private|sigil|sīgil/i);
    if(!lanes?.includes('public_model'))assert.doesNotMatch(root.innerHTML,/public/i);
    const guide={replaceChildren(){this.innerHTML=''}};
    for(const work of ['private_model','public_model',null]){
      vm.runInNewContext(guideCode+';renderGuide()',{$:()=>guide,profile:{media_lanes:lanes},current:{session_id:'test',model_work_lane:work}});
      assert.equal(guide.innerHTML.includes('/private/'),work==='private_model'&&!!lanes?.includes('private_model'));
    }
  });
}
