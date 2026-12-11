// Apply only the reviewed intake delta to the active multi-module V Final artifact.
export function buildInterestArtifactDelta(baseline, helper) {
  const patches = [];
  const add = (before, after) => {
    if (!before || baseline.split(before).length !== 2 || before === after) throw Error('ambiguous_interest_delta_anchor '+before.slice(0,100)+' count='+(baseline.split(before).length-1));
    patches.push({ before, after });
  };
  const section = (start, end) => {
    const a = baseline.indexOf(start), b = baseline.indexOf(end, a + start.length);
    if (a < 0 || b <= a || baseline.split(start).length !== 2) throw Error('interest_delta_boundary_missing');
    return baseline.slice(a, b);
  };
  const change = (start, end, edit) => { const old = section(start,end); add(old,edit(old)); };
  const replace = (s, before, after) => {
    if (s.split(before).length !== 2) throw Error('interest_delta_inner_anchor_missing '+before);
    return s.replace(before,after);
  };
  const helperCode = helper.replace(/^export /gm,'');
  add(baseline.slice(0,baseline.indexOf('\n')+1), baseline.slice(0,baseline.indexOf('\n')+1) + '\nvar __mmdInterest3497 = (() => {\n' + helperCode + '\nreturn {interestCommand,resolveInterestIntake};\n})();\n');
  add('COMMANDS2 = /* @__PURE__ */ new Set(["package", "regis", "apply"])','COMMANDS2 = /* @__PURE__ */ new Set(["package", "regis", "apply", "interest", "private_info"])');
  change('function lineIntakeCommand(', '\nfunction lineIntakeTopic(', s => replace(s,'return COMMANDS2.has(value2) ? value2 : "";', 'return ["package", "regis", "apply"].includes(value2) ? value2 : __mmdInterest3497.interestCommand(value2);'));
  change('function resolveLineIntakeReply(', '\n// ', s => {
    const marker='  let answer, handoff = false;';
    const sensitive=s.match(/if \(!command && (\/.*\/i)\.test\(raw\)\)/)?.[1];
    if(!sensitive)throw Error('interest_sensitive_guard_missing');
    return replace(s,marker,`  if (["interest", "private_info"].includes(topic) && !${sensitive}.test(raw)) {\n    const reply = __mmdInterest3497.resolveInterestIntake(event, prior, command, now);\n    if (reply && command === "private_info") reply.text = packageText(catalog) + "\\n\\n" + reply.text;\n    return reply;\n  }\n`+marker);
  });
  change('function isExplicitCategoryCommand(', '\nvar CATEGORY_REPLY_GRANT', s=>replace(s,'Boolean(entryTopicCommand(event))','Boolean(entryTopicCommand(event)) || Boolean(__mmdInterest3497.interestCommand(command))'));
  change('function withCategoryReplyGrant(', '\nfunction approvedCategoryReply(', s=>replace(s,'|package|regis|apply|','|package|regis|apply|interest|private_info|'));
  change('async function runApprovedCategoryTurn(', '\nfunction transportReason(', s=>{
    s=replace(s,'const intake = lineIntakeCommand(routedEvent);','let intake = lineIntakeCommand(routedEvent);');
    s=replace(s,'    try {\n      if (topic === "per_review")','    try {\n      const intakeContext = await io.continuity();\n      const interestTopic = lineIntakeTopic(routedEvent,intakeContext,now);\n      intake ||= ["interest","private_info"].includes(interestTopic) ? interestTopic : "";\n      if (topic === "per_review")');
    s=replace(s,'resolveLineIntakeReply(routedEvent, {}, catalog, now)','resolveLineIntakeReply(routedEvent, continuity, catalog, now)');
    return replace(s,'{ text: reply.text, intent: "approved_command", reply_source: `category_${intake}` }','{ ...reply, intent: "approved_command", reply_source: `category_${intake}` }');
  });
  const delivered='if (turn.delivered) await recordDeliveredKenjiLineReply({ env, event, replyText: turn.decision.text }).catch(() => null);';
  add(delivered,delivered+`\n      if (turn.delivered && turn.decision.rich_menu_state) {\n        const interestContinuity = await resolveKenjiLineContinuity({env,event,currentIntent:"approved_qa"});\n        await writeKenjiLineMatrixTurn({env,continuity:interestContinuity,decision:turn.decision,delivered:true,attempted:turn.attempted}).catch(() => console.warn("interest_state_write_failed"));\n      }`);
  let candidate=baseline;
  for(const p of patches)candidate=candidate.replace(p.before,p.after);
  let reversed=candidate;
  for(const p of [...patches].reverse())reversed=reversed.replace(p.after,p.before);
  if(reversed!==baseline)throw Error('unrelated_artifact_bytes_changed');
  return {candidate,patches};
}
