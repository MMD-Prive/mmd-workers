export async function reserveJobReply(storage,env,input){
  const until=env.LINE_QA_MENU_UNTIL;
  if(!['price','deposit','reported','balance'].includes(input?.kind)||
     env.LINE_FIXTURE_EMERGENCY_STOP!=='false'||env.MMD_FIXTURE_ONLY!=='true'||
     env.LINE_FIXTURE_CHANNEL_ID!=='2011839389'||!Number.isSafeInteger(Number(until)))return {reserved:false};
  return storage.transaction(async tx=>{
    const control=await tx.get('fixture-control'), now=Date.now();
    if(control?.rich_menu_qa!==true||control.owner_takeover!==false||control.all_kenji_mutations!==false||
       control.line_oa_auto_reply!==false||control.expires_at!==input.deadline||
       !(control.expires_at>now&&control.expires_at<=Number(until)&&Number(until)<=now+900000))return {reserved:false};
    const audit=await tx.get('rm18-audit');
    const history=audit?.until===until?audit.list:[];
    const key='qa-job-attempts-v1';
    const old=await tx.get(key), used=old?.until===until?old.used:[];
    if(!Array.isArray(history)||!Array.isArray(used)||used.includes(input.kind)||
       history.some(x=>x.button==='job-'+input.kind && x.outcome.startsWith('accepted_')))return {reserved:false};
    await tx.put(key,{until,used:[...used,input.kind]});
    return {reserved:true};
  });
}
