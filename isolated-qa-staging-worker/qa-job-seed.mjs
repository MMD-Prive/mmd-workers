// Synthetic QA data only. Inputs are opaque digests for two distinct Modeling jobs.
export function buildQaLedger(keys){
  if(keys.length!==2||new Set(keys).size!==2||keys.some(k=>!/^[a-f0-9]{64}$/.test(k)))throw Error('qa_join_missing');
  const client='recQAModeling0001';
  const sessions=[],payments=[],credits=[];
  function doc(i,date,total,due,paid,bonus,events){
    const id=['QA-A','QA-B'][i], key=keys[i];
    sessions.push({key,id,client,date,total,state:'Pending',depositRef:id+'-deposit',receiptCount:events.length,
      terms:{net_price_thb:total,deposit_policy:'private_model_v1',deposit_due_thb:due,deposit_below_minimum:false}});
    credits.push({key,job:id,client,paid,bonus});
    for(const [stage,amount,received] of events){
      payments.push({key,client,job:id,stage,amount,ref:id+'-'+stage,date:received,transaction:'mock-'+id+'-'+stage,
        verification:'official_verified',status:'paid'});
    }
  }
  doc(0,'2026-12-14',12300,4000,0,0,[['deposit',4000,'2026-12-12']]);
  doc(1,'2026-12-13',25000,5000,10000,3500,[['deposit',5000,'2026-12-11'],['final',6500,'2026-12-13']]);
  return {version:'modeling-v1',sessions,payments,credits};
}
