# MMS one-step work approval

One list of five steps decides whether a Therapist receives work: approval, LINE, services, areas, online.
The admin card and MY THERAPIST read the same list from mms-worker.

`POST /v1/admin/mms/therapists/:id/work-approval {"approved": true|false}`

- `true` sets Status = Active, app access = Approved, Matching on and Manual review off in one Airtable update.
- `false` only turns Matching off. Accepted jobs are not touched.
- Rejected, Inactive or Revoked people are refused and are reopened from the detailed settings.
- A Therapist without verified services is refused.
- Online/offline is always the Therapist's own choice.

Release mms-worker first, then the member front gate and admin-worker. MY THERAPIST falls back to the older
access fields when the list is missing. The admin card needs the new mms-worker.
