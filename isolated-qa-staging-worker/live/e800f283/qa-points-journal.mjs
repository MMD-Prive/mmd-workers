// Isolated QA only. Persist the verified event stream, never a mutable balance.
// GET is read-only. Only the opt-in scheduled handler may checkpoint to R2.
import {qaCustomerLinks,subjectDigest} from './private-handoff/customer-identity.mjs';
import {qaReceiptOwner} from './qa-linked-receipt.mjs';

const audit='care-back-qa/v1/grant-audit/20261127-cc07/';
const root='points-accrual/v1/';
const refs=['QA-CB-STD-20261125-CC07','QA-CB-PRE-20261015-CC07'];
const journalKey='points-journal/v2/isolated-pair.json';
const valid=ok=>{if(!ok) throw Error('inconsistent QA points evidence')};
const refOk=r=>typeof r==='string' && /^QA-[A-Z0-9][A-Z0-9-]{1,79}$/.test(r) && !r.includes('QA-P08');
const cents=n=>{
  const c=Math.round(n*100);
  valid(Number.isSafeInteger(c) && c>0 && c/100===n);
  return c;
};
const instant=s=>{
  valid(typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) &&
    new Date(s.slice(0,10)).toISOString().slice(0,10)===s.slice(0,10) && Date.parse(s)<=Date.now());
  return Date.parse(s);
};
const sameOwner=(a,b)=>a.accountKey===b.accountKey && a.memberId===b.memberId;

async function list(store,prefix,signal) {
  const rows=[], cursors=new Set();
  let cursor;
  do {
    signal?.throwIfAborted();
    const page=await store.list({prefix,limit:1000,cursor});
    valid(Array.isArray(page.objects));
    for(const item of page.objects){
      valid(item.key.startsWith(prefix));
      rows.push(item);
    }
    if(!page.truncated)break;
    cursor=page.cursor;
    valid(typeof cursor==='string' && cursor && !cursors.has(cursor));
    cursors.add(cursor);
  } while(cursor);
  valid(new Set(rows.map(r=>r.key)).size===rows.length);
  return rows;
}
async function batches(rows,read,signal){
  const results=[];
  for(let i=0;i<rows.length;i+=5){
    signal?.throwIfAborted();
    results.push(...await Promise.all(rows.slice(i,i+5).map(read)));
  }
  return results;
}
async function get(store,item){
  const file=await store.get(item.key);
  valid(file && (!item.etag || file.etag===item.etag));
  return file.json();
}
async function evidenceIds(payment,proof){
  const keys=[];
  for(const [name,id] of [['payment',payment?.id],['proof',proof?.id]]){
    if(id===undefined)continue;
    valid(typeof id==='string' && id.length>0 && id===id.trim());
    keys.push(await subjectDigest(name+':'+id));
  }
  return keys;
}
async function parseEvent(raw,ref,owner,baseline){
  valid(refOk(ref) && sameOwner(raw.owner,owner) && raw.openingHash===baseline);
  const {verified:v}=raw;
  valid(v.synthetic===true && v.environment==='isolated-qa');
  if(v.adjustment){
    const a=v.adjustment;
    valid(a.status==='verified' && a.member_id===owner.memberId && a.ref===ref &&
      refOk(a.payment_ref) && !refs.includes(a.payment_ref) && a.payment_ref!==ref &&
      ['refund','reversal'].includes(a.kind) && !v.payment && !v.proof);
    return {ref,kind:a.kind,target:a.payment_ref,cents:cents(a.amount_thb),at:instant(a.verified_at)};
  }
  const {account,payment,proof}=v,p=payment.fields,q=proof.fields;
  valid(account.id && account.fields.member_id===owner.memberId && p.member_id===owner.memberId &&
    p.payment_ref===ref && q.payment_ref===ref && (q.member_id===undefined || q.member_id===owner.memberId) &&
    [p,q].every(f=>Array.isArray(f.member)&&f.member.length===1&&f.member[0]===account.id) &&
    p['Payment Status']==='paid' && p['Verification Status']==='verified' && q.status==='verified' &&
    (p.status===undefined || p.status==='paid') && ['membership','deposit','full'].includes(p.payment_stage) &&
    !p.refunded && !q.refunded && !p.reversed && !q.reversed && p.amount_thb===q.amount_thb);
  const at=instant(q.verified_at);
  valid(instant(p['Payment Date'])<=at);
  return {ref,kind:'earn',at,cents:cents(p.amount_thb),stage:p.payment_stage,ids:await evidenceIds(payment,proof)};
}
async function inventory(store,owners,signal){
  // Check reference collisions using key metadata, before loading any body.
  const [auditRows,rows]=await Promise.all([audit,root].map(p=>list(store,p,signal)));
  const objects=new Map(auditRows.map(x=>[x.key,x]));
  const sources=[],streams=new Map();
  for(const item of rows){
    const [key,name,...rest]=item.key.slice(root.length).split('/');
    const i=owners.findIndex(o=>o.accountKey===key);
    if(i<0 && !/^[a-f0-9]{64}$/.test(key))continue;
    valid(!rest.length && name?.endsWith('.json'));
    const ref=name.slice(0,-5);
    valid(refOk(ref));
    if(streams.has(ref))valid(i<0 && !owners.some(o=>o.accountKey===streams.get(ref)));
    streams.set(ref,key);
    if(i>=0)sources.push({item,ref,i});
  }
  for(const item of auditRows){
    if(!item.key.endsWith('/verified-payment.json'))continue;
    const ref=item.key.slice(audit.length,-'/verified-payment.json'.length);
    if(refs.includes(ref))continue;
    const link=objects.get(audit+ref+'/receipt-owner.json');
    valid(link && refOk(ref));
    sources.push({item,ref,link,stream:streams.get(ref)});
  }
  return sources;
}
function fingerprint(sources){
  return JSON.stringify(sources.map(s=>[s.item.key,s.item.etag,s.link?.etag]));
}
function byTime(a,b){
  return a.at-b.at || Number(b.kind==='earn')-Number(a.kind==='earn') || (a.ref<b.ref?-1:a.ref>b.ref?1:0);
}

async function collect(store,owners,old,signal){
  const sources=await inventory(store,owners,signal);
  const prior=new Map((old?.sources??[]).map(s=>[s.key,s]));
  const current=await batches(sources,async({item,link,ref,i,stream})=>{
    const saved=prior.get(item.key);
    if(saved){
      // Journal sources are immutable. Corrections have their own references.
      valid((!stream||saved.owner===stream) && item.etag && saved.etag===item.etag && saved.link===link?.etag);
      prior.delete(item.key);
      return saved;
    }
    let owner;
    if(link){
      owner=await get(store,link);
      valid(!stream || stream===owner.accountKey);
      i=owners.findIndex(o=>sameOwner(o,owner));
      if(i<0){
        valid(owners.every(o=>o.accountKey!==owner.accountKey && o.memberId!==owner.memberId));
        return null;
      }
    }
    const scope=owners[i];
    if(link && scope.legacy)valid(scope.baseline==='1099ae06f95966a66a3d7bc4a6e6883e70702b80b4db1157a7c3354c497a5ae4');
    signal?.throwIfAborted();
    const value=await get(store,item);
    const raw=link?{owner,verified:value,openingHash:scope.baseline}:value;
    const event=await parseEvent(raw,ref,scope,scope.baseline);
    valid(!refs.includes(ref) || ref===scope.ref);
    if(ref!==scope.ref)valid(event.at>=Date.parse('2026-12-12T19:16:00Z'));
    return {key:item.key,etag:item.etag,link:link?.etag,owner:scope.accountKey,event};
  },signal);
  valid(!prior.size);
  const entries=current.filter(Boolean);
  const seen=new Map(),byEvidence=new Map();
  for(const {owner,event} of entries){
    for(const id of event.ids??[]){
      valid(!byEvidence.has(id) || byEvidence.get(id)===event.ref);
      byEvidence.set(id,event.ref);
    }
    const tuple=JSON.stringify([owner,event]);
    valid(!seen.has(event.ref)||seen.get(event.ref)===tuple);
    seen.set(event.ref,tuple);
  }
  return {entries,sources};
}

function net(entries,key){
  const events=new Map(entries.filter(s=>s.owner===key).map(s=>[s.event.ref,s.event]));
  const ordered=[...events.values()].sort(byTime);
  const paid=new Map();
  for(const e of ordered){
    if(e.kind==='earn'){paid.set(e.ref,{...e});continue}
    const target=paid.get(e.target);
    valid(target && e.at>=target.at && e.cents<=target.cents &&
      (e.kind==='refund'||(e.kind==='reversal'&&e.cents===target.cents)));
    target.cents-=e.cents;
    target.adjusted=true;
  }
  return [...paid.values()];
}
async function load(store){
  const object=await store.get(journalKey);
  if(!object)return {};
  const {book,digest}=await object.json();
  valid(book && digest===await subjectDigest(JSON.stringify(book)));
  valid(object.etag && book.version===2 && Array.isArray(book.owners) && book.owners.length===2 &&
    Array.isArray(book.sources) && new Set(book.sources.map(s=>s.key)).size===book.sources.length);
  return {book,etag:object.etag};
}
async function scopeFor(payment,opening){
  return {accountKey:payment.accountKey,memberId:payment.memberId,ref:payment.ref,
    baseline:await subjectDigest(JSON.stringify(opening)),legacy:!!opening?.entries};
}

// Only after ownership and receipt verification. Keep the current inventory
// check after both reads, so a stale or conflicting journal cannot pass.
export function readOpeningAndJournal(store,accountKey){
  return Promise.all([store.get('kenji-cta/home/v1/'+accountKey+'/points.json'),load(store)]);
}
export async function readJournal(store,payment,opening,signal,journal){
  const [scope,{book}]=await Promise.all([scopeFor(payment,opening),journal ?? load(store)]);
  if(book)valid(book.owners.some(o=>sameOwner(o,scope) && o.baseline===scope.baseline && o.ref===scope.ref));
  // Query only this account's private stream. Use saved fingerprints to
  // reject conflicting references, including those owned by the other account.
  const prior=book?.sources.filter(s=>s.owner===scope.accountKey)??[];
  const {entries}=await collect(store,[scope],{sources:prior},signal);
  const other=book?.sources.filter(s=>s.owner!==scope.accountKey)??[];
  const seen=new Set(other.flatMap(s=>[s.event.ref,...(s.event.ids??[])]));
  for(const {event} of entries){
    valid(!seen.has(event.ref));
    if(event.ref!==payment.ref)valid(!(event.ids??[]).some(id=>seen.has(id)||payment.evidenceIds?.includes(id)));
  }
  return net(entries,scope.accountKey);
}

// No client-supplied IDs, no HTTP writer. The scheduled sync is disabled by
// default and never modifies source evidence, membership or opening balances.
export async function syncPointsJournal(env){
  if(env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||env.QA_POINTS_SYNC!=='true')return 'disabled';
  const store=env.QA_STORAGE,links=qaCustomerLinks(env);
  valid(links.length===2 && links[0][1]==='qa-private-line-fixture' &&
    links[1][1]==='qa-private-line-second-fixture' && links[0][0].toLowerCase()!==links[1][0].toLowerCase());
  for(let attempt=0;attempt<3;attempt++){
    const {book,etag}=await load(store);
    const owners=await Promise.all(links.map(async ([subject],i)=>{
      const key=await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject));
      const owner=await qaReceiptOwner(store,i===0,key);
      const obj=await store.get('kenji-cta/home/v1/'+key+'/points.json');
      valid(obj || i===1);
      return scopeFor(owner,obj?await obj.json():null);
    }));
    if(book)valid(JSON.stringify(book.owners)===JSON.stringify(owners));
    const {entries,sources}=await collect(store,owners,book);
    valid(entries.every(e=>e.etag));
    const reserved=new Map();
    for(const owner of owners){
      const v=await (await store.get(audit+owner.ref+'/verified-payment.json')).json();
      valid(v.synthetic===true && v.environment==='isolated-qa' &&
        v.account.fields.member_id===owner.memberId && v.payment.fields.payment_ref===owner.ref &&
        v.proof.fields.payment_ref===owner.ref);
      for(const id of await evidenceIds(v.payment,v.proof)){
        valid(!reserved.has(id));reserved.set(id,owner.ref);
      }
    }
    for(const {event} of entries){
      valid((event.ids??[]).every(id=>!reserved.has(id)||reserved.get(id)===event.ref));
    }
    for(const owner of owners)net(entries,owner.accountKey);
    const next=JSON.stringify({version:2,owners,sources:entries});
    if(book && JSON.stringify(book)===next)return 'unchanged';
    if(fingerprint(sources)!==fingerprint(await inventory(store,owners)))continue;
    const onlyIf=etag?{etagMatches:etag}:new Headers({'If-None-Match':'*'});
    const envelope=JSON.stringify({book:JSON.parse(next),digest:await subjectDigest(next)});
    if(await store.put(journalKey,envelope,{onlyIf}))return 'saved';
  }
  throw Error('QA points journal changed during sync');
}
