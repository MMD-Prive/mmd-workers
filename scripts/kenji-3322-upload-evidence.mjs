import assert from 'node:assert/strict';

const b64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function vlq(n){
  let value=Math.abs(n)*2+(n<0?1:0), out='';
  do {const digit=value%32;value=Math.floor(value/32);out+=b64[digit+(value?32:0)];}while(value);
  return out;
}
// The upstream map predates exact-artifact overlays. Do not shift its
// unverified coordinates. Map surviving lines to the verified baseline
// generated entry instead; changed lines deliberately have no source mapping.
export function alignedSourceMap(baseline,candidate,patches,{file,baselineVersion,pinnedLineRuns}){
  const base=baseline.toString('utf8'), final=candidate.toString('utf8');
  assert.ok(Buffer.from(base).equals(baseline)&&Buffer.from(final).equals(candidate));
  if(pinnedLineRuns!==undefined){
    assert.ok(Array.isArray(pinnedLineRuns)&&pinnedLineRuns.length>0);
    const before=base.split('\n'),after=final.split('\n');
    const rows=Array(after.length).fill('');
    let sourceLast=0,sourceEnd=0,generatedEnd=0;
    for(const run of pinnedLineRuns){
      assert.ok(Array.isArray(run)&&run.length===3&&run.every(Number.isSafeInteger));
      const [generated,original,count]=run;
      assert.ok(generated>=generatedEnd&&original>=sourceEnd&&count>0&&
        generated+count<=after.length&&original+count<=before.length,'invalid source-map run');
      for(let i=0;i<count;i++){
        assert.equal(after[generated+i],before[original+i],'source map maps a changed line');
        rows[generated+i]='AA'+vlq(original+i-sourceLast)+'A';sourceLast=original+i;
      }
      generatedEnd=generated+count;sourceEnd=original+count;
    }
    return Buffer.from(JSON.stringify({version:3,file,sources:['baseline/'+file],
      sourcesContent:[base],names:[],mappings:rows.join(';')})+'\n');
  }
  let cursor=0;
  const origin=base.split('\n').map(line=>{const start=cursor;cursor+=line.length+1;return {line,start};});
  let shifted=base;
  for(const {before,after,offset} of patches){
    assert.equal(shifted.slice(offset,offset+before.length),before);
    const end=offset+before.length;
    for(const row of origin){
      if(row.start<0)continue;
      // Include the terminating LF when determining whether a line survived.
      if(row.start+row.line.length<offset)continue;
      if(row.start>=end)row.start+=after.length-before.length;
      else row.start=-1;
    }
    shifted=shifted.slice(0,offset)+after+shifted.slice(end);
  }
  assert.equal(shifted,final);
  const byStart=new Map(origin.flatMap((r,i)=>r.start<0?[]:[[r.start,{...r,i}]]));
  cursor=0;let last=0;
  const mappings=final.split('\n').map(line=>{
    const row=byStart.get(cursor);cursor+=line.length+1;
    if(!row||row.line!==line||!line.length)return '';
    const segment='AA'+vlq(row.i-last)+'A';last=row.i;return segment;
  }).join(';');
  return Buffer.from(JSON.stringify({version:3,file,sources:[baselineVersion+'/'+file],
    sourcesContent:[base],names:[],mappings}));
}

// Same base and runtime table as admin-worker's canonical Owner controls.
// Credential is injected by the protected job only; this adapter never writes.
export function createKillSwitchReadback(token, request=fetch, now=Date.now){
  assert.ok(token,'existing Airtable read credential unavailable');
  return async()=>{
    const started=now();
    const u=new URL('https://api.airtable.com/v0/appsV1ILPRfIjkaYg/tblPRUGp6AxWMM5gQ');
    u.search=new URLSearchParams({pageSize:'2',maxRecords:'2',filterByFormula:'{scope}="model_keyword_auto_reply"',
      'sort[0][field]':'version','sort[0][direction]':'desc'});
    for(const f of ['scope','enabled_state','version'])u.searchParams.append('fields[]',f);
    const r=await request(u,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)});
    assert.equal(r.status,200,'kill switch GET unavailable');
    const {records}=await r.json();
    assert.ok(Array.isArray(records)&&records.length>0&&records.length<=2,'missing kill switch row');
    const rows=records.map(x=>x?.fields);
    assert.ok(rows.every(x=>x?.scope==='model_keyword_auto_reply'&&Number.isSafeInteger(x.version)&&x.version>0&&
      ['enabled','disabled'].includes(x.enabled_state)),'invalid kill switch row');
    assert.ok(!rows[1]||rows[0].version>rows[1].version,'ambiguous latest kill switch row');
    const checked=now();assert.ok(checked>=started&&checked-started<=5000,'stale kill switch read');
    return {verified:true,enabled:rows[0].enabled_state==='enabled',version:rows[0].version};
  };
}
