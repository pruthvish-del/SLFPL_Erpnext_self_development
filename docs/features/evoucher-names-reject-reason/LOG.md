---
feature: E-Voucher names instead of IDs and optional rejection reason
story_key: evoucher-names-reject-reason
status: active        # active | done
started: 2026-12-09
branch: feature/AI-005-evoucher-names-reject-reason
---
## Goal
In the E-Voucher mobile view, show the Employee name, Administrative Log description and Project
name next to their IDs. When an approver rejects, ask for an optional reason and save it as a
comment that the sender can read on Desk and in the mobile view.

## Log
- 2026-12-09 DECISION: Show the readable name as "Name (ID)", keeping the ID visible. Admin Log uses `description`, Project uses `project_name`, Employee uses Supplier `supplier_name`. (why: the user wants the name, not just the ID, and the ID is still needed for lookup)
- 2026-12-09 DECISION: The reject reason is optional and is saved as an ordinary Comment that starts with "Reason for rejection: ". (why: it shows in the Desk comments with no schema change, and the mobile timeline recognises the prefix; rejected: a new custom field on E-Voucher, which needs a fixture/migrate on slcpl_erpnext_app's doctype)
- 2026-12-09 DECISION: The reason popup is on both the mobile Reject button and the Desk wizard's Reject button. (why: both call the same server method)
- 2026-12-09 LOGIC: submit_review_decision(reason) runs only on Reject.
  - It trims the reason, max 1000 characters, and HTML-escapes it.
  - It adds the Comment after apply_workflow, as the approver.
  - A replayed request_id returns the cached result and does not add a second comment.
- 2026-12-09 LOGIC: get_e_voucher_timeline turns a prefixed comment into a `rejection_reason` entry, shown in Activity in red. On a Rejected voucher the detail screen also shows the latest reason in a red callout above the tabs.
- 2026-12-09 LOGIC: The wizard's review step calls the new get_link_display_names.
  - It returns a name only where the user has select/read permission on that record, the same check the Link dropdown uses.
  - The detail screen uses get_e_voucher_display_names, extended with admin_log_name and project_name and gated by the voucher's read permission.
- 2026-12-09 CHANGE: e_voucher_rules.py (prefix + max length), e_voucher_dashboard_api.py (display names, get_link_display_names, timeline), page/e_voucher_wizard/api.py (reason param), e_voucher_wizard.js (Desk reject dialog), evoucher_mobile.js (api.link_names), evoucher_mobile.css, public/js/evoucher_mobile/{detail,new_voucher}.js.
- 2026-12-09 TEST: slfpl.local, artifacts/ev_reject_reason.py, rolled back — 18/18 PASS.
  - Covers: reason too long refused; HTML in the reason escaped and round-trips; blank reason adds no comment; Approve ignores the reason; the sender's timeline shows the reason; names are hidden without permission on the master.
  - The original E-Voucher E2E still passes 17/17.
  - pre-commit and semgrep are clean.
  - Not yet checked in a browser.
- 2026-12-09 ARTIFACT: Server test script — artifacts/ev_reject_reason.py
- 2026-12-09 CHANGE: Reject dialog made compact (size small, 3-row reason box) after user feedback on its size.
- 2026-12-09 TEST: User tested in browser on slfpl.local (reject popup, names) — working fine.
- 2026-12-09 COMMIT: 592a8ca — branch feature/AI-005-evoucher-names-reject-reason — PR pruthvish-del/SLFPL_Erpnext_self_development#6 into develop. Ported to slc_self_dev as 4343897 (PR arnk-slcpl/slcpl_erpnext_self_development#9).

## Open items
- Not ported to slc_self_dev (SLCPL) yet; the same change applies there if wanted.
