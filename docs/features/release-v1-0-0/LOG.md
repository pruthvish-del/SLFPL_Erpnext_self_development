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

## Open items
- Merge order: release PR → develop, then PR #9 develop → preprod, then preprod → main.
- After the main merge: tag v1.0.0 + GitHub release from the CHANGELOG section.
- Deploy main to production (Frappe Cloud) + `bench migrate`; assign 13D.
