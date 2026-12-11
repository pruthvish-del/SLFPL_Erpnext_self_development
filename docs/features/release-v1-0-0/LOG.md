---
feature: Release v1.0.0 (first production release)
story_key: release-v1-0-0
status: active
started: 2026-12-10
branch: release/v1.0.0
---
## Goal
Ship everything built since the Bulk Milestone baseline to `main` as the first production
release, with a proper version number, changelog, git tag and GitHub release.

## Log
- 2026-12-10 DECISION: Version 1.0.0 (user's call), tag `v1.0.0`. Bump goes through the normal flow (release/v1.0.0 → develop → preprod → main) so all three branches carry the same version; the tag is put on the main merge commit after the user merges. No branch protection on main.
- 2026-12-10 LOGIC: Contents vs main (d9932fb, Bulk Milestone AI-001): AI-002 E-Voucher Wizard + mobile, AI-003 Frappe Cloud dependency declaration, AI-004 Task Flow Tracker, AI-005 E-Voucher names + rejection reason, AI-006 self-approval 13D role, CI/lint fixes.
- 2026-12-10 CHANGE: `slfl_erp_self_development/__init__.py` __version__ 0.1.0-beta → 1.0.0; new `CHANGELOG.md` (Keep a Changelog style, semver, release flow, upgrade notes).
- 2026-12-10 COMMIT: d00df36 chore(release): v1.0.0 — branch release/v1.0.0; PR #10 → develop. PR #11 preprod → main opened (merge last). Existing PR #9 develop → preprod carries it in between.
- 2026-12-10 ISSUE: PRs merged in reverse order (#11 main 17:38:07, #9 preprod 17:38:32, #10 develop 17:38:50) → main 3cfeaf0 still 0.1.0-beta, no 13D code. Not tagged. Catch-up PRs: #12 develop → preprod, #13 preprod → main.
- 2026-12-10 COMMIT: #12 develop → preprod (59bd46b) and #13 preprod → main (f7c80af) merged by user. main verified: __version__ 1.0.0, 13D role fixture, CHANGELOG; main == develop.
- 2026-12-10 COMMIT: annotated tag v1.0.0 on f7c80af pushed; GitHub release published from the CHANGELOG 1.0.0 section: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/releases/tag/v1.0.0

- 2026-12-11 DECISION: Next release v1.1.0 = Process Improvement rename only (Akshath; the
  "milestones not mandatory" fix goes in a later release). Same flow as 1.0.0:
  release/v1.1.0 -> develop -> preprod -> main, merged in that order; tag v1.1.0 on the main
  merge commit; GitHub release from the CHANGELOG section.
- 2026-12-11 CHANGE: release/v1.1.0 — __version__ 1.0.0 -> 1.1.0; CHANGELOG "Unreleased" ->
  [1.1.0] - 2026-12-11 with upgrade notes (migrate stops if Task Flow records exist; old
  /app/task-flow-* links stop working).

- 2026-12-11 COMMIT: v1.1.0 — 5a3d685 chore(release) via PR #16 -> develop, #17 develop -> preprod,
  #18 preprod -> main (merge 3f7c628), merged in the right order by Akshath. main verified:
  __version__ 1.1.0. Annotated tag v1.1.0 on 3f7c628 pushed; GitHub release "v1.1.0 — Process
  Improvement Project" published from the CHANGELOG section (Latest):
  https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/releases/tag/v1.1.0

## Open items
- Deploy main to production (Frappe Cloud) + `bench migrate`; assign 13D.
