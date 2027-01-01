import test from 'node:test';
import assert from 'node:assert/strict';
import { installReviewTestCoordinator } from './public-model-review-test-coordinator.mjs';
import { handlePublicModelApplicationReviewRequest } from './src/public-model-application-review.js';
import { PRIVATE_MODEL_HANDOFF_FIELDS as F } from './src/private-model-application-handoff.js';

const folder = {folder_path:'Premium / Straight / Demo',drive_priority:'primary',folder_scope_key:'private:drive:drive_test_01',lane:'private', folder_name:'Demo', drive_folder_id:'drive_test_01'};
const match = {decision:'match_private_drive', confirm:true, name:'Demo', folder:folder.drive_folder_id};
const search = {decision:'search_private_drive', query:'Demo'};
const model = {id:'rec1234567890abcd', fields:{drive_folder_id:match.folder}};
const readyMatch = {...match, model:model.id, path:folder.folder_path};
const blank = {id:model.id,fields:{}};
const owner = {id:'per', role:'owner', auth_method:'credential'};
const applicationId = 'pma_example1234';
const origin = 'https://mmdbkk.com';

for (const [label, options, status] of [
  ['ready search with working name', {ready:true,payload:search}, 200],
  ['ready attaches metadata to the same profile', {ready:true,records:[blank]}, 200],
  ['ready refuses missing profile', {ready:true,missing:true}, 409],
  ['ready refuses changed profile', {ready:true,changed:true}, 409],
  ['ready refuses LINE', {ready:true,line:true}, 409],
  ['ready refuses changed path', {ready:true,payload:{...readyMatch,path:'Other'}}, 409],
  ['ready refuses another owner', {ready:true,records:[blank,{...model,id:'rec99999999999999'}]}, 409],
  ['ready refuses existing drive', {ready:true,records:[model]}, 409],
  ['ready requires confirmation', {ready:true,payload:{...readyMatch,confirm:false}}, 400],
  ['ready refuses stale pending action', {ready:true,payload:match}, 409],
  ['ready refuses changed status', {ready:true,transition:true}, 409],
  ['ready already attached does not write', {ready:true,same:true,records:[{id:model.id,fields:folder}]}, 200],
  ['only private search results', {payload:search}, 200],
  ['search requires owner', {payload:search, actor:{role:'admin'}}, 403],
  ['matching requires owner', {actor:{role:'admin'}}, 403],
  ['no confirmation', {payload:{...match,confirm:false}}, 400],
  ['folder changed', {payload:{...match,name:'Other'}}, 409],
  ['not private', {type:'public_model'}, 409],
  ['no profile', {records:[]}, 409],
  ['multiple profiles', {records:[model,model]}, 409],
  ['already linked', {linked:true}, 409],
  ['linked while checking', {concurrent:true}, 409],
  ['links existing record and adds note only', {}, 200],
]) test(label, async () => {
  const writes = [];
  let reads = 0;
  const env = installReviewTestCoordinator({
    AIRTABLE_API_KEY:'fixture',
    MODEL_DRIVE_DIRECTORY:{fetch:async req => Response.json(req.method === 'GET'
      ? {ok:true,items:[folder,{...folder,lane:'public'}]} : {ok:true,item:folder})},
    AIRTABLE_FETCH:async (url, init) => {
      const u = new URL(url);
      if (options.ready && u.pathname.endsWith('/'+model.id)) {
        if (init.method === 'GET') return Response.json({id:model.id,fields:options.line?{fld2ywTFI6MZhX6PV:'fixture'}:{}});
        assert.equal(init.method,'PATCH');
        const fields = JSON.parse(init.body).fields;
        writes.push(fields);
        return Response.json({id:model.id,fields});
      }
      if (init.method === 'PATCH') {
        writes.push(JSON.parse(init.body).fields);
        return Response.json({id:'recApplication123'});
      }
      assert.equal(init.method, 'GET');
      if (u.searchParams.get('filterByFormula')?.includes('drive_folder_id')) {
        return Response.json({records:options.records ?? [model]});
      }
      reads++;
      return Response.json({records:[{id:'recApplication123', fields:{
        [F.applicationType]:options.type ?? 'private_model',
        [F.applicationId]:applicationId,
        [F.reviewStatus]:options.ready?'accepted':'pending_review',
        [F.handoffStatus]:options.ready?(options.transition && reads>1?'linked':'ready'):'not_started',
        [F.canonicalModel]:options.ready?(options.missing?[]:[options.changed && reads>1?'rec99999999999999':model.id]):options.linked || (options.concurrent && reads > 1) ? [model.id] : [],
      }}]});
    },
  });
  const payload = options.payload ?? (options.ready?readyMatch:match);
  const request = new Request(origin+'/v1/admin/model-applications/'+applicationId+'/decision', {
    method:'POST', headers:{origin,'content-type':'application/json'}, body:JSON.stringify(payload),
  });
  const result = await handlePublicModelApplicationReviewRequest(request,env,options.actor ?? owner);
  const data = await result.json();
  assert.equal(result.status,status,JSON.stringify(data));
  if (options.actor) assert.equal(reads,0);
  if (status === 200 && payload === search) assert.equal(data.items.length,1);
  if (status === 200 && options.ready && payload === search) {
    assert.equal(data.model,model.id);
    assert.equal(data.items[0].path,folder.folder_path);
    assert.equal(data.items[0].priority,'primary');
  }
  if (status === 200 && options.ready && payload === readyMatch && !options.same) {
    assert.deepEqual(writes,[{drive_folder_id:match.folder,folder_scope_key:folder.folder_scope_key,
      folder_name:folder.folder_name,source_folder:folder.folder_path,
      drive_folder_url:'https://drive.google.com/drive/folders/'+match.folder}]);
  } else if (status === 200 && payload === match) {
    assert.deepEqual(data,{ok:true,matched:true});
    assert.equal(writes.length,1);
    assert.deepEqual(Object.keys(writes[0]).sort(),[F.canonicalModel,F.notes].sort());
    assert.deepEqual(writes[0][F.canonicalModel],[model.id]);
  } else assert.deepEqual(writes,[]);
});
