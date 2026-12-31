// Offline only. node scripts/check-receipts.mjs <v461.mjs> <v1875.mjs>
import { bases, compose, sha } from './compose-receipts.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
const tmp=mkdtempSync(join(tmpdir(),'mmd-receipt-'));
const at=p=>new URL('../'+p,import.meta.url);
const read=p=>readFileSync(at(p),'utf8');
const out=(p,s)=>writeFileSync(join(tmp,p),s);
const run=(...args)=>execFileSync(process.execPath,[...args],{cwd:tmp,stdio:'inherit'});
const imports = /^import \{ (.+?) \} from ['"]\.\.?\/.*?['"];$/gm;
try {
  out('offline.mjs','globalThis.fetch=async()=>{throw Error("network disabled")};');
  const build=(name,path)=>{
    const src=readFileSync(path,'utf8'), id=bases[name][0];
    assert.throws(()=>compose(name,'wrong',src));
    assert.throws(()=>compose(name,id,src+' '));
    const code=compose(name,id,src);
    console.log(name,sha(code));
    out(name+'.mjs',code);
    execFileSync(process.execPath,['--check',name+'.mjs'],{cwd:tmp});
    return code;
  };
  const baseline=process.argv.includes('--baseline-links');
  const admin=build('admin',process.argv[3]);
  out('admin-instrumented.mjs',admin+'\nexport {handlePaymentReviewRequest,handleMoneyControlWorkerHome,safeQueueItem,inspectPaymentProof,reserveOwnerReceipt,validatedSplit,buildApprovalContext};');
  out('admin-check.mjs',read('scripts/check-admin-split.mjs'));
  run('--import','./offline.mjs','--test','admin-check.mjs');
  const candidate=build('payments',process.argv[2]);
  const pay=baseline?readFileSync(process.argv[2],'utf8'):candidate;
  console.log(baseline?'Unmodified v461 links':'Candidate payments');
  const names=new Set(), tests=[];
  for(const file of ['payments-worker/liff-proof-projection.test.mjs','payments-worker/partner-model-link.test.mjs','payments-worker/model-link-replaced.test.mjs','isolated-qa-staging-worker/qa/kenji-membership/post-payment-projection-3943.mjs']){
    const test=file.split('/').at(-1);
    if(baseline && !test.includes('model-link')) continue;
    const body=read(file).replace(imports,(_,list)=>{
      for(const n of list.split(', ')) names.add(n);
      return "import { "+list+" } from './instrumented.mjs';";
    });
    tests.push(test);
    const pendingCases = !baseline && test==='model-link-replaced.test.mjs' ? `
for (const [label,field,value] of [
  ['cancelled','fldEJ1hmm7KwWuI6q','Cancelled'],['different session','fld2wdhBvc8xrV6y5','sess2'],
  ['final','fldrr9g8ZZjqAbdKQ','final'],['rejected','fldJ7a0Ube9F0bmRy','rejected']
]) test('no held replacement on '+label,async t=>{
  const w=world({paid:false});
  const http=async(input,init)=>{
    const response=await w.http(input,init);
    const url=input instanceof Request?input.url:String(input);
    if(!url.includes('tblWGGJJOx5eBvBZJ'))return response;
    const data=await response.json();
    data.records[0].fields[field]=value;
    return Response.json(data);
  };
  w.env.AIRTABLE_HTTP.fetch=http;
  t.mock.method(globalThis,'fetch',http);
  assert.equal((await w.reissue()).status,409);
  assert.equal(w.writes.length,0);
});` : '';
    out(test,body+pendingCases+(test.startsWith('post-')?'\nconst report=await runSignup22PostPaymentCheck(); if(!report.ok)throw Error(JSON.stringify(report.results)); console.log("Signup22",report.approved_packages,"of",report.total_packages);':''));
  }
  for(const f of ['wrangler.merged.toml','index.session-paid-projection-wrapper.js','index.review-wrapper.js'])
    copyFileSync(at('payments-worker/'+f),join(tmp,f));
  names.delete('PartnerModelLinkIssuer');
  out('instrumented.mjs',pay.replace('import { DurableObject } from "cloudflare:workers";','class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env}}')+'\nexport { '+[...names].join(',')+' };');
  run('--import','./offline.mjs','--test',...tests);
} finally {rmSync(tmp,{recursive:true,force:true})}
