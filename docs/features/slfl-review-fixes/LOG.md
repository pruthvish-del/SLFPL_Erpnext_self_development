---
feature: SLFL review fixes before first production install (v1.1.1)
story_key: slfl-review-fixes
status: active
started: 2026-12-11
branch: fix/AI-008-review-fixes
---
## Goal
Before the first install of slfl_erp_self_development on SLFL production, port the fixes made in
slc_self_dev after its pre-release review (slc PR #11): one security hole, a duplicate-voucher
race, a fake rejection reason and the milestone reopen rule. Released as v1.1.1.

## Log
- 2026-12-11 DECISION: Port as v1.1.1 before the production install (Akshath), after the
  first-install review found SLFL v1.1.0 lacked the slc_self_dev #11 fixes.
- 2026-12-11 CHANGE: bulk_milestone_update.py — `_get_file_rows` calls
  `file_doc.check_permission("read")`; `validate_milestone_upload` / `apply_milestone_update`
  need Shipment 3PL write up front (SLFL's target doctype; slc uses Import Tracking).
- 2026-12-11 CHANGE: e_voucher_dashboard_api.get_e_voucher_timeline — prefixed comment counts
  as the rejection reason only from a user who rejected the voucher at or before it.
- 2026-12-11 CHANGE: page/e_voucher_wizard/api.py create_e_voucher — request lock held until
  commit/rollback (frappe.db.after_commit / after_rollback); replay of a cached but not yet
  visible voucher is refused; cache key deleted on rollback.
- 2026-12-11 CHANGE: process_improvement_project.update_milestones — Done -> Pending clears the
  date; test added.
- 2026-12-11 CHANGE: __version__ 1.1.0 -> 1.1.1; CHANGELOG [1.1.1].

- 2026-12-11 TEST: slfpl.local (SLFL app, Panvel - FTWZ): review-fix script 22/22 PASS (fake
  reason stays a comment, uncommitted replay refused with no new voucher, Bulk Milestone refuses
  users without Shipment 3PL write and other users' private files); E-Voucher E2E 17/17;
  Process Improvement unit tests 11/11; a Shipment 3PL user can still preview their own private
  upload. All in rolled-back transactions. ruff clean.
- 2026-12-11 ARTIFACT: review-fix test script — artifacts/ev_review_fixes_slfl.py

- 2026-12-11 COMMIT: 9ce8e57 "fix: review fixes before first production install (v1.1.1)" + e18d22c "fix: type hints on Bulk Milestone whitelisted APIs (semgrep)" — branch fix/AI-008-review-fixes — PR pruthvish-del/SLFPL_Erpnext_self_development#19 into develop; CI green after adding the hints (semgrep flagged the two edited whitelisted functions).

- 2026-12-11 COMMIT: v1.1.1 released — #19 -> develop, #20 develop -> preprod, #21 preprod -> main (merge b118786). Annotated tag v1.1.1 on b118786 pushed; GitHub release "v1.1.1 — Review fixes before first production install" (Latest): https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/releases/tag/v1.1.1

## Open items
- E-Voucher self-approval hook applies to all E-Voucher saves (Desk too): give
  13D-Evoucher Self Approve to anyone who self-approves today, before go-live.
