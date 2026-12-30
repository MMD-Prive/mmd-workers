import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { handleCreateJobWorkerPage } from '../src/create-job-worker-page.js';
async function page() {
  const html=await handleCreateJobWorkerPage(new Request('https://mmdbkk.com/internal/admin/jobs/create-job')).text();
  const dom=new JSDOM(html,{url:'https://mmdbkk.com/internal/admin/jobs/create-job',runScripts:'dangerously',beforeParse(w){w.scrollTo=()=>{};w.fetch=async()=>{throw Error('No business requests allowed')};}});
  const w=dom.window,d=w.document,$=id=>d.getElementById(id);
  const fill=(id,value)=>{ $(id).value=value;$(id).dispatchEvent(new w.Event('input',{bubbles:true}));$(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
  const radio=d.querySelector('input[name="visibility"][value="public"]');radio.checked=true;radio.dispatchEvent(new w.Event('change',{bubbles:true}));
  fill('modelWorkLane','public_model');fill('amount','4123');
  return {dom,w,d,$,fill,choose:p=>d.querySelector('[data-public-deposit="'+p+'"]').click()};
}
test('Public defaults to 20% and uses post-discount total including travel without 500-step rounding',async()=>{
  const h=await page();assert.equal(h.d.querySelector('[data-public-deposit="20"]').getAttribute('aria-checked'),'true');
  h.$('travelEnabled').checked=true;h.$('travelEnabled').dispatchEvent(new h.w.Event('change',{bubbles:true}));h.fill('travel','500');
  assert.match(h.$('publicDepositPreview').textContent,/925/);
  h.fill('discType','manual');h.fill('discManual','123');h.fill('discKind','discount');h.fill('discReason','agreed');
  assert.match(h.$('publicDepositPreview').textContent,/900/);h.dom.window.close();
});
test('Public percent choices enforce 500 minimum but zero remains allowed',async()=>{
  const h=await page();h.fill('amount','4000');
  for(const [p,amount] of [[0,'ไม่เก็บมัดจำ'],[10,'500'],[20,'800'],[30,'1,200'],[50,'2,000']]){h.choose(p);assert.ok(h.$('publicDepositPreview').textContent.includes(amount));}
  h.dom.window.close();
});
test('Typed baht deselects all buttons, validates inline and blocks Next; buttons clear it',async()=>{
  const h=await page();h.fill('amount','4000');
  for(const input of ['','0','499','500.5','4000','4001']){h.fill('curatedDeposit',input);assert.ok(h.$('publicDepositError').textContent);assert.equal(h.$('next5').disabled,true);assert.equal(h.d.querySelectorAll('[data-public-deposit][aria-checked="true"]').length,0);}
  for(const input of ['500','1234','3999']){h.fill('curatedDeposit',input);assert.equal(h.$('publicDepositError').textContent,'');assert.equal(h.$('next5').disabled,false);assert.ok(h.$('publicDepositPreview').textContent.includes(Number(input).toLocaleString('th-TH')));}
  h.choose(20);assert.equal(h.$('curatedDeposit').value,'');assert.equal(h.d.querySelector('[data-public-deposit="20"]').getAttribute('aria-checked'),'true');h.dom.window.close();
});
test('Balance timing remains explicit per job and invalid terms cannot advance',async()=>{
  const h=await page();h.fill('curatedDeposit','1234');h.$('next5').click();assert.match(h.$('priceNotice').textContent,/เลือกเวลาชำระยอดคงเหลือ/);
  h.fill('curatedBalanceDue','after_work');h.$('next5').click();assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'7');h.dom.window.close();
});
test('Public minimums follow visibility and block 3999 in the pricing step',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());
  const option=n=>h.$('duration').querySelector('[value="'+n+'"]');
  for(const n of [90,120,150]) assert.equal(option(n).disabled,true);
  assert.equal(option(180).disabled,false);
  h.fill('curatedBalanceDue','before_start');h.fill('amount','3999');h.$('next5').click();
  assert.match(h.$('priceNotice').textContent,/4,000/);
  h.d.querySelector('[name="visibility"][value="private"]').click();
  assert.equal(option(120).disabled,false);
});

test('Public switches from a typed deposit to 50% and back to 20% at the minimum price',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());
  h.fill('amount','4000');
  h.fill('curatedBalanceDue','before_start');
  h.fill('curatedDeposit','1234');
  for(const [percent,amount] of [[50,'2,000'],[20,'800']]){
    h.choose(percent);
    assert.equal(h.$('curatedDeposit').value,'');
    const selected=h.d.querySelectorAll('[data-public-deposit][aria-checked="true"]');
    assert.equal(selected.length,1);
    assert.equal(selected[0].getAttribute('data-public-deposit'),String(percent));
    assert.ok(h.$('publicDepositPreview').textContent.includes(amount));
    assert.equal(h.$('curatedBalanceDue').value,'before_start');
    assert.equal(h.$('next5').disabled,false);
  }
});
