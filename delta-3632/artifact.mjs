import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export const read=name=>readFileSync(new URL(name,import.meta.url));
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const mapName='admin-login-hero-worker.js.map';
export function canonical(x) {
  return JSON.stringify(x, (_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
}
export function projection(s,v) {
  const bindings=a=>a.map(b=>b.type.startsWith('secret')?{name:b.name,type:b.type}:b)
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const b=bindings(s.bindings), runtime=v.resources.script_runtime;
  if(new Set(b.map(x=>x.name)).size!==b.length || canonical(b)!==canonical(bindings(v.resources.bindings))) throw Error('binding drift');
  if(!b.some(x=>x.name==='KENJI_PAYMENT_QA_EVIDENCE' && x.type==='service' &&
    x.service==='mmd-isolated-qa-staging' && x.entrypoint==='KenjiPaymentQaEvidence' && x.environment==='production')) throw Error('QA binding');
  for(const k of ['compatibility_date','compatibility_flags','usage_model'])
    if(canonical(s[k]??[])!==canonical(runtime[k]??[])) throw Error('runtime drift');
  const {annotations,bindings:unused,...settings}=s;
  return canonical({settings,runtime,bindings:b});
}

function vlq(n){
  let value=n*2, out='';
  do {
    const digit=value%32;
    value=Math.floor(value/32);
    out+='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'[digit+(value?32:0)];
  }while(value);
  return out;
}
// Map only whole, untouched lines. No guesses about original authored sources.
export function build(base,d){
  assert.equal(sha(base),d.baseline.full);
  const chunks=[], mapped=[], reverse=[];
  let cursor=0,generated=0,original=0,shift=0;
  const lines=b=>b.toString().split('\n').length-1;
  function unchanged(end){
    const bytes=base.subarray(cursor,end);
    let n=lines(bytes);
    for(let i=0;i<n;i++){
      if(i || (cursor===0 || base[cursor-1]===10) && (generated===0 || chunks.at(-1)?.at(-1)===10))
        mapped[generated+i]=original+i;
    }
    generated+=n;original+=n;chunks.push(bytes);
  }
  for(const e of d.edits){
    const before=Buffer.from(e.before),after=Buffer.from(e.after);
    assert(Number.isInteger(e.offset)&&e.offset>=cursor&&e.offset>=d.baseline.start);
    assert(e.offset+before.length<=d.baseline.start+d.baseline.sizeSec);
    assert(base.subarray(e.offset,e.offset+before.length).equals(before));
    unchanged(e.offset);
    chunks.push(after);generated+=lines(after);original+=lines(before);
    reverse.unshift([e.offset+shift,before,after]);
    shift+=after.length-before.length;cursor=e.offset+before.length;
  }
  unchanged(base.length);
  const code=Buffer.concat(chunks);
  assert.equal(sha(code),d.candidate_sha256);
  let restored=code;
  for(const [i,b,a] of reverse){
    assert(restored.subarray(i,i+a.length).equals(a));
    restored=Buffer.concat([restored.subarray(0,i),b,restored.subarray(i+a.length)]);
  }
  assert(restored.equals(base));
  const old=base.toString().split('\n'), next=code.toString().split('\n');
  assert(next.includes('//# sourceMappingURL='+mapName));
  let last=0,count=0;
  const mappings=next.map((line,i)=>{
    const j=mapped[i];
    if(j===undefined)return '';
    assert(line===old[j] && j>=last);
    const segment='AA'+vlq(j-last)+'A';
    last=j;count++;return segment;
  }).join(';');
  const map=Buffer.from(JSON.stringify({version:3,file:'worker.js',sources:['baseline/'+d.version+'/worker.js'],names:[],mappings})+'\n');
  return {code,map,count,total:next.length};
}
