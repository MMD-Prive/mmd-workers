// The first failed condition is used by isolated QA. Public APIs expose only their existing generic error.
export function personalMainDenial(session) {
  if (!session) return 'session_missing';
  if (session.memberExists !== true) return 'membership_not_linked';
  if (!/^[A-Za-z0-9_-]{3,160}$/.test(session.memberId || '')) return 'invalid_member_id';
  if (!session.lineUserId) return 'line_identity_missing';
  const profile = session.memberProfile;
  if (profile?.member_id && profile.member_id !== session.memberId) return 'profile_member_mismatch';
  if (!['active', 'grace', 'expired'].includes(profile?.membership_status)) return 'membership_status';
  return null;
}
