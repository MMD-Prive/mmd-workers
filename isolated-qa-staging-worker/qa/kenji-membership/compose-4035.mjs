// Apply to the reviewed, isolated QA bundle only. Preserve the current #3943 check and its guards.
export function compose4035(parts, source, target, version) {
  if (target !== "mmd-isolated-qa-staging" || version !== "5afde846-928b-4148-a542-3b93f24952ee") throw Error("QA base changed");
  const signup=parts.find(p=>p.name==="kenji-membership-signup.mjs");
  const anchor="    if(url.search!=='?candidate=3943')return fail(400,'QA_INPUT');";
  if (!signup || signup.data.split(anchor).length!==2 || !signup.data.includes("if(!enabled(env))") ||
      !signup.data.includes("if(request.method!=='GET')")) throw Error("QA guard changed");
  const files=["shared/line-membership-review.mjs","isolated-qa-staging-worker/qa/kenji-membership/post-payment-concierge.mjs","isolated-qa-staging-worker/qa/kenji-membership/check-post-payment-4035.mjs","telegram-worker/src/member-presence.js"];
  const next=parts.map(p=>p===signup?{name:p.name,data:
    "import {runConciergeCheck} from './pr3943/isolated-qa-staging-worker/qa/kenji-membership/check-post-payment-4035.mjs';\n"+
    p.data.replace(anchor,`    if(url.search==='?candidate=4035'){
      try {
        const report=await runConciergeCheck();
        return json({...report,worker_version_id:env.QA_PAYMENT_EVIDENCE_VERSION?.id??null},report.ok?200:500);
      } catch { return fail(500,'QA_4035_FAILED'); }
    }
`+anchor)}:p);
  for (const f of files) {
    const name="pr3943/"+f;
    if (!source[f] || parts.some(p=>p.name===name)) throw Error("QA module mismatch");
    next.push({name,data:source[f]});
  }
  const world=parts.find(p=>p.name==="shared/member-worlds.mjs");
  if (!world || parts.some(p=>p.name==="pr3943/shared/member-worlds.mjs")) throw Error("QA worlds mismatch");
  next.push({name:"pr3943/shared/member-worlds.mjs",data:'export {memberWorldForPackage} from "../../shared/member-worlds.mjs";\n'});
  return next;
}
