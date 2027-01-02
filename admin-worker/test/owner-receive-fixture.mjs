import {handlePaymentReviewRequest} from "../src/payment-review-runtime.js";
function fixture() {
  const proof={id:"recPending",fields:{proof_id:"line_synthetic",status:"pending",Client:["recClient"],
    amount_thb:4000,channel:"line_ofc",paid_at:"2026-12-01T00:00:00Z",receipt_url:"https://example.invalid/slip.jpg",note:"{}"}};
  const job={id:"recSession",fields:{session_id:"sess_synthetic",Client:["recClient"],amount_thb:13000,client_name:"Synthetic customer"}};
  const writes=[],payments=[],audit=[],orders=[],members=[];
  const client={id:'recClient',fields:{mmd_client_name:'Synthetic customer'}};
  const receipts = new Map();
  const env={LINE_SLIP_EVIDENCE:{
    async head(key){return receipts.get(key)||null},
    async put(key,value,options){
      if(options.onlyIf.etagDoesNotMatch!=="*")throw Error("missing_conditional_write");
      if(receipts.has(key))return null;
      receipts.set(key,{etag:key,value});
      return {etag:key};
    }
  },AIRTABLE_BASE_ID:"fixture",AIRTABLE_API_KEY:"fixture",AUTH_SERVICE_ADMIN_TO_PAYMENTS:"fixture",
    AIRTABLE_TABLE_CLIENTS:'Clients',AIRTABLE_TABLE_MEMBERS:'Members',AIRTABLE_TABLE_SESSIONS:"Sessions",AIRTABLE_TABLE_PAYMENT_PROOFS:"Proofs",AIRTABLE_TABLE_PAYMENTS:"Payments",AIRTABLE_TABLE_ACCESS_LOG:"Audit",
    AIRTABLE_HTTP:{async fetch(req){
      const u=new URL(req.url),table=decodeURIComponent(u.pathname.split("/")[3]);
      if(req.method==="PATCH"){writes.push(table);Object.assign(proof.fields,(await req.json()).fields);return Response.json(proof)}
      if(req.method==="POST"){
        const body=await req.json();writes.push(table);
        const row={id:"recLog",fields:body.fields||body.records[0].fields};
        if(row.fields.Action==="payment_review"||String(row.fields["Source Ref"]).startsWith("payment-review:"))audit.push(row);
        return Response.json({...row,records:[row]});
      }
      const records=({Proofs:[proof],Sessions:[job],Payments:orders,Clients:[client],Members:members,Audit:audit})[table]||[];
      const id=decodeURIComponent(u.pathname.split('/')[4]||'');
      if(id&&['Clients','Members'].includes(table)){const row=records.find(r=>r.id===id);return row?Response.json(row):Response.json({error:'NOT_FOUND'},{status:404});}
      return Response.json({records});
    }},PAYMENTS_WORKER:{async fetch(req){payments.push(await req.json());return Response.json({ok:true})}}};
  const call=async(action="owner_preview",snapshot,role="owner",selection)=>{
    const body={action,proof_id:proof.fields.proof_id,selection:selection===undefined?(proof.fields.payment_ref?null:{payment_stage:"deposit",session_id:job.fields.session_id}):selection,snapshot};
    const res=await handlePaymentReviewRequest(new Request("https://example.invalid/v1/admin/payments/review",
      {method:"POST",body:JSON.stringify(body)}),env,{role,id:"fixture"});
    return res.json();
  };
  return {call,proof,job,writes,payments,env,orders,members,client};
}
function linked(){
  const f=fixture();
  Object.assign(f.proof.fields,{channel:'web_pay',payment_ref:'pay_web',payment:['recOrder'],session:[f.job.id]});
  f.orders.push({id:'recOrder',fields:{'Payment Reference':'pay_web',Amount:4000,session_id:f.job.fields.session_id,
    Client:['recClient'],payment_stage:'deposit','Payment Status':'pending'}});
  return f;
}
export {fixture,linked};
