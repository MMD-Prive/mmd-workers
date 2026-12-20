// Apply only to the deployed customer dashboard bundle. No network or deployment operations.
// Compare against the full digest, then require unique edits scoped to the four existing functions.
// The caller adds ./kenji-oa-membership.mjs from src and one plain-text opt-in binding.
export async function composeMembershipChat(source) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const hex = Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
  if (hex !== 'a385ed217c4f69c57b0c6c96010b9ecbfacfd0faf320d2e0ff085f47fb816807')
    throw Error('Dashboard baseline changed. Review the new release before composing.');
  function change(name, before, after) {
    const start = source.indexOf('function '+name+'(');
    const end = source.indexOf('\n}', start);
    const body = source.slice(start, end);
    if (start < 0 || end < 0 || start !== source.lastIndexOf('function '+name+'(') ||
        body.split(before).length !== 2) throw Error('Unexpected dashboard function '+name);
    source = source.slice(0,start) + body.replace(before,()=>after) + source.slice(end);
  }
  change('isExplicitCategoryCommand', 'return /^(package|regis|apply)$/.test(command)',
    'return Boolean(oaMembershipChoice(event, env)) || /^(package|regis|apply)$/.test(command)');
  change('runApprovedCategoryTurn', 'if (topic === "per_review") {',
    `const membershipChoice = oaMembershipChoice(event, env);
      if (membershipChoice) {
        decision = oaMembershipDecision(membershipChoice);
      } else if (topic === "per_review") {`);
  change('withCategoryReplyGrant','if (!decision?.text || !(',
    `const membershipChoice = oaMembershipGrant(env, decision);
  if (membershipChoice) return {...env, [CATEGORY_REPLY_GRANT]: Object.freeze({token:token6, text:decision.text, button:null, membershipChoice})};
  if (!decision?.text || !(`);
  change('sendReply', 'const careBackStatusButton = restrictedReplyCategories(env)',
    `const membershipMessage = oaMembershipMessage(env, env[CATEGORY_REPLY_GRANT], answer);
  const careBackStatusButton = restrictedReplyCategories(env)`);
  change('sendReply','body: JSON.stringify({ replyToken: reply, messages: [{',
    'body: JSON.stringify({ replyToken: reply, messages: membershipMessage ? [membershipMessage] : [{');
  return "import {oaMembershipChoice, oaMembershipDecision, oaMembershipGrant, oaMembershipMessage} from './kenji-oa-membership.mjs';\n" + source;
}

// v875 only. Stage without traffic until the matching native OA keyword is disabled.
export async function composeCareBackHandoff(source) {
  const bytes = new TextEncoder().encode(source);
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    b => b.toString(16).padStart(2, '0')).join('');
  if (sha !== '5ef594e2b3de729baa217d4d914484b42dbb19ec1821786b2fabfaf77332951e')
    throw Error('Unexpected LINE gateway baseline');
  const legacy = `  // Native LINE OA owns this exact keyword for both new and existing customers.
  if (event?.source?.type === 'user' && event?.type === 'message' && event.message?.type === 'text' &&
      String(event.message.text || '').normalize('NFKC').trim().toLowerCase() === 'care back') {
    return {decision:{...silent, guard_reason:'category_native_oa_care_back'},attempted:false,delivered:false,deliveryStatus:null};
  }
`;
  if (source.split(legacy).length !== 2 ||
      !source.includes("const careBackRenewalUrl = 'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22';"))
    throw Error('Expected one native CARE BACK guard and Renew22');
  return source.replace(legacy, '');
}

// v876 (guide-notification-entry.js). Preserve compact replies and the separate recovery action.
export async function composeMyStatus22(source) {
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))),
    b => b.toString(16).padStart(2, '0')).join('');
  if (sha !== '4e1208f6b4f89bc449a0c3c39be5a4b3ae1c65e2a58933143f994ca6dd48b4df')
    throw Error('Unexpected MY STATUS baseline');
  function change(before, after) {
    const i = source.indexOf(before);
    if (i < 0 || i !== source.lastIndexOf(before)) throw Error('Unexpected MY STATUS anchor: ' + before);
    source = source.slice(0, i) + after + source.slice(i + before.length);
  }
  const uri = 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
  const anchor = 'const verifiedSummary = !compactStatus && includeSummary && (verified || prospect);';
  change(anchor, anchor + `
  const status22 = compactStatus && inChatOnly && (confirmedNew ||
    (verified && !m.member_blocked && ['active','expiring_soon','expired','grace'].includes(m.lifecycle)));`);
  const recovery = 'route = verificationButton ? STATUS_RECOVERY_ENTRY : STATUS_ENTRY;';
  if (!source.includes(recovery)) throw Error('Missing account recovery');
  const label = "const linkLabel = needsAccountVerification ? 'ยืนยันตัวตนใน MY MMD' : 'เปิด My MMD';";
  change(label, `if (status22) route = '${uri}';
  const linkLabel = status22 ? 'เปิด MY STATUS' : needsAccountVerification ? 'ยืนยันตัวตนใน MY MMD' : 'เปิด My MMD';`);
  const gate = 'function membershipUriButton(decision) {';
  change(gate, gate + `
  if (decision?.reply_source === 'category_my_status' && decision.intent === 'approved_command' &&
      decision.cta_type === 'membership_status' && decision.live_truth_verified === true &&
      decision.cta_route === '${uri}' && decision.text?.endsWith('เปิด MY STATUS → ' + decision.cta_route)) {
    return {label:'ดูสถานะสมาชิก',uri:decision.cta_route};
  }`);
  change('const careBackStatusCard = careBackStatusButton ? {', `const status22Button = restrictedReplyCategories(env) &&
    replyButton?.label === 'ดูสถานะสมาชิก' && replyButton.uri === '${uri}';
  const careBackStatusCard = (careBackStatusButton || status22Button) ? {`);
  change("altText: 'MY MMD · ' + replyButton.label", "altText: (status22Button ? 'MY STATUS · ' : 'MY MMD · ') + replyButton.label");
  change("text: 'MY MMD', weight: 'bold', size: 'xl', color: '#6B1C2B'",
    "text: status22Button ? 'MY STATUS' : 'MY MMD', weight: 'bold', size: 'xl', color: '#6B1C2B'");
  const body = "text: 'ตรวจสิทธิ์ของบัญชีคุณก่อนสมัครหรือต่ออายุครับ'";
  change(body, "text: status22Button ? 'เปิดใน LINE บัญชีเดิมเพื่อยืนยันตัวตนและตรวจสถานะสมาชิกครับ' : " + body.slice(6));
  return source;
}
