// The live job reader approves navigation only. The member page checks ownership again.
import {hasPaymentReport, resolveJobChoice, oaFollowup, oaMembershipChoice, oaMembershipDecision} from './kenji-oa-membership.mjs';
import {QA_PUBLIC_ENTER} from "./kenji-public-session.mjs";
import {richMenuNavigation, resolveRichMenuNavigation} from './rich-menu-navigation-reply.mjs';
import {resolveKenjiLiveMemberContext} from './kenji-live-member-truth-adapter.mjs';
import {careBackContinuation, approvedCategoryReply, withCategoryReplyGrant, membershipUriButton, phase2MyStatusReply} from './kenji-reply-category-gate.mjs';
import {careBackOctoberReply} from './kenji-care-back-october.mjs';
import {lineIntakeCommand, lineIntakeTopic, readLineIntakeCatalog, resolveLineIntakeReply} from './kenji-line-intake-commands.mjs';
import {resolveKenjiLineLiveTruth} from './kenji-line-live-truth.mjs';
import {resolveMembershipStatusReply} from './kenji-membership-status-reply.mjs';
import {entryTopicCommand, entryTopicReply, entryPromotionReply} from './kenji-entry-topics.mjs';
import {isProtectedAlbumQuestion, publicAlbumDiscoveryReply, resolveProfileLinkReply} from './kenji-profile-link.mjs';
import {generateKenjiModelReply, guardKenjiModelOutput} from './kenji-model-policy.js';
import {decideKenjiCapability, KENJI_CAPABILITIES} from './kenji-capability-policy.js';

// Deliberately positive, whole-message allowlist. Do not send arbitrary
// customer text, identifiers, prior turns, or member data to the provider.
const publicConversation = new Map([
  ['ชวนคุยเรื่องทั่วไปหน่อย', 'ชวนคุยเรื่องทั่วไปแบบสุภาพหนึ่งคำถาม'],
  ['ชวนคุยเรื่องงานอดิเรกหน่อย', 'ชวนคุยเรื่องงานอดิเรกแบบสุภาพหนึ่งคำถาม'],
  ['ชวนคุยเรื่องวันหยุดหน่อย', 'ชวนคุยเรื่องวันหยุดแบบสุภาพหนึ่งคำถาม'],
]);
const modelOn = env => /^(true|1|yes|on)$/i.test(String(env.LINE_KENJI_MODEL_ENABLED));
const publicControlsClear = runtime => runtime?.ok === true &&
  ['all_kenji_mutations','line_oa_auto_reply','model_keyword_auto_reply'].every(k=>runtime.controls?.[k] === false);

function safePublicContext(c) {
  return c?.available === true && c.storage_status === 'ready' && c.decision === 'new_topic' &&
    !c.inherit_previous_context && !c.live_truth_required && !c.matrix?.handoff_required &&
    !c.matrix?.pending_action && !c.matrix?.important_open_loops?.length;
}

async function publicModelDecision(env, initialRuntime, io, rawCommand, silent) {
  const input = publicConversation.get(rawCommand);
  if (env.KENJI_LINE_REPLY_CATEGORY_MODE !== 'approved_qa_promo' || !modelOn(env) || !input ||
      !publicControlsClear(initialRuntime) || typeof io.claimPublicModel !== 'function') return silent;
  const policy = decideKenjiCapability({text:input,intent:'note_only'});
  if (policy.capability !== KENJI_CAPABILITIES.SAFE_CONVERSATION || policy.requires_truth) return silent;
  const continuity = await io.continuity();
  const [runtime,owner] = await Promise.all([io.runtime(),io.owner(continuity)]);
  if (!publicControlsClear(runtime) || continuity?.available !== true ||
      continuity.matrix?.handoff_required === true || owner?.ok !== true || owner.active !== false) return silent;
  if (!safePublicContext(continuity) || !await io.evidence?.reserve())
    return {...silent,guard_reason:'qa_public_unverified'};
  const claim = await io.claimPublicModel();
  if (claim?.eligible !== true) return silent;
  const model = await generateKenjiModelReply({text:input,capability:policy.capability,env,oneUseCanaryClaim:claim.canaryDeadline,
    ...(io.modelFetch ? {fetchImpl:io.modelFetch} : {})});
  const checked = guardKenjiModelOutput(model.text);
  // This is conversation only: no links, handles, claims of rights or CTAs.
  if (!model.success || !checked.ok || !/^[\p{L}\p{M} ]{1,180}\?$/u.test(checked.text) ||
      /สิทธิ์|สมาชิก|จอง|ราคา|โปรโม|ส่วนตัว|private|https?|www/i.test(checked.text))
    return {...silent,model_attempted:model.attempted === true,guard_reason:model.guard_reason || 'category_public_output_rejected'};
  return {text:checked.text,intent:'safe_conversation',reply_source:'category_public_model',model_attempted:true,model_success:true};
}

export async function runApprovedCategoryTurn(env, event, initialRuntime, io) {
  const now = io.now ?? Date.now();
  const token = String(event?.replyToken || '').trim();
  const age = now - Number(event?.timestamp);
  const silent = {text:'', intent:'note_only', reply_source:'category_silent', guard_blocked:true, guard_reason:'category_no_approved_reply'};
  const controls = initialRuntime?.controls || {};
  let decision = silent, attempted = false, result = null;
  const eligible = initialRuntime?.ok === true && controls.all_kenji_mutations !== true && controls.line_oa_auto_reply !== true &&
    /^(true|1|yes|on)$/i.test(String(env.LINE_AUTO_REPLY_ENABLED)) && /^(true|1|yes|on)$/i.test(String(env.LINE_KENJI_AI_ENABLED)) &&
    event?.source?.type === 'user' && /^U[a-f0-9]{32}$/i.test(event.source.userId || '') &&
    String(event.mode).toLowerCase() !== 'standby' && !event.deliveryContext?.isRedelivery && token &&
    Number.isFinite(age) && age >= -60000 && age <= 300000;
  if (!eligible) {
    const reason = initialRuntime?.ok !== true ? 'category_initial_runtime_unavailable' :
      controls.all_kenji_mutations === true || controls.line_oa_auto_reply === true ? 'category_initial_kill_switch' :
      !(/^(true|1|yes|on)$/i.test(String(env.LINE_AUTO_REPLY_ENABLED)) && /^(true|1|yes|on)$/i.test(String(env.LINE_KENJI_AI_ENABLED))) ? 'category_initial_disabled' :
      'category_event_ineligible';
    decision = {...silent, guard_reason:reason};
  }
  if (eligible) {
    // Native OA owns Q&A. Only exact current-message commands may read truth;
    // never promote stale conversation state into a command or model request.
    const topic = entryTopicCommand(event);
    const rawCommand = event.type === 'message' && event.message?.type === 'text'
      ? String(event.message.text || '').normalize('NFKC').trim().toLowerCase() : '';
    const command = topic || rawCommand;
    const routedEvent = ['package','regis','apply'].includes(topic) ? {...event,message:{...event.message,text:topic}} : event;

    let followup = '';
    const promoFollowup = careBackContinuation(event, env);
    try {
    // Only typed follow-ups consume prior context. The pre-send check below
    // still reads live continuity, runtime and owner state for every tap.
    const navigation = richMenuNavigation(event);
    const intakeContinuity = navigation ? {} : await io.continuity();
    const interestFollowup = lineIntakeTopic(routedEvent, intakeContinuity, now);
    const nicknameFollowup = !topic && interestFollowup === 'regis' &&
      intakeContinuity.matrix?.payload_json?.rich_menu_v1?.awaiting_nickname === true;
    const intake = lineIntakeCommand(routedEvent) || (!topic && (nicknameFollowup ||
      ["interest", "private_info"].includes(interestFollowup)) ? interestFollowup : "");
      followup = oaFollowup(event, env, intakeContinuity, now);
      const membershipChoice = oaMembershipChoice(event, env) || followup;
      if (membershipChoice) {
        let choice = membershipChoice;
        const reported = hasPaymentReport(intakeContinuity,now);
        const historyOnly = ['deposit','balance'].includes(choice) && typeof io.canReviewJobs === 'function';
        if (['deposit','balance','payments','method','renew','buy','plans','signup'].includes(choice) && reported)
          choice = 'reported';
        if (choice === 'deposit' || choice === 'balance') {
          if (intakeContinuity?.available !== true || intakeContinuity.decision === 'stale_refresh' ||
              intakeContinuity.matrix?.handoff_required)
            return {decision:silent,attempted:false,delivered:false,deliveryStatus:null};
          const owner = await io.owner(intakeContinuity);
          if (owner?.ok !== true || owner.active !== false)
            return {decision:silent,attempted:false,delivered:false,deliveryStatus:null};
          if (historyOnly) {
            const available = await io.canReviewJobs(event.source.userId);
            choice = available === true ? 'job_history' : 'wait_job';
          } else choice = await resolveJobChoice(choice, event.source.userId, io.readJob);
        }
        decision = oaMembershipDecision(choice, now);
      } else if (promoFollowup) {
        decision = phase2MyStatusReply(event, env, now) || silent;
        if (decision !== silent && hasPaymentReport(intakeContinuity,now)) {
          decision = oaMembershipDecision('reported', now);
        }
      } else if (event.type === 'postback' && event.postback?.data === QA_PUBLIC_ENTER) {
        const [runtime,owner] = await Promise.all([io.runtime(),io.owner(intakeContinuity)]);
        const opened = modelOn(env) && publicControlsClear(initialRuntime) && publicControlsClear(runtime) &&
          safePublicContext(intakeContinuity) && owner?.ok === true && owner.active === false &&
          await io.evidence?.open();
        decision = {...silent,guard_reason:opened?'qa_public_open':'qa_entry_denied'};
      } else if (navigation && (navigation.menu !== 'private' || navigation.button > 0)) {
        const reply = await resolveRichMenuNavigation(event, {
          getContext: () => resolveKenjiLiveMemberContext(env, event.source.userId, 'support'),
        });
        decision = {...reply, intent:'approved_command', reply_source: navigation.menu === 'private' ? 'category_private_navigation' : 'category_public_navigation'};
      } else if (topic === 'per_review') {
        decision = {...silent, handoff_required:true, handoff_reason:'explicit:per_review'};
      } else if (command === 'my_status' || topic === 'checkpts' || intake) {
        const continuity = await io.continuity();
        const [runtime, owner] = await Promise.all([io.runtime(),io.owner(continuity)]);
        if (continuity?.available !== true) { decision = {...silent, guard_reason:'category_continuity_unavailable'}; return {decision,attempted,delivered:false,deliveryStatus:null}; }
        if (runtime?.ok !== true) { decision = {...silent, guard_reason:'category_fresh_runtime_unavailable'}; return {decision,attempted,delivered:false,deliveryStatus:null}; }
        if (
            runtime.controls?.all_kenji_mutations === true || runtime.controls?.line_oa_auto_reply === true ||
            owner?.ok !== true || owner.active === true) { decision = {...silent, guard_reason:owner?.active === true ? 'category_owner_takeover' : owner?.ok !== true ? 'category_owner_unavailable' : 'category_fresh_kill_switch'}; return {decision,attempted,delivered:false,deliveryStatus:null}; }
        if (command === 'my_status' || topic === 'checkpts') {
          const inChatOnly = command === 'my_status';
          const truth = await resolveKenjiLineLiveTruth({env,event,intent:inChatOnly?'my_status':'membership_status'});
          decision = {...resolveMembershipStatusReply(truth,{inChatOnly, includeSummary:inChatOnly, verificationButton:inChatOnly}),intent:'approved_command',
            reply_source:inChatOnly?'category_my_status':'category_checkpts'};
        } else {
          if (nicknameFollowup && (lineIntakeTopic(routedEvent,continuity,now) !== 'regis' ||
            continuity.matrix?.payload_json?.rich_menu_v1?.awaiting_nickname !== true))
            return {decision:silent,attempted:false,delivered:false,deliveryStatus:null};
          const catalog = intake === 'apply' || nicknameFollowup ? null : await readLineIntakeCatalog(env,event);
          const reply = resolveLineIntakeReply(routedEvent,continuity,catalog,now);
          decision = {...reply,intent:'approved_command',reply_source:`category_${intake}`};
        }
      } else {
        const phase2 = phase2MyStatusReply(event,env,now);
        const promotion = !phase2 && ['promotion','member_promotion'].includes(topic)
          ? approvedCategoryReply({...event,message:{...event.message,text:'โปร'}},env,{careBackOctoberReply,now}) : null;
        decision = phase2 || (['promotion','member_promotion'].includes(topic)
          ? entryPromotionReply(promotion,topic === 'member_promotion') || ([true,'true'].includes(env.KENJI_LINE_APPROVED_PROMO_ENABLED)
            ? {...silent, handoff_required:true, handoff_reason:'promotion_unverified:per_review'} : silent)
          : (isProtectedAlbumQuestion(event) && publicAlbumDiscoveryReply()) || entryTopicReply(topic) ||
          approvedCategoryReply(event,env,{careBackOctoberReply,now}) ||
          (controls.model_keyword_auto_reply !== true && await resolveProfileLinkReply(env,event,{now,readAnchor:io.readProfileAnchor})) || silent);
        if (decision === silent && !topic && !event.postback)
          decision = await publicModelDecision(env,initialRuntime,io,rawCommand,silent);
      }
    } catch { decision = {...silent, guard_reason:'category_resolution_exception'}; }
    if (decision.text || decision.handoff_required) {
      try {
        // Never reuse stale conversational identity or a previous runtime result.
        const continuity = await io.continuity();
        const [runtime, owner] = await Promise.all([io.runtime(),io.owner(continuity)]);
        if ((decision.membership_choice || promoFollowup) && (continuity?.matrix?.handoff_required ||
            owner?.active !== false || continuity?.decision === 'stale_refresh' ||
            (decision.membership_choice !== 'reported' && hasPaymentReport(continuity,now)) ||
            (followup && oaFollowup(event, env, continuity, now) !== followup)))
          return {decision:silent,attempted:false,delivered:false,deliveryStatus:null};
        if (runtime?.ok === true && runtime.controls?.all_kenji_mutations !== true && runtime.controls?.line_oa_auto_reply !== true &&
            (decision.reply_source !== 'category_profile_link' || runtime.controls?.model_keyword_auto_reply !== true) &&
            (decision.reply_source !== 'category_public_model' ||
              (publicControlsClear(runtime) && owner?.active === false && continuity?.matrix?.handoff_required !== true)) &&
            continuity?.available === true && owner?.ok === true && owner.active !== true) {
          // A handoff-only decision goes to the existing Per case queue, never the LINE sender.
          if (!decision.text) return {decision,attempted:false,delivered:false,deliveryStatus:null};
          if (decision.reply_source === 'category_public_model' &&
              (!safePublicContext(continuity) || !await io.evidence?.verify()))
            return {decision:{...silent,model_attempted:true,guard_reason:'qa_selection_changed'},attempted:false,delivered:false,deliveryStatus:null};
          if (decision.reply_source === 'category_my_status' && !await io.evidence?.reserveStatus())
            return {decision:{...silent,guard_reason:'qa_repeat_or_unverified'},attempted:false,delivered:false,deliveryStatus:null};
          attempted = true;
          const button = membershipUriButton(decision);
          result = await io.send(withCategoryReplyGrant(env,token,decision),token,decision.text,button);
          if (result?.ok !== true) decision = {...decision,guard_reason:transportReason(result)};
        } else decision = {...decision,handoff_required:false,guard_reason:continuity?.available !== true ? 'category_continuity_unavailable' : runtime?.ok !== true ? 'category_fresh_runtime_unavailable' : owner?.active === true ? 'category_owner_takeover' : owner?.ok !== true ? 'category_owner_unavailable' : 'category_fresh_kill_switch'};
      } catch { decision = {...decision,handoff_required:attempted && decision.handoff_required === true,guard_reason:attempted ? 'category_transport_exception' : 'category_gate_exception'}; }
    }
  }
  return {decision,attempted,delivered:result?.ok === true,deliveryStatus:result?.status ?? null};
}

function transportReason(result) {
  if (result?.suppressed === true || result?.error === 'reply_category_silent') return 'category_transport_suppressed';
  if (result?.error === 'reply_not_configured') return 'category_transport_unconfigured';
  if (result?.error === 'line_reply_request_failed') return 'category_transport_request_failed';
  return 'category_transport_failed';
}
