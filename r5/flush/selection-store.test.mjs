import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {lab} from './lab.mjs';
import {openSelectionStore} from './selection-store.mjs';
import {chosenRow} from './main-asset.mjs';
import {path} from '../profile/mock.mjs';
import {seed} from '../qa/seed.mjs';
import {connect} from '../qa/join.mjs';

async function fixtureStore(t){
  const dir=mkdtempSync(join(tmpdir(),'my-model-selection-')),file=join(dir,'fixture.sqlite');
  const opened=new Set();
  const open=()=>{
    const store=openSelectionStore(file);
    opened.add(store);
    return store;
  };
  const close=store=>{
    opened.delete(store);
    store.close();
  };
  t.after(()=>{
    for(const store of opened)store.close();
    rmSync(dir,{recursive:true,force:true});
  });
  return {open,close};
}

for(const side of ['public','sigil']){
  test(side+' persists one exact selection and visibility revision, then denies revoked media',async t=>{
    const stores=await fixtureStore(t),first=stores.open(),second=stores.open();
    const a=await lab(side,{selectionStore:first}),b=await lab(side,{selectionStore:second});
    seed(a);seed(b);
    const memberPhoto='/my-mmd/home?view=discovery&new_model_photo='+a.id;
    const connected=connect(b);
    assert.equal((await connected.x.call(memberPhoto)).status,404);
    assert.equal(await a.release(a.owner),409);
    assert.equal(a.approve(a.owner),200);
    assert.equal((await b.image()).status,404);
    assert.equal(await b.release(b.owner),200);
    const stamp=(await a.receipt()).first_visible_at;
    assert.equal((await a.image()).status,200);
    assert.equal((await connected.x.call(memberPhoto)).status,200);
    const linked=a.record.fields['MMD — Model Media Assets'];
    a.record.fields['MMD — Model Media Assets']=[...linked,linked[0]];
    assert.equal((await a.save('demo_opening',['premium'],0)).status,409);
    a.record.fields['MMD — Model Media Assets']=linked;
    const denied=await lab(side,{selectionStore:second,approveAccount:false});
    assert.equal((await denied.save('demo_opening',['premium'],0)).status,403);
    const stale=a.record.fields.folder_name;
    a.record.fields.folder_name='Different synthetic folder';
    assert.equal((await a.save('demo_opening',['premium'],0)).status,409);
    assert.equal((await a.image()).status,404);
    a.record.fields.folder_name=stale;
    a.f.identity.accountRef='unrelated';
    assert.equal((await a.save('demo_opening',['premium'],0)).status,403);

    const c=await lab(side,{selectionStore:first});
    const outcomes=await Promise.all([
      c.save('demo_opening',['premium','vip'],0),
      b.save('demo_ask',['premium','first'],0)
    ]);
    assert.deepEqual(outcomes.map(r=>r.status).sort(),[303,409]);
    const winner=outcomes[0].status===303?c:b;
    const selected=winner.entry.main,groups=[...winner.entry.groups],binding=winner.profiles.get(winner.id);
    assert.equal(winner.entry.revision,1);
    assert.equal((await winner.receipt()).first_visible_at,stamp);
    const expectedHash=binding.approvals.get(selected).object.sha256;
    stores.close(first);
    stores.close(second);

    const reopened=stores.open(),d=await lab(side,{selectionStore:reopened});
    seed(d);
    const customer=connect(d);
    assert.equal((await customer.x.call('/api/member/app/model-profile?model='+customer.key)).status,200);
    assert.equal((await d.f.call(path)).status,200);
    assert.equal(d.entry.main,selected);
    assert.deepEqual(d.entry.groups,groups);
    assert.equal(d.entry.revision,1);
    assert.equal(chosenRow(d.profiles.get(d.id),selected).fields.asset_role,'profile_main');
    assert.equal(d.profiles.get(d.id).assets.filter(r=>r.fields.asset_role==='profile_main').length,1);
    const response=await customer.x.call(memberPhoto);
    assert.equal(response.status,200);
    assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),expectedHash);
    assert.equal((await d.save(selected,['vip'],1)).status,303);
    assert.equal((await d.image()).status,404);
    assert.equal((await d.save(selected,['premium'],2)).status,303);
    assert.equal((await d.receipt()).first_visible_at,stamp);

    const other=await lab(side,{selectionStore:stores.open()});
    const secondary=selected==='demo_ask'?'demo_opening':'demo_ask';
    const gallery='/my-mmd/profiles/media?id='+d.id+'&item='+secondary+'&mode=media';
    assert.equal((await customer.x.call(gallery)).status,200);
    assert.equal(other.revoke(other.owner,secondary),200);
    assert.equal((await customer.x.call(gallery)).status,404);
    assert.equal((await d.image()).status,200);
    assert.equal(other.revoke({role:'owner'},selected),403);
    assert.equal(other.revoke(other.owner,selected),200);
    assert.equal(await d.profile(),null);
    assert.equal((await customer.x.call(memberPhoto)).status,404);
    assert.equal((await d.save('demo_dash',['premium'],3)).status,409);
    const revoked=await lab(side,{selectionStore:stores.open()});
    assert.equal((await revoked.image()).status,404);
    assert.equal((await revoked.f.call(path)).status,409);
    assert.equal((await revoked.receipt()).first_visible_at,stamp);
  });

  test(side+' refuses replacement proof and an earlier Owner approval after reopen',async t=>{
    const stores=await fixtureStore(t);
    const a=await lab(side,{selectionStore:stores.open()});
    assert.equal(a.approve(a.owner),200);
    assert.equal(await a.release(a.owner),200);
    assert.equal((await a.save('demo_ask',['premium'])).status,303);
    const stamp=(await a.receipt()).first_visible_at;

    const modified=await lab(side,{selectionStore:stores.open(),ownerPhoto:'opening'});
    assert.equal((await modified.image()).status,404);
    assert.equal((await modified.save('demo_dash',['premium'],1)).status,409);

    const b=await lab(side,{selectionStore:stores.open()});
    const proof=b.profiles.get(b.id).approvals.get('demo_ask');
    proof.customerApproved=false;
    assert.equal((await b.image()).status,404);
    assert.equal((await b.save('demo_opening',['premium'],1)).status,409);
    proof.customerApproved=true;
    const row=b.rows.get(proof.object.key);
    const original=row.bytes;
    row.bytes=Buffer.alloc(original.length);
    assert.equal((await b.image()).status,404);
    row.bytes=original;
    assert.equal((await b.image()).status,200);
    assert.equal(b.revoke(b.owner),200);
    assert.equal((await a.image()).status,404);
    assert.equal(await a.release(a.owner),409);
    assert.equal(b.approve(b.owner),200);
    assert.equal(await b.release(b.owner),200);
    const rereleased=await lab(side,{selectionStore:stores.open()});
    assert.equal((await rereleased.receipt()).first_visible_at,stamp);
    assert.equal((await rereleased.image()).status,404);
  });
}
