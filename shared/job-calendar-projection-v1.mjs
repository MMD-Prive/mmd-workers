// Pure server-side projection contract. No Calendar I/O, authentication, payment/LINE writes, or job mutation.
// Inputs must come from the canonical Sessions/Payments/Proofs/Job Confirm readback,
// never from a browser, OCR name/amount, or a request body.
const text=v=>typeof v==="string"?v.trim():"";
const word=v=>text(v).toLowerCase();
const validDate=v=>/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(text(v))&&Number.isFinite(Date.parse(v));
const terminal=new Set(["cancelled","canceled","void","refunded","rejected","declined"]);
const acceptanceStates=new Set(["confirmed","accepted"]);
const verifiedStages=new Set(["deposit","full"]);
const hold=reason=>({action:"hold",reason});

export function projectJobCalendar({session, payment, proof, confirmation}={}){
  const jobId=text(session?.job_id), sid=text(session?.session_id);
  if(!/^JOB-[A-Za-z0-9-]{5,120}$/.test(jobId)||!sid) return hold("canonical_job_required");
  const key="mmd-job:"+jobId;
  const jobState=word(session.session_status);
  if(terminal.has(jobState)||terminal.has(word(session.model_session_state)))
    return {action:"review_existing",key,reason:"job_cancelled_or_model_declined"};
  const ref=text(session.payment_ref);
  if(!ref||payment?.session_id!==sid||payment?.ref!==ref||word(payment?.status)!=="paid"
    ||word(payment?.verification)!=="verified"||!verifiedStages.has(word(payment?.stage))
    ||proof?.session_id!==sid||proof?.payment_ref!==ref||word(proof?.status)!=="verified")
    return hold("canonical_verified_payment_and_proof_required");
  // A confirmation issue event is authoritative independent of rendering a PDF,
  // opening the link on LINE, or whether a front-end document loads.
  if(confirmation?.status!=="issued"||confirmation?.session_id!==sid
    ||confirmation?.payment_ref!==ref||!validDate(confirmation?.issued_at))
    return hold("canonical_job_confirm_not_issued");
  const start=text(session.start_time), end=text(session.end_time);
  if(!validDate(start)||!validDate(end)||Date.parse(end)<=Date.parse(start))
    return hold("canonical_schedule_incomplete");
  const name=text(session.model_working_name);
  if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name)) return hold("canonical_model_required");
  const accepted=acceptanceStates.has(word(session.model_session_state))&&validDate(session.model_ack_at);
  const state=accepted?"Confirmed":"Pending";
  return {
    action:"upsert",key, state,
    event:{title:"MMD · "+name+" | "+state,start_time:start,end_time:end,timezone:"Asia/Bangkok",
      description:jobId+"\n"+(accepted?"รับงานแล้ว":"Job Confirm ออกแล้ว · รอโมเดลรับงาน"),
      visibility:"private",transparency:"opaque",attendees:[],notify:false,add_google_meet:false}
  };
}
