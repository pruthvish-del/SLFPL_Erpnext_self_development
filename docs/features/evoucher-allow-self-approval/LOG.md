---
feature: E-Voucher self-approval for higher management (13D role)
story_key: evoucher-allow-self-approval
status: active
started: 2026-12-10
branch: feature/AI-006-evoucher-self-approval
---
## Goal
Only higher-management approvers may approve their own E-Vouchers. A new role,
13D-Evoucher Self Approve, grants it; every other approver is blocked from picking themselves or
deciding on a voucher they created or claim for — on the Desk form, the Desk E-Voucher Wizard and
the mobile page alike.

## Log
- 2026-12-10 DECISION: Remove the three self-approval blocks from the shared Wizard/mobile server code, for both screens (user's call; rejected: Desk Wizard only, or a per-user UPC checkbox). Kept: only the assigned approver may decide, the approver's limit, read permission, User Permission filtering of the approver list.
- 2026-12-10 LOGIC: Before — get_eligible_approvers skipped the session user's own approver record; get_approval_block blocked the voucher's creator (own_voucher) and the claimant (Supplier email = user). After — the own record is listed like any other permitted approver; creator and claimant may approve/reject when they are the assigned approver. To Review lists, counters and can_review follow automatically (they all use get_approval_block). Mobile detail.js is_own_voucher is display-only and unchanged.
- 2026-12-10 CHANGE: slfl_erp_self_development/e_voucher_rules.py (removed owner + claimant blocks), page/e_voucher_wizard/api.py (removed self-skip in get_eligible_approvers), public/js/evoucher_mobile/new_voucher.js (comment only).
- 2026-12-10 TEST: slfpl.local (app not installed on preprod.local), artifacts/ev_self_approval_test.py, all rolled back: own approver offered; creator can review + approve own voucher; claimant-approver can approve; non-assigned approver still blocked (not_approver); own record hidden when User Permission doesn't allow it; limit still applies — 11/11 PASS, E-Voucher count unchanged.
- 2026-12-10 TEST: slfpl.local, regression e-voucher-wizard-mobile-slfl/artifacts/ev_e2e_api_test.py — 17/17 PASS. ruff check + format — PASS.
- 2026-12-10 ISSUE (superseded by the role model below): with the blocks simply removed, every approver with their own record in their UPC could self-approve.
- 2026-12-10 DECISION: Self-approval only for higher management, via a role (user's choice; rejected: UPC checkbox custom field — role is the standard Frappe way and needs no new field; rejected: User Permissions alone — the own-record permission is also what lets every approver see vouchers sent to them).
- 2026-12-10 DECISION: Don't switch off Allow Self Approval on the E-Voucher workflow (rejected): the wizard/mobile approve through the same apply_workflow, so it would block 13D users too. Enforce on the document instead with a validate doc_event that covers every path.
- 2026-12-10 LOGIC: can_self_approve(user) = Administrator or has 13D. get_eligible_approvers lists the user's own record only for 13D. get_approval_block restores own_voucher (creator) and claimant blocks for non-13D. validate_self_approval (E-Voucher validate): (1) on new / approver or employee change, an approver who is the creator or claimant must hold 13D, else "X cannot be the approver of their own E-Voucher"; (2) on leaving "Sent for Approval", a creator/claimant acting user must hold 13D, else "You cannot approve or reject your own E-Voucher".
- 2026-12-10 CHANGE: e_voucher_rules.py (SELF_APPROVE_ROLE, PENDING_STATE, can_self_approve, get_claimant_email, validate_self_approval, role-gated blocks), page/e_voucher_wizard/api.py (role-gated self-skip), hooks.py (Role fixture filter + E-Voucher validate doc_event), fixtures/role.json (13D-Evoucher Self Approve, desk access), new_voucher.js (comment). Role created on slfpl.local.
- 2026-12-10 TEST: slfpl.local, artifacts/ev_self_approval_test.py rewritten for the role model, all rolled back: 13D user sees + approves own voucher; non-13D: own record hidden, wizard + Desk insert refuse self as approver, claimant can't be approver, review blocked on own voucher, Desk apply_workflow Approve refused; normal sender→approver flow works — 12/12 PASS (after bench clear-cache so the new hook loads). Regression ev_e2e_api_test.py 17/17 PASS. ruff check/format PASS.
- 2026-12-10 COMMIT: 738691d feat(e-voucher): self-approval only for 13D-Evoucher Self Approve — branch feature/AI-006-evoucher-self-approval (off origin/develop), pushed 2026-12-10; PR #8 into develop: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/8
- 2026-12-10 TEST: slfpl.local, user browser test on port 8004 as abhishek@ (given 13D 22:17): Wizard showed only Pruthvish — FAIL, cause: the 8004 dev server was started 12:03 with --noreload, so it still ran the pre-change code. Restarted (`bench --site slfpl.local serve --port 8004 --noreload`, log logs/serve-8004.log).
- 2026-12-10 TEST: slfpl.local port 8004, browser, Wizard as abhishek@ (13D), ₹1,000: approver list shows Abhishek Pandey (EV-APR-00001) and Pruthvish — PASS.
- 2026-12-10 TEST: PR #8 CI — Frappe Linter FAIL (ruff RUF005 + ruff-format on artifacts/ev_self_approval_test.py; local check had only covered the app folder). Fixed; `ruff check .` and `ruff format --check .` on the whole repo pass; test still 12/12. Server + Vulnerable Dependency Check PASS.
- 2026-12-10 ARTIFACT: Self-approval API test — artifacts/ev_self_approval_test.py

- 2026-12-10 COMMIT: PR #8 merged into develop by user (merge 825c8e6, 2026-12-10). PR #9 develop → preprod opened: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/9

## Open items
- PR #9 develop → preprod (user merges), then → deploy to Frappe Cloud preprod (migrate creates the 13D role) and test there.
- Decide which higher-management users get 13D (local + cloud preprod), then assign.
- Desk form Approver dropdown still lists the user's own record (blocked on save with a message); optional client-side filter later.
- Existing pending vouchers where a non-13D creator is their own approver can't be decided by them; reassign the approver.
- Browser check: mobile approver dropdown, Approve on own voucher, and a non-13D user (own record hidden / save refused).
