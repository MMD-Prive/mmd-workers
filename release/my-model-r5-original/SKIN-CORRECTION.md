# Original r5 skin with no active job

The owner's native LINE screenshots at 21:15 on 14 December 2026 showed the
Photos page with neutral styling and no TarT avatar. This is not visual acceptance.
The archived React app itself selects neutral for a recognized no-job response;
its QA fixture had an active confirmed job, which hid this behavior in previews.

## Narrow correction

- Project only the original normalized empty view's `skin_world` to `curated`,
  using the already approved Public palette, fonts, logos and TarT assets.
  This is a presentation fallback, consistent with the existing Login fallback.
- Keep null session/state/route, `has_active_job: false`, empty allowed actions,
  the original no-job content and all backend responses unchanged. Active-job
  Public/SĪGIL still follow the validated backend lanes.
- Change one declared Home mount condition so the original `am` opening/news
  also appears for no-job accounts after a successful profile read. Do not show
  it during a profile refresh or after an error with stale cached profile data.
- The opening remains the existing 3.2-second, once-per-tab/world component and
  retains its original artwork, copy and animation. Its news component remains.
  Photos retains its original guide avatar, not a new large portrait. The job
  summary hero still requires a real active job.
- At a fresh Home URL only, remove the router's two old masked-location keys
  before router creation. Keep deep routes, other history, language and storage.
  A stale router mask can be reproduced in tests; its presence on the owner's
  phone is unproven. Verify already chooses Home, not Photos.

The archived JavaScript and CSS remain pinned and unchanged. Generated app output
declares ten resource URL edits and this single presentation-gate edit. Reversing
them must recover the exact archived component/runtime prefix.

## Validation and release scope

Tests use the actual generated original React app with synthetic fixtures. They
cover no-job skin/opening, Photos logo/avatar, existing Public/SĪGIL jobs, profile
refresh failure, error-vs-empty handling, preserved job navigation and the router
mask case. The full result is in `validation-skin-20261214.log`.

Only the dedicated MY MODEL Stage is authorized for this correction while mobile
acceptance is pending. Keep the prior Stage version `265cef62-4ed9-4c82-9ed4-448e92942cd3`
and both recorded Production versions for rollback. No account, job, payout,
permission, upload or outbound message operation is part of this change.
