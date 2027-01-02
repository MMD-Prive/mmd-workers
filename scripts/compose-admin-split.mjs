// Adapt #3962 to the existing v1875 review handler, without auto-receipt.
function splitDependencies(env, actor) {
  const bucket = env.LINE_SLIP_EVIDENCE;
  return {
    ...proofBindingDependencies(env, actor),
    reviewable: row => safeQueueItem(row)?.reviewable && safeQueueItem(row)?.has_private_image,
    list: (table, params) => airtableList10(env, table, params),
    payment: id => airtableGet5(env, paymentsTable(env), id),
    membersTable: membersTable2(env), paymentsTable: paymentsTable(env), clientsTable: clientsTable3(env), liffTable: liffRenewalTable(env),
    create: fields => airtableCreate8(env, paymentProofTable2(env), fields),
    audit: entry => airtableCreate8(env, accessLogTable(env), {
      Action: "payment_transfer_split", Target: "payment_proof", Result: "success", Reason: "split_reservation",
      "Event ID": "transfer_split_"+entry.key, "Created At (ISO)": entry.at, "Source Ref": "transfer-split:"+entry.key,
      Actor: actor.id, "After JSON": JSON.stringify({ ...entry, settlement_performed: false, stage: "reserved" })
    }),
    async verifyEvidence(row, note) {
      const check = await inspectPaymentProof(env,row);
      if (!check.complete || check.status !== 'clear' || check.matches?.length) throw httpError3(409,'owner_duplicate_review');
      const image = await bucket?.get(safeEvidenceKey2(note.r2_key));
      if (!image || !image.size || image.size > 20*1024*1024) throw httpError3(409,'transfer_split_evidence_missing');
      const hash = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
      if (Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('') !== note.evidence_sha256.toLowerCase())
        throw httpError3(409,'transfer_split_evidence_changed');
    },
    async reserve(id,group) {
      if (!bucket?.put || !bucket?.delete) throw httpError3(503,'owner_receipt_store_unavailable');
      const path = 'owner-receive/v1/'+await internalEvidenceReference('proof:'+id);
      const reservation = await bucket.put(path, JSON.stringify({split_pending:group}),{onlyIf:{etagDoesNotMatch:'*'}});
      if (!reservation?.etag) throw httpError3(409,'owner_receipt_reconcile');
      return async () => {
        if ((await bucket.head(path))?.etag !== reservation.etag) throw httpError3(409,'transfer_split_reconcile');
        await bucket.delete(path);
      };
    }
  };
}
async function validatedSplit(env, proof) {
  const f = proof.fields, split = parseNote2(f.note).transfer_split;
  if (!split) return null;
  const parent = split.part === 1 ? f.proof_id : f.proof_id.slice(0,-6);
  const sibling = await requireReceiptProof(env, split.part === 1 ? parent+'_part2' : parent);
  if (!await webSplit3962.splitPair(proof,sibling)) throw httpError3(409,'transfer_split_reconcile');
  return split;
}
function splitClick() {
  const el = n=>document.getElementById('split-'+n), note=el('status');
  el('save').addEventListener('click',async()=>{
    if(ownerLocked || bindingBusy || bindingRequest || !proofFocus || el('transfer').hidden) return;
    const [total,membership,job]=['total','membership','job'].map(n=>Number(el(n).value));
    const minor=n=>Math.round(n*100);
    if(![total,membership,job].every(n=>n>0 && Number.isSafeInteger(minor(n)) && Math.abs(n*100-minor(n))<1e-6)
        || minor(membership)+minor(job)!==minor(total)){note.textContent='สองส่วนรวมกันต้องเท่ากับยอดในสลิป';return;}
    if(!el('checked').checked){note.textContent='ติ๊กว่าตรวจภาพสลิปแล้วก่อน';return;}
    bindingReset();
    const request={action:'split_transfer',proof_id:proofFocus,transfer_total_thb:total,membership_thb:membership,job_thb:job,
      evidence_checked:true,admin_reason:'แบ่งยอดโอนรวมจากภาพสลิป '+money(total),idempotency_key:crypto.randomUUID()};
    bindingBusy=true;el('save').disabled=true;note.textContent='กำลังแบ่งยอด…';
    try {
      const result=await bindingApi('/v1/admin/payments/review',request);
      if(!result.ok || result.proof_id!==proofFocus) throw Error('transfer_split_reconcile');
      el('checked').checked=false;
      note.textContent='แบ่งแล้ว · ยังไม่รับเงิน กรุณาตรวจและยืนยันแยกทีละใบ';
      await load();
    } catch(e) {
      note.textContent=e.message==='transfer_split_membership_bill_not_found'?'ไม่พบบิลสมาชิกที่ตรงกับลูกค้าและยอดนี้':'โปรดตรวจรายการก่อนทำต่อ · '+e.message;
    } finally { bindingBusy=false;el('save').disabled=false; }
  });
}

export function composeAdmin(s,read,patch) {
  const code=read('admin-worker/src/payment-transfer-split.js').replace(/^import .*$/m,'').replace(/^export /gm,'');
  const before=(anchor,insert)=>{s=patch(s,anchor,insert+'\n'+anchor)};
  before('// src/payment-review-runtime.js','const webSplit3962=(()=>{\n'+code+'\nreturn {splitTransfer,splitPair,eligibleWebJob};\n})();\n'+splitDependencies+'\n'+validatedSplit);
  before('  if (body.action === "bind_session") return json29',`  if (body.action === "split_transfer") return json29(await webSplit3962.splitTransfer({
    ...body, idempotency_key: request.headers.get("Idempotency-Key") || body.idempotency_key
  },actor,splitDependencies(env,actor)));`);
  before('    session_binding: note.session_binding ? { bound: true, duplicate_of_proof_id:',`    can_split_transfer: reviewable2 && Boolean(internalEvidenceUrl(proofId,note)) && webSplit3962.eligibleWebJob(record),
    transfer_split: note.transfer_split ? {part: note.transfer_split.part, purpose: note.transfer_split.purpose, intent: note.transfer_split.intent} : null,`);
  s=patch(s,'  const linked = item.match_flags?.linked_renewal_present ? "renewal" : "";',
    '  const linked = item.match_flags?.linked_renewal_present ? (item.transfer_split?.purpose === "membership" && item.transfer_split.intent === "signup" ? "signup" : "renewal") : "";');
  before('      const other = paymentProofIdentity(row);','      if (n2.transfer_split && await webSplit3962.splitPair(proof,row)) continue;');
  before('  const receiptKey = "owner-receive/v1/" + await internalEvidenceReference("proof:" + item.proof_id);','  await validatedSplit(env,proof);');
  before('  if (decision2 === "approve" && bindingNote(proof.fields?.note).session_binding?.duplicate_of)',`  if (decision2 === "approve" && !quick && (parseNote2(proof.fields.note).transfer_split ||
      (webSplit3962.eligibleWebJob(proof) && await env.LINE_SLIP_EVIDENCE?.head("owner-receive/v1/"+await internalEvidenceReference("proof:"+proofId)))))
    throw httpError3(409,"owner_preview_required");`);
  before('  const keys = [["proof", proof.fields.proof_id], ["order", approval.payment_ref]];',`  const split = await validatedSplit(env,proof);
  if (split && ((split.purpose === 'membership') !== (approval.payment_stage === 'membership') ||
      approval.payment_ref !== proof.fields.payment_ref)) throw httpError3(409,'transfer_split_target_changed');`);
  before('      snapshot, created_at: new Date().toISOString()','      ...(split ? {split_group:split.group} : {}),');
  before('    if (!result?.etag) throw httpError3(409, "owner_receipt_reconcile");',`    if (!result?.etag && split && ["bank","image"].includes(kind)) {
      const held=await bucket.get("owner-receive/v1/"+digest);
      if (held && (await held.json())?.split_group === split.group) continue;
    }`);
  before('    <section id="slip-type"',`    <details id="split-transfer" hidden><summary>แบ่งยอดโอนรวมค่างานและค่าสมาชิก</summary>
      <label>ยอดในสลิป<input id="split-total" type="number" inputmode="decimal" min="0.01" step="0.01"></label>
      <label>ค่าสมาชิก<input id="split-membership" type="number" inputmode="decimal" min="0.01" step="0.01"></label>
      <label>ค่างาน<input id="split-job" type="number" inputmode="decimal" min="0.01" step="0.01" readonly></label>
      <label><input id="split-checked" type="checkbox">ตรวจภาพสลิปแล้ว เป็นการโอนครั้งเดียว</label>
      <button id="split-save" type="button">แบ่งเป็น 2 รายการ</button><p id="split-status" role="status"></p></details>`);
  before("    const typePicker=document.getElementById('slip-type');",`    const splitBox=document.getElementById('split-transfer');
    splitBox.hidden=!(pid===proofFocus && r.can_split_transfer && !r.web_twin && !r.transfer_split);
    document.getElementById('split-job').value=r.evidence_amount_thb;
    document.getElementById('split-checked').checked=false;`);
  before('  function bindingReset(){clearOwner();','  ('+splitClick+')();');
  return s;
}
