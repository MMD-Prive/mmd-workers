// Private QA authority only. Standard is an alias of the primary owner, never a new identity.
export async function readStandardReceipt(env, subject, readers) {
  try {
    if (env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||subject!==env.QA_LINE_SUBJECT||
        !/^U[a-f0-9]{32}$/i.test(subject)) return null;
    const {qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt}=readers;
    const links=qaCustomerLinks(env);
    if (links.length!==2||links[0][0]!==subject||links[0][1]!=='qa-private-line-fixture'||
        links[1][1]!=='qa-private-line-second-fixture'||links[1][0].toLowerCase()===subject.toLowerCase()) return null;
    const accountKey=await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject));
    const access=await readQaDirectory(env,{subject,accountKey},true);
    if(access?.status!==200||access.standard!==true||access.privateMember!==true||access.subject!==subject||
       access.premiumSubject!==links[1][0]||access.accountKey!==accountKey)return null;
    const bytes=await loadQaReceiptBytes(env,true,accountKey);
    let proof,count=0;
    const result=await verifyLinkedQaReceipt(env,access,bytes,p=>{proof=p;count++});
    const nonempty=s=>typeof s==='string'&&s.trim().length>0;
    if(count!==1||result?.tier!=='Standard'||result.state!=='active'||proof?.accountKey!==accountKey||
       proof.stage!=='membership'||!nonempty(proof.memberId)||!nonempty(proof.ref)||
       !Array.isArray(proof.evidenceIds)||proof.evidenceIds.length!==2||!proof.evidenceIds.every(nonempty)||
       new Set(proof.evidenceIds).size!==2||!Number.isSafeInteger(proof.amount)||proof.amount<=0||
       !(Date.parse(proof.verifiedAt)<=Date.now()))return null;
    const digest=await subjectDigest(JSON.stringify(['qa-standard-v1',accountKey,proof.memberId,proof.ref,...proof.evidenceIds]));
    return {qaOnly:true,source:'isolated_qa_receipt',memberKey:'qa-standard-'+digest,tier:'Standard',
      state:'active',expiresAt:result.expiresAt,amount:proof.amount,verifiedAt:proof.verifiedAt};
  } catch {return null}
}
