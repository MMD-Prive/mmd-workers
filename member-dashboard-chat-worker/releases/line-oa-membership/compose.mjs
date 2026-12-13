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
