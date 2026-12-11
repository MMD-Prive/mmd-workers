import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOrigin,buildProfileReview} from './build.mjs';
import {approvedProfile} from './profile-review/model-profile.js';

test('profile review is opt-in and the pinned V Final build stays byte-addressed', () => {
  const base = buildOrigin();
  const review = buildProfileReview();
  assert.equal(base.release,'6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb');
  assert.ok(!base.files.has('model-profile.html'));
  assert.ok(review.files.has('model-profile.html'));
  assert.match(review.files.get('index.html').toString(), /model-profile-entry\.js/);
});

test('accepts only exact catalog models with approved Profile metadata', () => {
  const id = 'media_' + 'a'.repeat(32);
  const model = {scope:'public', model_key:'nova-pv', display_name:'NOVA PV', public_profile:{}, approved_media:[
    {media_id:id, media_source:'mmd_model_media_assets', kind:'photo', url:'https://untrusted.invalid'},
    {media_id:id, media_source:'direct', kind:'clip'},
    {media_id:'private-storage-key', media_source:'mmd_model_media_assets', kind:'clip'},
  ]};
  const read = (...items) => approvedProfile({ok:true,asset_policy:'approved_media_registry_v1',items},'nova-pv');
  assert.equal(read(model).model.display_name,'NOVA PV');
  assert.equal(Object.hasOwn(read(model),'media'),false);
  assert.equal(read({...model,public_profile:null}),null);
  assert.equal(read({...model,scope:'private'}),null);
  assert.equal(read({...model,model_key:'other'}),null);
  assert.equal(read(model,model),null);
});
