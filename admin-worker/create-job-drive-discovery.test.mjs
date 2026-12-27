import test from 'node:test';
import assert from 'node:assert/strict';
import {createCredentialBoundAdminSession} from './src/credential-bound-admin-session.js';
import {handleCreateJobDriveDiscovery,isCreateJobDriveDiscoveryRequest,resolveChosenJobPartner,readModelSources,listWorkingPartners,driveSearchErrorCode} from './src/create-job-drive-discovery.js';
const origin='https://www.mmdbkk.com';
const env={ADMIN_LOGIN_CREDENTIAL:'test',ADMIN_SESSION_SECRET:'test-secret',AIRTABLE_API_KEY:'test',AIRTABLE_BASE_ID:'appTest'};
const folder={drive_folder_id:'folderBrew1234567',folder_name:'Brew TN',folder_path:'MMD Private Models/Standard Package/Straight/Brew TN',folder_scope_key:'private:drive:folderBrew1234567',lane:'private',drive_folder_url:'https://drive.google.com/drive/folders/folderBrew1234567'};
async function request(path,method='GET',body,role='admin') {
  const token=await createCredentialBoundAdminSession(new Request(origin),{id:'per',role},env);
  return new Request(origin+path,{method,headers:{Cookie:`mmd_admin_gate_v1=${token}`,Origin:origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
}
function mock(fn) {const old=globalThis.fetch;globalThis.fetch=fn;return ()=>{globalThis.fetch=old;};}
test('Drive discovery never reads/writes Airtable and ignores all option filters',async()=>{
  const restore=mock(()=>{throw Error('Airtable must not be accessed');});let calls=0;
  try {
    const live={...env,MODEL_DRIVE_DIRECTORY:{fetch:async req=>{calls++;const u=new URL(req.url);assert.equal(u.pathname,'/__internal/model-drive/search');assert.equal(u.searchParams.get('q'),'brew');assert.equal(u.searchParams.get('lane'),'all');return Response.json({ok:true,items:[folder]});}}};
    const res=await handleCreateJobDriveDiscovery(await request('/v1/admin/models/search?discovery=drive&q=brew&mk=1&burn=1&service_options=group'),live);
    assert.equal(res.status,200);const out=await res.json();assert.equal(out.items[0].model_name,'Brew TN');assert.equal(out.items[0].model_id,'');assert.equal(out.airtable_deferred,true);assert.equal(calls,1);
  } finally {restore();}
});
test('Drive outage does not fall back to Airtable',async()=>{
  const restore=mock(()=>{throw Error('no fallback');});try {const live={...env,MODEL_DRIVE_DIRECTORY:{fetch:async()=>Response.json({ok:false},{status:503})}};assert.equal((await handleCreateJobDriveDiscovery(await request('/v1/admin/models/search?discovery=drive&q=brew'),live)).status,503);}finally{restore();}
});
test('expired Drive authorization gives the owner a safe reauthorization signal without Airtable fallback',async()=>{
  const restore=mock(()=>{throw Error('no fallback');});
  try {
    const live={...env,MODEL_DRIVE_DIRECTORY:{fetch:async()=>Response.json({ok:false,error:'model_drive_directory_unavailable',reason_code:'invalid_grant'},{status:503})}};
    const res=await handleCreateJobDriveDiscovery(await request('/v1/admin/models/search?discovery=drive&q=Ice%20T'),live);
    assert.equal(res.status,503);
    assert.deepEqual(await res.json(),{ok:false,error:'drive_model_authorization_required'});
    assert.equal(driveSearchErrorCode({reason_code:'invalid_client'}),'drive_model_configuration_required');
    assert.equal(driveSearchErrorCode({reason_code:'unknown'}),'drive_model_search_unavailable');
  } finally {restore();}
});
test('canonical Airtable matching begins only on explicit selection',async()=>{
  let reads=0;
  const restore=mock(async()=>{reads++;return Response.json({records:[{id:'recBrew00000000001',fields:{working_name:'Brew TN',drive_folder_id:folder.drive_folder_id,status:'Active'}}]});});
  try {const live={...env,MODEL_DRIVE_DIRECTORY:{fetch:async req=>{assert.equal(new URL(req.url).pathname,'/__internal/model-drive/resolve');return Response.json({ok:true,item:folder});}}};const res=await handleCreateJobDriveDiscovery(await request('/v1/admin/models/drive-select','POST',{drive_folder_id:folder.drive_folder_id}),live);assert.equal(res.status,200);assert.equal((await res.json()).item.model_id,'recBrew00000000001');assert.ok(reads>0);}finally{restore();}
});
test('search and selection require credential-bound owner/admin sessions',async()=>{
  assert.equal((await handleCreateJobDriveDiscovery(new Request(origin+'/v1/admin/models/search?discovery=drive&q=brew'),env)).status,401);
  assert.equal((await handleCreateJobDriveDiscovery(await request('/v1/admin/models/search?discovery=drive&q=brew','GET',undefined,'mms_partner'),env)).status,403);
});
test('Create Job model sources alias preserves the owner-only read contract', async () => {
  const restore = mock(async () => Response.json({ records: [] }));
  try {
    for (const prefix of ['/v1/admin/models/sources', '/internal/admin/jobs/create-job/model-sources']) {
      const path = prefix + '?model_record_id=recBrew00000000001';
      const ownerRequest = await request(path, 'GET', undefined, 'owner');
      assert.equal(isCreateJobDriveDiscoveryRequest(ownerRequest), true);
      assert.equal((await handleCreateJobDriveDiscovery(new Request(origin + path), env)).status, 401);
      assert.equal((await handleCreateJobDriveDiscovery(await request(path), env)).status, 403);
      const response = await handleCreateJobDriveDiscovery(ownerRequest, env);
      assert.deepEqual(await response.json(), { ok: true, status: 'unknown', items: [] });
    }
  } finally { restore(); }
});
const partner={id:'recKendo000000001',fields:{fldXb55aiAjNPOUWc:'partner_kendo',fldpJWfASq7PfkMgC:'Kendo',fldajmg66pf2ifGPu:'Active',fldwRzdtIoPbHKr7n:'Recognized'}};
test('dropdown includes only active recognized Partner records and works without a query',async()=>{
  const restore=mock(async()=>Response.json({records:[partner,{...partner,id:'recOther000000001',fields:{...partner.fields,fldajmg66pf2ifGPu:'Archived'}}]}));try {const result=await listWorkingPartners(env);assert.equal(result.length,1);assert.equal(result[0].partner_name,'Kendo');assert.equal(result[0].partner_record_id,partner.id);assert.equal(result[0].partner_type,null);}finally{restore();}
});
test('chosen Partner name comes from a verified Model relationship; free text is rejected', async () => {
  const modelId = 'recBrew00000000001';
  const evidence = [{
    id: 'recReferral00000001',
    fields: { Model: [modelId], Partner: [partner.id], 'Ownership Status': 'Verified' },
  }];
  const live = { ...env, AIRTABLE_TABLE_MODEL_REFERRALS: 'Referrals', AIRTABLE_TABLE_MODEL_PARTNERS: 'Partners' };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ modelId, evidence, partner })));
  const revision = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const restore = mock(async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/Referrals')) return Response.json({ records: evidence });
    assert.ok(path.endsWith('/Partners/' + partner.id), path);
    return Response.json(partner);
  });
  try {
    const selection = { model_source_choice: 'partner', model: { model_id: modelId }, partner_attribution: { partner_record_id: partner.id, partner_name: 'spoof', source_revision: revision } };
    const chosen = await resolveChosenJobPartner(live, selection);
    assert.equal(chosen.partner_name, 'Kendo');
    assert.equal(chosen.model_record_id, modelId);
    await assert.rejects(() => resolveChosenJobPartner(live, { ...selection, model: undefined }), /canonical_model_record_required/);
    await assert.rejects(() => resolveChosenJobPartner(live, { ...selection, partner_attribution: { partner_record_id: partner.id, source_revision: 'stale' } }), /model_partner_source_changed/);
    await assert.rejects(() => resolveChosenJobPartner(live, { ...selection, partner_attribution: { partner_name: 'Kendo' } }), /partner_record_required/);
    assert.deepEqual(await resolveChosenJobPartner(live, { model_source_choice: 'direct' }), { source_kind: 'direct' });
  } finally {
    restore();
  }
});

const referralModel = 'recBrew00000000001';
const approvedReferral = {
  Model: [referralModel], Partner: [partner.id], 'Ownership Status': 'active',
  'Approved At': '2026-11-20T00:00:00.000Z', 'Approved By': 'boss_per',
};
for (const [label, rows, expected] of [
  ['approved active', [approvedReferral], 'verified'],
  ['active without approval evidence', [{...approvedReferral, 'Approved At': undefined, 'Approved By': undefined}], 'review_required'],
  ['blank status', [approvedReferral, {...approvedReferral, 'Ownership Status': ''}], 'review_required'],
  ['conflicting approved partners', [approvedReferral, {...approvedReferral, Partner: ['recOther000000001']}], 'review_required'],
  ['transferred alone', [{...approvedReferral, 'Ownership Status': 'transferred'}], 'unknown'],
  ['revoked alone', [{...approvedReferral, 'Ownership Status': 'revoked'}], 'unknown'],
  ['replacement after transfer', [approvedReferral, {...approvedReferral, Partner: ['recOther000000001'], 'Ownership Status': 'transferred'}], 'verified'],
]) {
  test('Create Job source resolution: ' + label, async () => {
    let partnerReads = 0;
    const restore = mock(async url => {
      const path = new URL(url).pathname;
      if (path.endsWith('/Referrals')) {
        return Response.json({records: rows.map((fields, i) => ({id: 'referral-' + i, fields}))});
      }
      assert.ok(path.endsWith('/Partners/' + partner.id), path);
      partnerReads++;
      return Response.json(partner);
    });
    try {
      const result = await readModelSources({...env, AIRTABLE_TABLE_MODEL_REFERRALS: 'Referrals', AIRTABLE_TABLE_MODEL_PARTNERS: 'Partners'}, referralModel);
      assert.equal(result.status, expected);
      assert.equal(partnerReads, expected === 'verified' ? 1 : 0);
      if (expected === 'verified') {
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].partner_name, 'Kendo');
        assert.match(result.items[0].source_revision, /^[a-f0-9]{64}$/);
      } else assert.deepEqual(result.items, []);
    } finally {
      restore();
    }
  });
}
