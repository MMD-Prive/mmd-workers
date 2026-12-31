// Private service binding only. No HTTP input selects a receipt or an audience.
export async function readSigilReceipt(env, subject, readers) {
  if (env.QA_ENABLED !== 'true' || env.PRIVATE_HANDOFF_QA !== 'true' ||
      typeof subject !== 'string' || !/^U[a-f0-9]{32}$/i.test(subject)) return null;
  const {qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt} = readers;
  try {
    const links = qaCustomerLinks(env);
    if (links.length !== 2 || links[0][0] !== env.QA_LINE_SUBJECT ||
        links[0][1] !== 'qa-private-line-fixture' || links[1][0] !== subject ||
        links[1][1] !== 'qa-private-line-second-fixture' ||
        subject.toLowerCase() === env.QA_LINE_SUBJECT.toLowerCase()) return null;

    const accountKey = await subjectDigest('kenji-cta/checkout/v2:' + await subjectDigest(subject));
    const access = await readQaDirectory(env, {subject,accountKey}, true);
    if (access?.status !== 200 || access.standard || !access.privateMember ||
        access.subject !== subject || access.premiumSubject !== subject || access.accountKey !== accountKey) return null;
    const bytes = await loadQaReceiptBytes(env, false, accountKey);
    let proof;
    const result = await verifyLinkedQaReceipt(env, access, bytes, value => { proof = value; });
    if (result?.tier !== 'Premium' || result.state !== 'active' || proof?.accountKey !== accountKey ||
        proof.stage !== 'membership' || !proof.memberId || proof.evidenceIds?.length !== 2 ||
        new Set(proof.evidenceIds).size !== 2 || !Number.isSafeInteger(proof.amount) || proof.amount <= 0 ||
        !Number.isFinite(Date.parse(proof.verifiedAt))) return null;

    // Bind the session to this owner and this receipt. Never forward the LINE id, proof or payment ref.
    const digest = await subjectDigest(JSON.stringify(['qa-sigil-v1',accountKey,proof.memberId,proof.ref,...proof.evidenceIds]));
    return {qaOnly:true, source:'isolated_qa_receipt', memberKey:'qa-sigil-' + digest, tier:result.tier,
      state:result.state, expiresAt:result.expiresAt, amount:proof.amount, verifiedAt:proof.verifiedAt};
  } catch {
    return null;
  }
}
