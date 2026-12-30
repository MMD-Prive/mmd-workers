const assert = require('node:assert/strict');
const { test } = require('node:test');
const api = require('./customer-payment-access.js');
const token = 'synthetic.' + 'a'.repeat(64);
const fixture = () => ({ ok:true, authority:'payments-worker', schema:'mmd_payment_instructions_v1', available:true, stage:'final', amount_due_thb:14000, instructions:{
  promptpay:{enabled:true,qr_url:'https://qr.example.invalid/14000.00.png',qr_strategy:'dynamic_amount',amount_entry:'embedded'},
  bank_transfer:{enabled:true,bank_name_th:'TEST BANK',account_name_th:'TEST RECEIVER',account_number:'0000000000'}
}});
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attrs={};this.handlers={};this.textContent='';this.hidden=false;this.parentNode=null;}
  append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children=n.parentNode.children.filter(x=>x!==n);n.parentNode=this;this.children.push(n);}}
  appendChild(n){this.append(n);return n;}
  prepend(n){this.append(n);this.children=[n,...this.children.filter(x=>x!==n)];}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];if(k==='src'||k==='href')delete this[k];}
  addEventListener(k,fn){this.handlers[k]=fn;}
  querySelector(sel){return nodes(this).find(n=>n!==this&&(sel.startsWith('#')?n.id===sel.slice(1):Object.hasOwn(n.attrs,sel.slice(1,-1))))||null;}
  click(){return this.handlers.click?.();}
}
function nodes(root){return[root,...root.children.flatMap(nodes)];}
function setup(paymentPage=false){
  const root=new Element('div');root.id=paymentPage?'mmd-payment-confirmation':'mmd-job-confirm-v16';const head=new Element('head');
  const env={document:{getElementById:id=>nodes(root).find(n=>n.id===id)||null,createElement:t=>new Element(t),head},location:{href:'https://mmdbkk.com/sigil/confirm/job-confirmation?t='+token},AbortController,setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}},fetch:async()=>({ok:true,json:async()=>fixture()})};
  if(paymentPage)env.location.href=env.location.href.replace('job-confirmation','payment-confirmation');
  api.mount(env);const card=nodes(root).find(n=>n.id==='mmd-customer-payment-access');
  return {env,card,button:card.children.find(n=>n.tagName==='button'),amount:card.querySelector('[data-mmd-pay-amount]'),qr:card.querySelector('[data-mmd-pay-qr]'),bank:card.children.find(n=>n.tagName==='div')};
}
test('confirmation uses one signed link for both options and never keeps a stale QR',async()=>{
  const h=setup(true), fold=h.card.parentNode;
  const payFull=h.card.querySelector('[data-mmd-full-choice]');
  assert.equal(payFull.hidden,true);
  const calls=[];
  let stage='deposit', fail=false;
  h.env.fetch=async(url,init)=>{
    const request=JSON.parse(init.body);
    calls.push(request);
    if(fail) return {ok:false,status:409};
    if(url.endsWith('/payment-choice')){
      if(request.choice!=='options') stage=request.choice;
      return {ok:true,json:async()=>({ok:true,authority:'payments-worker',schema:'customer_payment_choice_v1',
        payment_ref:'pay_fixture',payment_stage:stage,choice:request.choice,
        deposit_thb:1000,full_thb:5000,amount_due_thb:stage==='full'?5000:1000})};
    }
    const amount=stage==='full'?5000:1000;
    const data=fixture();data.stage=stage;data.amount_due_thb=amount;data.payment_ref='pay_fixture';
    data.instructions.promptpay.qr_url='https://qr.example.invalid/'+amount+'.00.png';
    return {ok:true,json:async()=>data};
  };
  fold.open=true;
  await fold.handlers.toggle();
  assert.match(payFull.textContent,/100%.*5,000/);
  assert.match(h.button.textContent,/1,000/);
  assert.equal(h.qr.hidden,true);
  await h.button.click();
  assert.match(h.qr.children[0].src,/1000\.00\.png$/);
  const upgrade=payFull.click();
  assert.equal(h.qr.hidden,true);
  await upgrade;
  assert.match(h.qr.children[0].src,/5000\.00\.png$/);
  assert.deepEqual(calls[2],{t:token,expected_role:'customer',choice:'full'});
  assert.equal(payFull.hidden,true);
  assert.match(h.button.textContent,/5,000/);
  await h.button.click();
  assert.equal(calls.some(c => c.choice === 'deposit'),false);
  fail=true;
  await h.button.click();
  assert.equal(h.qr.hidden,true);
  assert.equal(h.qr.children[0].src,undefined);
});
test('explicit reveal shows final 14,000 amount with server URL, bank and embedded-amount caption',async()=>{
  const h=setup();assert.equal(h.amount.hidden,true);assert.equal(h.qr.hidden,true);assert.equal(h.bank.hidden,true);
  await h.button.click();assert.equal(h.amount.hidden,false);assert.match(h.amount.textContent,/ยอดคงเหลือ.*14,000\.00/);assert.equal(h.qr.hidden,false);assert.equal(h.qr.children[0].src,fixture().instructions.promptpay.qr_url);assert.match(h.qr.children[1].textContent,/QR ระบุยอด/);assert.equal(h.qr.children.length,2);assert.equal(nodes(h.qr).some(n=>n.tagName==='a'),false);assert.equal(nodes(h.card).some(n=>n.textContent.includes(fixture().instructions.promptpay.qr_url)),false);assert.equal(h.bank.hidden,false);
});
test('static QR explicitly instructs customer to enter amount rather than claiming embedded amount',async()=>{
  const h=setup(),f=fixture();f.instructions.promptpay.qr_strategy='static_url';f.instructions.promptpay.amount_entry='customer_manual';h.env.fetch=async()=>({ok:true,json:async()=>f});await h.button.click();assert.match(h.qr.children[1].textContent,/ต้องกรอกยอดเอง/);
});
test('pending final evidence clears previously displayed QR and bank so stale payment cannot be reused',async()=>{
  const h=setup();await h.button.click();h.env.fetch=async()=>({ok:true,json:async()=>({...fixture(),available:false,reason:'proof_received_waiting_verification'})});await h.button.click();assert.equal(h.qr.hidden,true);assert.equal(h.qr.children[0].src,undefined);assert.equal(h.amount.hidden,true);assert.equal(h.bank.hidden,true);
});
test('verified, no-due and unavailable states never include a QR in the view model',()=>{
  for(const reason of ['payment_verified','no_amount_due','payment_not_accepting']){const r=api.paymentView({...fixture(),available:false,reason});assert.equal(r.qr,undefined);assert.equal(r.bank,null);}
});
test('QR is independent from disabled bank transfer; neither bank nor QR destination is guessed',()=>{
  const f=fixture();f.instructions.bank_transfer.enabled=false;const v=api.paymentView(f);assert.equal(v.bank,null);assert.equal(v.qr.url,f.instructions.promptpay.qr_url);
  f.instructions.promptpay.enabled=false;assert.equal(api.paymentView(f).qr,null);
});
test('unsafe QR URLs or nonpositive amounts are never loaded',()=>{
  for(const raw of ['javascript:alert(1)','http://qr.example.invalid/qr','https://user:password@qr.example.invalid/qr']){const f=fixture();f.instructions.promptpay.qr_url=raw;assert.equal(api.paymentView(f).qr,null);}
  for(const amount of [null,0,-1,'not a number'])assert.equal(api.paymentView({...fixture(),amount_due_thb:amount}).qr,null);
  assert.throws(()=>api.paymentView({...fixture(),authority:'browser'}));
});
test('broken QR image has readable fallback while verified bank details remain usable',async()=>{
  const h=setup();await h.button.click();h.qr.children[0].onerror();assert.equal(h.qr.children[0].hidden,true);assert.match(h.qr.children[1].textContent,/โหลดรูป QR ไม่สำเร็จ/);assert.equal(h.bank.hidden,false);
});
test('customer picks 30% / 50% / 100% deposit, can change back, and every amount is read back from the server',async()=>{
  const h=setup(true), fold=h.card.parentNode;
  const options=[{choice:'deposit',percent:null,amount_thb:1000},{choice:'deposit_30',percent:30,amount_thb:1500},
    {choice:'deposit_50',percent:50,amount_thb:2500},{choice:'full',percent:100,amount_thb:5000}];
  let selected='deposit', skewAmount=false;
  const calls=[];
  h.env.fetch=async(url,init)=>{
    const request=JSON.parse(init.body);calls.push(request);
    const amountOf=c=>options.find(o=>o.choice===c).amount_thb;
    if(url.endsWith('/payment-choice')){
      if(request.choice!=='options') selected=request.choice;
      return {ok:true,json:async()=>({ok:true,authority:'payments-worker',schema:'customer_payment_choice_v1',
        payment_ref:'pay_fixture',payment_stage:selected==='full'?'full':'deposit',choice:request.choice,selected_choice:selected,
        deposit_thb:1000,full_thb:5000,options,amount_due_thb:amountOf(selected)})};
    }
    const data=fixture();data.stage=selected==='full'?'full':'deposit';
    data.amount_due_thb=amountOf(selected)+(skewAmount?1:0);data.payment_ref='pay_fixture';
    data.instructions.promptpay.qr_url='https://qr.example.invalid/'+data.amount_due_thb+'.00.png';
    return {ok:true,json:async()=>data};
  };
  fold.open=true;await fold.handlers.toggle();
  const list=h.card.querySelector('[data-mmd-choice-list]');
  const btn=c=>c==='full'?h.card.querySelector('[data-mmd-full-choice]'):nodes(h.card).find(n=>n.attrs['data-mmd-choice']===c);
  assert.match(h.button.textContent,/ชำระมัดจำ · ฿1,000/);
  assert.equal(list.hidden,false);
  assert.equal(btn('deposit').hidden,true);
  assert.match(btn('deposit_30').textContent,/30%.*1,500/);
  assert.match(btn('deposit_50').textContent,/50%.*2,500/);
  assert.match(btn('full').textContent,/100%.*5,000/);
  assert.equal(btn('full').hidden,false);

  await btn('deposit_50').click();
  assert.deepEqual(calls.at(-2),{t:token,expected_role:'customer',choice:'deposit_50'});
  assert.match(h.qr.children[0].src,/2500\.00\.png$/);
  assert.match(h.button.textContent,/50%.*2,500/);
  assert.equal(btn('deposit_50').hidden,true);
  assert.equal(btn('deposit').hidden,false);
  await btn('deposit').click();
  assert.match(h.qr.children[0].src,/1000\.00\.png$/);
  assert.match(h.button.textContent,/ชำระมัดจำ · ฿1,000/);
  await btn('full').click();
  assert.match(h.qr.children[0].src,/5000\.00\.png$/);
  assert.equal(btn('full').hidden,true);
  assert.equal(list.hidden,false);

  // Switching back from full must restore the agreed deposit, not the last extra amount.
  assert.equal(btn('deposit').hidden,false);
  await btn('deposit').click();
  assert.deepEqual(calls.at(-2),{t:token,expected_role:'customer',choice:'deposit'});
  assert.match(h.qr.children[0].src,/1000[.]00[.]png$/);
  assert.match(h.button.textContent,/ชำระมัดจำ · ฿1,000/);
  assert.equal(btn('deposit').hidden,true);
  for(const choice of ['deposit_30','deposit_50','full']) assert.equal(btn(choice).hidden,false);

  // A server view that disagrees with the chosen amount never shows a QR.
  await btn('deposit_30').click();
  skewAmount=true;
  await btn('deposit_50').click();
  assert.equal(h.qr.hidden,true);
  assert.equal(h.qr.children[0].src,undefined);
});
