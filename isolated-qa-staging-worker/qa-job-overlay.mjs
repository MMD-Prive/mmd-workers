// Compose the QA variant separately. The pinned staging artifact stays byte identical.
function insert(source, marker, replacement){
  if(source.split(marker).length!==2) throw Error('QA job overlay source changed');
  return source.replace(marker,()=>replacement);
}

export function withJobReview(entry){
  const marker='const uRecent=new URL(r.url);';
  return 'import {reviewJobs,reviewUrl} from "./qa-kenji-job-reader.mjs";\n'+
    insert(entry,marker,marker+'\nif(r.url===reviewUrl)return reviewJobs(r,e,req=>base.fetch(req,e,c));\n');
}

export function withJobHistory(cta){
  let result=insert(cta,'return { storage, accountKey, index };','return { storage, accountKey, index, subject: account.subject };');
  result=insert(result,'    const rows = receipts.flatMap(',
    '    const jobSection = await jobPaymentSection(request, env, account.subject);\n    const rows = receipts.flatMap(');
  return 'import {jobPaymentSection} from "./qa-job-payments.mjs";\n'+
    insert(result,'${cardRow}<section','${cardRow}${jobSection}<section');
}
