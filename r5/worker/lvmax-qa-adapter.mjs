// The QA profile is the authority for the signed-in account's jobs.
export function adaptQaProfile(payload) {
  if (payload?.ok !== true || !Array.isArray(payload.model?.jobs)) {
    throw new TypeError('qa_profile_unavailable');
  }
  const {jobs, public_model_fees, private_jobs_enabled} = payload.model;
  return {
    jobs: jobs.map(job => ({
      sessionId: job.session_id,
      format: job.public_format,
      city: job.city,
      durationMinutes: job.duration_minutes,
      modelFeeThb: job.model_fee_thb,
      status: job.status,
    })),
    publicRates: Array.isArray(public_model_fees) ? public_model_fees : [],
    canOpenPrivateJobs: private_jobs_enabled === true,
    // These are distinct LV Max sections. A QA job row is not proof of
    // an active session, completed history, or confirmed payment.
    currentSession: {state: 'unavailable'},
    workHistory: {state: 'unavailable'},
  };
}

export async function loadQaDashboard(fetchProfile = fetch) {
  const response = await fetchProfile('/v1/model/profile', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) return {status: response.status, dashboard: null};
  return {status: 200, dashboard: adaptQaProfile(await response.json())};
}
