// Pure server-side projection. Callers obtain these records from verified readers,
// never from URL parameters, a skin, a browser payload or a points balance.
import {customerDiscoveryAllowed} from '../../sigil-booking-worker/src/customer-discovery-policy.js';
import {verifiedLifetimePoints} from '../../member-pages-worker/src/model-discovery-viewer.js';
import {canSetAudience,customerGroup} from './policy.mjs';

const legacyTier = new Map([['member','standard'],['premium','premium'],['vip','vip_black_card'],['blackcard','vip_black_card']]);
const one = (a, value) => Array.isArray(a) && a.length===1 && a[0]===value;
export function profileViewer(who,lane,binding,member,points,history,entitlement) {
  if (binding?.verified!==true || !who?.memberId || !who.lineUserId ||
      !who.memberExists || who.readGraceOnly || binding.memberId!==who.memberId ||
      binding.subject!==who.lineUserId || !/^[0-9a-f]{64}$/.test(binding.memberRef) ||
      binding.memberRef!==member?.memberRef || !binding.clientId ||
      member.active!==true || member.verifiedMember!==true ||
      !['curated','sigil'].includes(lane) || member.side!==(lane==='curated'?'public':'sigil') ||
      entitlement?.memberId!==who.memberId || entitlement.source_status!=='verified' ||
      entitlement.fail_closed!==true || entitlement.member_blocked!==false ||
      !legacyTier.has(entitlement.tier) || !one(entitlement.tiers,legacyTier.get(entitlement.tier)) ||
      member.tier!==entitlement.tier || !one(member.tiers,entitlement.tiers[0]))return null;
  const earnedPoints=points?.memberId===who.memberId ? verifiedLifetimePoints(points) : null;
  const completedServices=history?.memberId===who.memberId && history.verified===true ?
    history.completedServices : null;
  return {memberRef:binding.memberRef,tiers:entitlement.tiers,contactRefs:member.contactRefs,
    verifiedMember:true,tier:entitlement.tier,exclusive:entitlement.exclusive===true,
    earnedPoints,earnedTotal:earnedPoints,completedServices,side:member.side};
}

export function allowProfile(viewer,model,booking,entry) {
  if(!viewer || !model?.id || model.id!==booking?.id || !entry)return false;
  const f=model.fields, b=booking.fields;
  if(!f || !b || !customerDiscoveryAllowed(f,viewer) || !customerDiscoveryAllowed(b,viewer))return false;
  if(f.status!=='active' || b.status!=='active' || entry.active!==true ||
    f.model_tier!==entry.tier || entry.side!==viewer.side ||
    f.sales_layer!==(viewer.side==='public'?'public':'private') ||
    b[viewer.side==='public'?'can_work_public':'can_work_private']!==true)return false;
  if(entry.tier==='standard')return true;
  if(!canSetAudience(entry.tier)||!Array.isArray(entry.groups))return false;
  const group=customerGroup(viewer);
  return group!==null && entry.groups.includes(group);
}
