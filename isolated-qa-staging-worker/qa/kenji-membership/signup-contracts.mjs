// Shared contract suite; runs without external calls or real payment writes.
export async function runSignupContracts({handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry}){
  const origin="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
  const root="/qa/kenji-membership/signup";
  const env={QA_ENABLED:"true",MY_MMD_QA_MEMBER_SESSION:"true",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_CHANNEL_ID:"2012247942"};
  const a={accountKey:"fixture-a",subject:"subject-a"}, b={accountKey:"fixture-b",subject:"subject-b"};
  let creates=0;
  const records=new Map();
  const account=req=>req.headers.get("Cookie")==="qa=a"?a:req.headers.get("Cookie")==="qa=b"?b:null;
  const deps={
    verifyLineToken:async(token,channel)=>channel===env.QA_LINE_CHANNEL_ID&&["a","b"].includes(token)?{subject:"subject-"+token}:null,
    verifiedHomeAccount:async req=>account(req),
    readSmallBody:async req=>req.text(),
    checkout:makeKenjiSignupCheckout({
      receiptStoreForAccount:async req=>account(req),
      readReceipt:async(ac,tier)=>({record:records.get(ac.accountKey+":"+tier)??null}),
      currentSignupOffer:tier=>({fixture:true,package_code:tier,amount_thb:tier==="standard"?1199:2999,total_years:tier==="standard"?1:2,bonus_days:0}),
      temporaryCheckout:r=>r?.temporary===true,
      privateCheckoutResponse:async(req,url,e,tier)=>{
        if(req.method!=="POST"||req.headers.get("Origin")!==origin||req.body!==null||url.pathname!=="/qa/kenji-cta/private-new/checkout/"+tier||url.search)throw Error("unsafe forward");
        const key=account(req).accountKey+":"+tier;
        if(!records.has(key)){creates++;records.set(key,{ref:"QA-fixture-"+creates,offer:{amountThb:tier==="standard"?1199:2999,totalYears:tier==="standard"?1:2,bonusDays:0}});}
        return new Response(null,{status:303,headers:{Location:url.pathname}});
      }
    })
  };
  const pass=[];
  const check=(name,ok)=>{if(!ok)throw Error("FAIL "+name);pass.push(name);};
  const run=(path,init={},e=env)=>handleKenjiSignupQa(new Request(origin+path,init),e,deps);
  const post=(path,body,opts={})=>run(root+path,{method:"POST",headers:{Origin:opts.origin??origin,Cookie:opts.cookie??"qa=a","Content-Type":"application/json"},body:JSON.stringify(body)},opts.env??env);
  const entry="/member/liff?intent=signup&view=signup";
  let response=await run(entry);
  check("direct signup preserves 2027 payment skin",response.status===200&&(await response.text()).includes('data-mmd-app="2027"'));
  check("private CTA", (await run(entry+"&world=private")).status===200);
  check("nested LINE callback",(await run("/member/liff?liff.state="+encodeURIComponent("/?intent=signup&view=signup&world=private"))).status===200);
  check("renewal left untouched",await run("/member/liff?intent=renew&view=package")===null);
  check("public signup untouched",await run(entry+"&world=public")===null);
  check("conflicting query blocked",(await run(entry+"&intent=renew")).status===400);
  check("unsafe redirect blocked",(await run(entry+"&return_to=https://elsewhere.invalid")).status===400);
  check("QA gate disabled",(await run(entry,{}, {...env,QA_ENABLED:"false"})).status===503);
  check("wrong LIFF ID blocked",(await run(entry,{}, {...env,QA_LIFF_ID:"other"})).status===503);
  check("production host untouched",await handleKenjiSignupQa(new Request("https://mmdbkk.com"+entry),env,deps)===null);
  check("quote GET denied",(await run(root+"/quote")).status===405);
  check("foreign origin denied",(await post("/quote",{id_token:"a"},{origin:"https://elsewhere.invalid"})).status===403);
  check("missing verified session denied",(await post("/quote",{id_token:"a"},{cookie:"none"})).status===403);
  check("wrong LINE subject denied",(await post("/quote",{id_token:"b"})).status===403);
  check("invalid LINE token denied",(await post("/quote",{id_token:"invalid"})).status===403);
  const q=await (await post("/quote",{id_token:"a"})).json();
  check("server prices and terms",q.plans[0].amount_thb===1199&&q.plans[0].total_years===1&&q.plans[1].amount_thb===2999&&q.plans[1].total_years===2);
  check("quote is read only",creates===0&&q.simulation===true&&q.production_write===false);
  check("client-supplied amount denied",(await post("/start",{id_token:"a",package_code:"standard",amount:1})).status===400);
  check("Black Card cannot enter Standard/Premium checkout",(await post("/start",{id_token:"a",package_code:"blackcard"})).status===400);
  const s=await (await post("/start",{id_token:"a",package_code:"standard"})).json();
  check("Standard uses existing QA checkout",s.ok&&s.receipt.amount_thb===1199&&creates===1&&s.production_write===false);
  const retry=await (await post("/start",{id_token:"a",package_code:"standard"})).json();
  check("same receipt on retry",retry.receipt.ref===s.receipt.ref&&creates===1);
  const p=await (await post("/start",{id_token:"a",package_code:"premium"})).json();
  check("Premium independent checkout",p.receipt.amount_thb===2999&&p.receipt.ref!==s.receipt.ref&&creates===2);
  const other=await (await post("/quote",{id_token:"b"},{cookie:"qa=b"})).json();
  check("other account cannot see existing receipt",other.plans.every(p=>p.ref===null));
  records.get(a.accountKey+":standard").offer.amountThb=1000;
  check("stale amount must not overwrite",(await post("/start",{id_token:"a",package_code:"standard"})).status===409&&creates===2);
  const stale=await (await post("/quote",{id_token:"a"})).json();
  check("stale plan marked for review",stale.plans[0].review_required===true);
  records.get(a.accountKey+":standard").temporary=true;
  check("temporary receipt blocked",(await post("/quote",{id_token:"a"})).status===503);
  check("no additional payment creation",creates===2);
  return {passed:pass.length,checks:pass};
}
