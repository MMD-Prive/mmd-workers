import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const runtime = createRequire(new URL('../../member-pages-worker/test-runtime/package.json',import.meta.url));
const {Miniflare}=runtime('miniflare');
const {build}=runtime('esbuild');

test('two separate workerd isolates with shared local R2 accept exactly one request per proof',async()=>{
  const bundle = await build({
    stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
      import {fixture,linked} from './owner-receive-fixture.mjs';
      export default {async fetch(request,env){
        const {kind,id,snapshot}=await request.json();
        const f=kind==='web'?linked():fixture();
        f.proof.fields.proof_id=id;
        if(kind==='web'){
          f.proof.fields.payment_ref='pay_'+id;
          f.orders[0].fields['Payment Reference']='pay_'+id;
        }
        f.env.LINE_SLIP_EVIDENCE=env.RECEIPTS;
        const result=await f.call(snapshot?'owner_receive':'owner_preview',snapshot);
        return Response.json({result,count:f.payments.length});
      }}`},
    bundle:true,format:'esm',write:false,platform:'browser'
  });
  const names=['admin-a','admin-b'];
  const mf=new Miniflare({workers:names.map(name=>({
    name,modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2025-04-01',
    r2Buckets:{RECEIPTS:'qa-receipts'},outboundService:()=>new Response(null,{status:403})
  }))});
  try{
    const workers=await Promise.all(names.map(name=>mf.getWorker(name)));
    for(const kind of ['web','line']){
      for(let i=0;i<10;i++){
        const id=kind+'_synthetic_'+i;
        const send=async(w,snapshot)=>(await w.fetch('https://qa.invalid/',{
          method:'POST',body:JSON.stringify({kind,id,snapshot})
        })).json();
        const preview=await Promise.all(workers.map(w=>send(w)));
        assert.ok(preview.every(p=>p.result.ok && p.count===0),JSON.stringify(preview));
        const results=await Promise.all(workers.map((w,j)=>send(w,preview[j].result.summary.snapshot)));
        assert.equal(results[0].count+results[1].count,1,JSON.stringify(results));
        assert.equal(results.filter(r=>r.result.error==='owner_receipt_reconcile').length,1);
      }
    }
  }finally{await mf.dispose()}
});
