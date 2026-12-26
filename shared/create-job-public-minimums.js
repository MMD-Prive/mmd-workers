// Visibility, not the model payout lane, determines Public minimums.
export function publicMinimumError(body) {
  const scopes = [body.job_visibility,body.work?.job_visibility,body.work?.job_lane,
    body.visibility,body.booking_visibility,body.job_details?.world].map(v=>String(v||'').toLowerCase());
  if (!scopes.includes('public')) return null;
  if (scopes.includes('private')) return 'job_visibility_conflict';
  const gross = Number(body.original_amount_thb ?? body.payment_original_amount_thb ?? body.amount_thb ?? body.amount);
  const service = gross - Number(body.travel_fee_thb ?? 0);
  if (!Number.isFinite(service) || service < 4000) return 'public_service_minimum_4000';
  const minutes = value => {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(String(value));
    return m ? Number(m[1])*60+Number(m[2]) : NaN;
  };
  const start = minutes(body.start_time ?? body.job_details?.start_time);
  const end = minutes(body.end_time ?? body.job_details?.end_time);
  const span = (end-start+1440)%1440;
  if (!(span >= 180) || [body.duration_minutes,body.job_details?.duration_minutes]
      .some(v=>v!=null && Number(v)!==span)) return 'public_duration_minimum_180';
  return null;
}
