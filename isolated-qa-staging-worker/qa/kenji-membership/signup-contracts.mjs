// Shared contract suite; runs without external calls or real payment writes.
export async function runSignupContracts({handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry}){
  const origin="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
  const root="/qa/kenji-membership/signup";
  const env={QA_ENABLED:"true",MY_MMD_QA_MEMBER_SESSION:"true",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_CHANNEL_ID:"2012247942"};
  const a={accountKey:"fixture-a",subject:"subject-a",storage:{head:async()=>null}}, b={accountKey:"fixture-b",subject:"subject-b",storage:{head:async()=>null}};
  let creates=0;
  const records=new Map();
  const refFor=n=>"QA-00000000-0000-4000-8000-"+String(n).padStart(12,"0");
  const quoteFor=tier=>({fixture:true,package_code:tier,amount_thb:tier==="standard"?1199:2999,total_years:tier==="standard"?1:2,bonus_days:tier==="standard"?180:0});
  const view=(tier,ref)=>"/qa/kenji-cta/private-new/checkout/"+tier+"?ref="+ref+"&view=receipt";
  const account=req=>req.headers.get("Cookie")==="qa=a"?a:req.headers.get("Cookie")==="qa=b"?b:null;
  const deps={
    verifyLineToken:async(token,channel)=>channel===env.QA_LINE_CHANNEL_ID&&["a","b"].includes(token)?{subject:"subject-"+token}:null,
    verifiedHomeAccount:async req=>account(req),
    readSmallBody:async req=>req.text(),
    checkout:makeKenjiSignupCheckout({
      receiptStoreForAccount:async req=>account(req),
      readReceipt:async(ac,tier)=>({record:records.get(ac.accountKey+":"+tier)??null}),
      currentSignupOffer:quoteFor,
      temporaryCheckout:r=>r?.temporary===true,
      privateCheckoutResponse:async(req,url,e,tier)=>{
        if(req.method!=="POST"||req.headers.get("Origin")!==origin||req.body!==null||url.pathname!=="/qa/kenji-cta/private-new/checkout/"+tier||url.search)throw Error("unsafe forward");
        const key=account(req).accountKey+":"+tier;
        if(!records.has(key)){creates++;const q=quoteFor(tier);records.set(key,{ref:refFor(creates),packageCode:tier,offer:{amountThb:q.amount_thb,totalYears:q.total_years,bonusDays:q.bonus_days}});}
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
  check("Public opens its own 2027 screen",(await (await run(entry+"&world=public")).text()).includes('data-world="public"'));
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
  check("server prices and terms",q.plans[0].amount_thb===1199&&q.plans[0].total_years===1&&q.plans[0].bonus_days===180&&q.plans[1].amount_thb===2999&&q.plans[1].total_years===2&&q.plans[1].bonus_days===0);
  check("quote is read only",creates===0&&q.simulation===true&&q.production_write===false);
  check("client-supplied amount denied",(await post("/start",{id_token:"a",package_code:"standard",amount:1})).status===400);
  check("Black Card cannot enter Standard/Premium checkout",(await post("/start",{id_token:"a",package_code:"blackcard"})).status===400);
  const s=await (await post("/start",{id_token:"a",package_code:"standard"})).json();
  check("Standard uses existing QA checkout",s.ok&&s.receipt.amount_thb===1199&&creates===1&&s.production_write===false);
  check("new receipt exposes its read-only view",s.receipt.existing_receipt.ref===s.receipt.ref&&s.receipt.existing_receipt.view_url===view("standard",s.receipt.ref)&&s.receipt.existing_receipt.total==="1 ปี"&&s.receipt.existing_receipt.bonus==="เพิ่ม 180 วัน");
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
  const legacyStandard={ref:refFor(101),packageCode:"standard",offer:{amountThb:1199,total:"รวม1ปีครึ่ง",bonus:"เพิ่ม180วัน",internal_note:"not for the client"}};
  const legacyPremium={ref:refFor(102),packageCode:"premium",offer:{amountThb:2999,total:"รวม2ปี",bonus:"เพิ่ม1ปี"}};
  records.set(a.accountKey+":standard",legacyStandard);records.set(a.accountKey+":premium",legacyPremium);
  const beforeLegacy=JSON.stringify([...records]);
  const legacy=await (await post("/quote",{id_token:"a"})).json();
  const [ls,lp]=legacy.plans;
  check("legacy refs remain the same",ls.ref===legacyStandard.ref&&lp.ref===legacyPremium.ref&&ls.existing_receipt.ref===ls.ref&&lp.existing_receipt.ref===lp.ref);
  check("stored Standard terms are preserved",ls.existing_receipt.amount_thb===1199&&ls.existing_receipt.total==="รวม1ปีครึ่ง"&&ls.existing_receipt.bonus==="เพิ่ม180วัน");
  check("stored Premium terms are preserved",lp.existing_receipt.amount_thb===2999&&lp.existing_receipt.total==="รวม2ปี"&&lp.existing_receipt.bonus==="เพิ่ม1ปี");
  check("current offer is separate from stored terms",ls.total_years===1&&ls.bonus_days===180&&lp.total_years===2&&lp.bonus_days===0);
  check("legacy links use exact existing GET paths",ls.existing_receipt.view_url===view("standard",legacyStandard.ref)&&lp.existing_receipt.view_url===view("premium",legacyPremium.ref));
  check("legacy read projection exposes safe fields only",Object.keys(ls.existing_receipt).sort().join(",")==="amount_thb,bonus,ref,total,view_url");
  check("legacy view does not clear payment review",ls.review_required===true&&lp.review_required===true&&(await post("/start",{id_token:"a",package_code:"standard"})).status===409&&(await post("/start",{id_token:"a",package_code:"premium"})).status===409);
  check("legacy quote and blocked starts never change receipts",JSON.stringify([...records])===beforeLegacy&&creates===2);
  const hidden=await (await post("/quote",{id_token:"b"},{cookie:"qa=b"})).json();
  check("another owner receives no legacy refs or links",hidden.plans.every(p=>p.ref===null&&p.existing_receipt===null));
  records.set(a.accountKey+":standard",{...legacyStandard,ref:legacyStandard.ref+"&view=other"});
  check("invalid saved ref cannot produce a view link",(await post("/quote",{id_token:"a"})).status===503);
  records.set(a.accountKey+":standard",{...legacyStandard,packageCode:"premium"});
  check("wrong saved package cannot produce a view link",(await post("/quote",{id_token:"a"})).status===503);
  records.set(a.accountKey+":standard",legacyStandard);
  check("no additional payment creation",creates===2);
  return {passed:pass.length,checks:pass};
}
